import { db, bookdropQueue, bookdropSettings, books, authors, bookAuthors, formats, statuses } from '#lib/server/db/index.ts';
import { eq, and, desc, asc, isNull, sql } from 'drizzle-orm';
import { extractEbookMetadata, saveCoverImage, saveEbookFile, type EbookMetadata } from './ebookMetadataService';
import { rememberEbookHashSync } from './ebookHashService';
import { writePersonalSync } from './personalState';
import { removeOrphanedBookFiles } from './bookFiles';
import { getDefaultOwnerId } from './statusService';
import { createHash } from 'crypto';
import { unlink, rename, mkdir, stat } from 'fs/promises';
import { existsSync, createReadStream } from 'fs';
import path from 'path';
import type { BookdropQueueItem, BookdropSettings, LibraryType } from '#lib/server/db/schema.ts';

// Types for BookDrop
export interface QueueItemWithMetadata extends BookdropQueueItem {
	parsedMetadata: EbookMetadata | null;
}

export interface BookdropStats {
	pending: number;
	processing: number;
	imported: number;
	failed: number;
	skipped: number;
}

// ============================================================================
// Settings Management
// ============================================================================

export async function getSettings(userId?: number): Promise<BookdropSettings | null> {
	// First try user-specific settings
	if (userId) {
		const userSettings = await db
			.select()
			.from(bookdropSettings)
			.where(eq(bookdropSettings.userId, userId))
			.limit(1);
		if (userSettings[0]) return userSettings[0];
	}

	// Fall back to global settings (userId is null)
	const globalSettings = await db
		.select()
		.from(bookdropSettings)
		.where(isNull(bookdropSettings.userId))
		.limit(1);

	return globalSettings[0] || null;
}

/** Every saved BookDrop setup with a folder and watching turned on (global and per admin) */
export async function getWatchedFolders(): Promise<{ userId: number | null; folderPath: string }[]> {
	const rows = await db
		.select({ userId: bookdropSettings.userId, folderPath: bookdropSettings.folderPath, enabled: bookdropSettings.enabled })
		.from(bookdropSettings);
	return rows
		.filter((row) => row.enabled !== false && !!row.folderPath?.trim())
		.map((row) => ({ userId: row.userId, folderPath: row.folderPath!.trim() }));
}

export async function saveSettings(
	settings: Partial<BookdropSettings>,
	userId?: number
): Promise<BookdropSettings> {
	const now = new Date().toISOString();
	const existing = await getSettings(userId);

	if (existing) {
		await db
			.update(bookdropSettings)
			.set({ ...settings, updatedAt: now })
			.where(eq(bookdropSettings.id, existing.id));

		return { ...existing, ...settings, updatedAt: now };
	} else {
		const [newSettings] = await db
			.insert(bookdropSettings)
			.values({
				userId: userId || null,
				...settings,
				createdAt: now,
				updatedAt: now
			})
			.returning();

		return newSettings;
	}
}

// ============================================================================
// Queue Management
// ============================================================================

/** The queue, newest first; limit null returns every matching item */
export async function getQueueItems(
	userId?: number,
	status?: string,
	limit: number | null = 100
): Promise<QueueItemWithMetadata[]> {
	let query = db.select().from(bookdropQueue);

	const conditions = [];
	if (userId) conditions.push(eq(bookdropQueue.userId, userId));
	if (status) conditions.push(eq(bookdropQueue.status, status));

	if (conditions.length > 0) {
		query = query.where(and(...conditions)) as typeof query;
	}

	const ordered = query.orderBy(desc(bookdropQueue.createdAt));
	const items = await (limit === null ? ordered : ordered.limit(limit));

	// Parse metadata JSON for each item
	return items.map((item) => ({
		...item,
		parsedMetadata: item.metadata ? JSON.parse(item.metadata) : null
	}));
}

export async function getQueueStats(userId?: number): Promise<BookdropStats> {
	const baseQuery = userId
		? sql`WHERE ${bookdropQueue.userId} = ${userId}`
		: sql``;

	const stats = await db.all<{ status: string; count: number }>(sql`
		SELECT status, COUNT(*) as count
		FROM ${bookdropQueue}
		${baseQuery}
		GROUP BY status
	`);

	const result: BookdropStats = {
		pending: 0,
		processing: 0,
		imported: 0,
		failed: 0,
		skipped: 0
	};

	for (const row of stats) {
		if (row.status in result) {
			result[row.status as keyof BookdropStats] = row.count;
		}
	}

	return result;
}

export async function getQueueItem(id: number): Promise<QueueItemWithMetadata | null> {
	const items = await db
		.select()
		.from(bookdropQueue)
		.where(eq(bookdropQueue.id, id))
		.limit(1);

	if (!items[0]) return null;

	return {
		...items[0],
		parsedMetadata: items[0].metadata ? JSON.parse(items[0].metadata) : null
	};
}

// ============================================================================
// File Processing
// ============================================================================

/** SHA-256 of the whole file (first 32 hex chars), streamed so the file is never held in memory */
async function computeFileHash(filePath: string): Promise<string> {
	const hash = createHash('sha256');
	for await (const chunk of createReadStream(filePath)) hash.update(chunk as Buffer);
	return hash.digest('hex').substring(0, 32);
}

export async function addToQueue(
	filePath: string,
	originalFilename: string,
	userId?: number,
	source: 'upload' | 'watched_folder' = 'upload'
): Promise<QueueItemWithMetadata> {
	const now = new Date().toISOString();

	// Get file stats
	const fileStat = await stat(filePath);
	const fileHash = await computeFileHash(filePath);

	// Check for duplicates by hash
	const existing = await db
		.select()
		.from(bookdropQueue)
		.where(eq(bookdropQueue.fileHash, fileHash))
		.limit(1);

	if (existing[0] && existing[0].status !== 'failed') {
		throw new Error(`Duplicate file detected: already in queue as "${existing[0].filename}"`);
	}

	// Extract metadata
	let metadata: EbookMetadata | null = null;
	let coverData: string | null = null;

	try {
		const extracted = await extractEbookMetadata(filePath, originalFilename);
		metadata = extracted.metadata;

		// Convert cover to base64 for storage
		if (metadata.coverImage) {
			coverData = `data:${metadata.coverMimeType || 'image/jpeg'};base64,${metadata.coverImage.toString('base64')}`;
			// Don't store the buffer in JSON
			metadata = { ...metadata, coverImage: null };
		}
	} catch (e) {
		console.error('Failed to extract metadata:', e);
	}

	// Insert into queue
	const [item] = await db
		.insert(bookdropQueue)
		.values({
			userId: userId || null,
			filename: originalFilename,
			filePath,
			fileSize: fileStat.size,
			fileHash,
			source,
			status: 'pending',
			metadata: metadata ? JSON.stringify(metadata) : null,
			coverData,
			createdAt: now,
			updatedAt: now
		})
		.returning();

	return {
		...item,
		parsedMetadata: metadata
	};
}

export async function updateQueueItemMetadata(
	id: number,
	metadata: Partial<EbookMetadata>
): Promise<void> {
	const item = await getQueueItem(id);
	if (!item) throw new Error('Queue item not found');

	const currentMetadata = item.parsedMetadata || {};
	const updatedMetadata = { ...currentMetadata, ...metadata };

	await db
		.update(bookdropQueue)
		.set({
			metadata: JSON.stringify(updatedMetadata),
			updatedAt: new Date().toISOString()
		})
		.where(eq(bookdropQueue.id, id));
}

// ============================================================================
// Import Actions
// ============================================================================

export async function importQueueItem(
	id: number,
	overrides?: {
		title?: string;
		authorName?: string;
		statusId?: number;
		formatId?: number;
		genreId?: number;
		libraryType?: LibraryType;
	}
): Promise<{ bookId: number }> {
	const item = await getQueueItem(id);
	if (!item) throw new Error('Queue item not found');
	if (item.status === 'imported') throw new Error('Item already imported');

	const now = new Date().toISOString();

	// Mark as processing
	await db
		.update(bookdropQueue)
		.set({ status: 'processing', updatedAt: now })
		.where(eq(bookdropQueue.id, id));

	// Files saved during this attempt: a cover the transaction didn't keep is removed again
	let coverImageUrl: string | null = null;
	let committed = false;

	try {
		const metadata: EbookMetadata = item.parsedMetadata || {} as EbookMetadata;
		const title = overrides?.title || metadata.title || item.filename;
		const authorName = overrides?.authorName || metadata.authors?.[0] || null;

		// Save cover image if available
		if (item.coverData && item.coverData.startsWith('data:')) {
			const [header, base64Data] = item.coverData.split(',');
			const mimeMatch = header.match(/data:([^;]+);/);
			const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
			const coverBuffer = Buffer.from(base64Data, 'base64');

			coverImageUrl = await saveCoverImage(coverBuffer, mimeType, {
				title,
				author: authorName || undefined
			});
		}

		// Save ebook file to permanent storage and get MD5 hash
		const ebookResult = await saveEbookFile(item.filePath, item.filename, {
			title,
			author: authorName || undefined
		});
		const ebookPath = ebookResult.path;
		const ebookMd5 = ebookResult.md5;

		// Get library type from override or default to 'public' for bulk imports
		const libraryType: LibraryType = overrides?.libraryType || 'public';
		// The importer: the user who dropped the file, else the first admin
		const importerId = item.userId ?? (await getDefaultOwnerId());
		// A status or format picked for this book wins over the BookDrop defaults
		const settings = await getSettings(importerId ?? undefined);
		const pickedStatusId = overrides?.statusId || settings?.defaultStatusId || null;
		const pickedFormatId = overrides?.formatId || settings?.defaultFormatId || null;

		// Every row of the import in one transaction: the author, the book, its hash, the
		// importer's row, the author link and the queue status land together or not at all
		const bookId = db.transaction((tx) => {
			// Find or create author
			let authorId: number | null = null;
			if (authorName) {
				const existingAuthor = tx.select({ id: authors.id }).from(authors).where(eq(authors.name, authorName)).limit(1).get();
				authorId = existingAuthor
					? existingAuthor.id
					: tx.insert(authors).values({ name: authorName, createdAt: now, updatedAt: now }).returning({ id: authors.id }).get().id;
			}

			// The picked or default format, else the one named after the extension
			let formatId = pickedFormatId;
			if (!formatId) {
				const ext = path.extname(item.filename).toLowerCase().replace('.', '');
				formatId = tx.select({ id: formats.id }).from(formats).where(eq(formats.name, ext.toUpperCase())).limit(1).get()?.id ?? null;
			}

			// The picked or default status, else Unread; it is the importer's own (user_books)
			const statusId = pickedStatusId
				|| (tx.select({ id: statuses.id }).from(statuses).where(eq(statuses.key, 'UNREAD')).limit(1).get()?.id ?? null);

			// Create book record; a personal book belongs to the importer
			const book = tx
				.insert(books)
				.values({
					title,
					authorId,
					genreId: overrides?.genreId || null,
					formatId,
					coverImageUrl,
					ebookPath,
					ebookFormat: path.extname(item.filename).toLowerCase().replace('.', ''),
					ebookMd5, // For KOReader sync matching
					summary: metadata.description || null,
					isbn13: metadata.isbn?.length === 13 ? metadata.isbn : null,
					isbn10: metadata.isbn?.length === 10 ? metadata.isbn : null,
					publisher: metadata.publisher || null,
					language: metadata.language || 'English',
					libraryType, // 'personal' or 'public'
					ownerId: libraryType === 'personal' ? importerId : null,
					createdAt: now,
					updatedAt: now
				})
				.returning({ id: books.id })
				.get();

			if (ebookMd5) {
				rememberEbookHashSync(tx, book.id, ebookMd5, 'bookdrop');
			}

			// The importer's own row: always for a personal book (their library), and for a public one
			// only when a status was picked or set as the default (Unread alone doesn't add it to their library)
			if (importerId !== null && (libraryType === 'personal' || pickedStatusId)) {
				writePersonalSync(tx, importerId, book.id, { statusId });
			}

			// Add book-author junction if author exists
			if (authorId) {
				tx.insert(bookAuthors).values({
					bookId: book.id,
					authorId,
					isPrimary: true,
					createdAt: now,
					updatedAt: now
				}).run();
			}

			// Update queue item as imported
			tx.update(bookdropQueue)
				.set({
					status: 'imported',
					bookId: book.id,
					processedAt: now,
					updatedAt: now
				})
				.where(eq(bookdropQueue.id, id))
				.run();

			return book.id;
		});
		committed = true;

		// Post-import actions (settings.afterImport 'delete' / 'move'): saveEbookFile has already
		// moved the file to permanent storage and cleaned up the temp copy

		return { bookId };
	} catch (error) {
		// No book points at a cover saved for an import that rolled back (the queue keeps its data)
		if (!committed && coverImageUrl) {
			await removeOrphanedBookFiles([{ coverImageUrl, ebookPath: null }]).catch(() => {});
		}

		// Mark as failed
		await db
			.update(bookdropQueue)
			.set({
				status: 'failed',
				errorMessage: error instanceof Error ? error.message : 'Unknown error',
				updatedAt: now
			})
			.where(eq(bookdropQueue.id, id));

		throw error;
	}
}

export async function skipQueueItem(id: number): Promise<void> {
	const item = await getQueueItem(id);
	if (!item) throw new Error('Queue item not found');

	const now = new Date().toISOString();
	const settings = await getSettings(item.userId || undefined);

	// Handle skip action
	if (settings?.afterSkip === 'delete') {
		try {
			await unlink(item.filePath);
		} catch {
			// Ignore if file doesn't exist
		}
	} else if (settings?.afterSkip === 'move' && settings.skippedFolder) {
		try {
			const destPath = path.join(settings.skippedFolder, path.basename(item.filePath));
			await mkdir(settings.skippedFolder, { recursive: true });
			await rename(item.filePath, destPath);
		} catch {
			// Ignore move errors
		}
	}

	await db
		.update(bookdropQueue)
		.set({
			status: 'skipped',
			processedAt: now,
			updatedAt: now
		})
		.where(eq(bookdropQueue.id, id));
}

export async function deleteQueueItem(id: number, deleteFile = true): Promise<void> {
	const item = await getQueueItem(id);
	if (!item) throw new Error('Queue item not found');

	// Delete file if requested and it exists
	if (deleteFile && item.filePath && existsSync(item.filePath)) {
		try {
			await unlink(item.filePath);
		} catch {
			// Ignore deletion errors
		}
	}

	// Remove from queue
	await db.delete(bookdropQueue).where(eq(bookdropQueue.id, id));
}

export async function retryQueueItem(id: number): Promise<void> {
	const now = new Date().toISOString();

	await db
		.update(bookdropQueue)
		.set({
			status: 'pending',
			errorMessage: null,
			processedAt: null,
			updatedAt: now
		})
		.where(eq(bookdropQueue.id, id));
}

// ============================================================================
// Bulk Operations
// ============================================================================

export async function importAllPending(
	userId?: number,
	options?: { libraryType?: LibraryType }
): Promise<{ success: number; failed: number }> {
	const items = await getQueueItems(userId, 'pending', null);
	let success = 0;
	let failed = 0;

	for (const item of items) {
		try {
			await importQueueItem(item.id, { libraryType: options?.libraryType || 'public' });
			success++;
		} catch {
			failed++;
		}
	}

	return { success, failed };
}

export async function clearQueue(
	userId?: number,
	status?: 'imported' | 'skipped' | 'failed'
): Promise<number> {
	const conditions = [];
	if (userId) conditions.push(eq(bookdropQueue.userId, userId));
	if (status) conditions.push(eq(bookdropQueue.status, status));

	if (conditions.length === 0) {
		const result = await db.delete(bookdropQueue);
		return result.changes;
	}

	const result = await db.delete(bookdropQueue).where(and(...conditions));
	return result.changes;
}
