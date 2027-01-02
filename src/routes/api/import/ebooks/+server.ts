import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mkdir, unlink } from 'fs/promises';
import { randomBytes } from 'crypto';
import path from 'path';
import {
	extractEbookMetadata,
	saveCoverImage,
	saveEbookFile,
	type ExtractedEbook,
	type SaveContext
} from '#lib/server/services/ebookMetadataService.ts';
import { rememberEbookHashSync } from '#lib/server/services/ebookHashService.ts';
import { writePersonalSync } from '#lib/server/services/personalState.ts';
import { writeUpload } from '#lib/server/services/ebookService.ts';
import { removeOrphanedBookFiles } from '#lib/server/services/bookFiles.ts';
import { hasPermission, Permission } from '#lib/server/services/permissionService.ts';
import { findOrCreateAuthorSync } from '#lib/server/services/authorService.ts';
import { db } from '#lib/server/db/index.ts';
import { books, bookAuthors, formats, statuses, genres, series, bookSeries } from '#lib/server/db/schema.ts';
import { eq, like } from 'drizzle-orm';
import { languageFromIsbn } from '#lib/utils/languages.ts';

// Store pending imports in memory (in production, use Redis or similar)
const pendingImports = new Map<string, ExtractedEbook[]>();

// POST: Upload and extract metadata from ebook files
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}

	if (!hasPermission(locals.user, Permission.IMPORT_BOOKS)) {
		throw error(403, 'You do not have permission to import books');
	}

	const formData = await request.formData();
	const files = formData.getAll('files') as File[];

	if (!files || files.length === 0) {
		throw error(400, 'No files provided');
	}

	// Validate file types
	const validExtensions = ['.epub', '.pdf', '.mobi', '.azw', '.azw3', '.cbz', '.cbr'];
	for (const file of files) {
		const ext = path.extname(file.name).toLowerCase();
		if (!validExtensions.includes(ext)) {
			throw error(400, `Invalid file type: ${file.name}. Supported: ${validExtensions.join(', ')}`);
		}
	}

	const tempDir = '/tmp/bookshelf-uploads';
	await mkdir(tempDir, { recursive: true });

	const extractedBooks: ExtractedEbook[] = [];

	for (const file of files) {
		// Save to temp file under a name of our own: the uploaded name can carry "../" segments.
		// The original name still reaches metadata extraction and the stored file name (basename only).
		const tempFilename = `${randomBytes(16).toString('hex')}${path.extname(file.name).toLowerCase()}`;
		const tempPath = path.join(tempDir, tempFilename);

		await writeUpload(file, tempPath);

		try {
			// Extract metadata
			const extracted = await extractEbookMetadata(tempPath, file.name);
			extractedBooks.push(extracted);
		} catch (e) {
			// Clean up on error
			try {
				await unlink(tempPath);
			} catch {
				// Ignore
			}
			console.error(`Error extracting metadata from ${file.name}:`, e);
			// Continue with other files
		}
	}

	if (extractedBooks.length === 0) {
		throw error(400, 'No valid ebook files could be processed');
	}

	// Generate session ID and store pending imports
	const sessionId = randomBytes(16).toString('hex');
	pendingImports.set(sessionId, extractedBooks);

	// Clean up old sessions after 1 hour
	setTimeout(() => {
		const session = pendingImports.get(sessionId);
		if (session) {
			// Clean up temp files
			for (const book of session) {
				unlink(book.tempPath).catch(() => {});
			}
			pendingImports.delete(sessionId);
		}
	}, 60 * 60 * 1000);

	// Return preview data (without cover images - send separately)
	const previewBooks = extractedBooks.map((book, index) => ({
		index,
		originalFilename: book.originalFilename,
		format: book.format,
		fileSize: book.fileSize,
		title: book.metadata.title,
		authors: book.metadata.authors,
		publisher: book.metadata.publisher,
		isbn: book.metadata.isbn,
		description: book.metadata.description,
		subjects: book.metadata.subjects,  // genres
		series: book.metadata.series,
		seriesNumber: book.metadata.seriesNumber,
		hasCover: !!book.metadata.coverImage
	}));

	return json({
		sessionId,
		books: previewBooks,
		totalSize: extractedBooks.reduce((sum, b) => sum + b.fileSize, 0)
	});
};

// GET: Get cover image for a pending import
export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}

	const sessionId = url.searchParams.get('sessionId');
	const indexStr = url.searchParams.get('index');

	if (!sessionId || !indexStr) {
		throw error(400, 'Missing sessionId or index');
	}

	const session = pendingImports.get(sessionId);
	if (!session) {
		throw error(404, 'Session not found or expired');
	}

	const index = parseInt(indexStr, 10);
	if (isNaN(index) || index < 0 || index >= session.length) {
		throw error(400, 'Invalid index');
	}

	const book = session[index];
	if (!book.metadata.coverImage) {
		throw error(404, 'No cover image available');
	}

	return new Response(new Uint8Array(book.metadata.coverImage), {
		headers: {
			'Content-Type': book.metadata.coverMimeType || 'image/jpeg',
			'Cache-Control': 'public, max-age=3600'
		}
	});
};

// PUT: Execute the import
export const PUT: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}

	if (!hasPermission(locals.user, Permission.IMPORT_BOOKS)) {
		throw error(403, 'You do not have permission to import books');
	}

	const body = await request.json();
	const { sessionId, selectedIndexes, bookData } = body;

	if (!sessionId || !selectedIndexes || !Array.isArray(selectedIndexes)) {
		throw error(400, 'Invalid request');
	}

	const session = pendingImports.get(sessionId);
	if (!session) {
		throw error(404, 'Session not found or expired');
	}

	const results = {
		imported: 0,
		errors: [] as { filename: string; error: string }[]
	};

	for (const index of selectedIndexes) {
		if (index < 0 || index >= session.length) continue;

		const extracted = session[index];
		const customData = bookData?.[index] || {};

		// A cover saved for a book whose transaction rolled back is removed again
		let coverPath: string | null = null;
		let committed = false;

		try {
			// Get author and title for path context
			const bookTitle = customData.title || extracted.metadata.title || extracted.originalFilename;
			const authorNames: string[] = customData.authors || extracted.metadata.authors;
			const primaryAuthor = authorNames.length > 0 ? authorNames[0] : undefined;

			// Create save context for path patterns
			const saveContext: SaveContext = {
				title: bookTitle,
				author: primaryAuthor,
				series: customData.series || undefined
			};

			// Save cover image if present
			if (extracted.metadata.coverImage && extracted.metadata.coverMimeType) {
				coverPath = await saveCoverImage(
					extracted.metadata.coverImage,
					extracted.metadata.coverMimeType,
					saveContext
				);
			}

			// Save ebook file and get MD5 hash
			const ebookResult = await saveEbookFile(extracted.tempPath, extracted.originalFilename, saveContext);
			const ebookPath = ebookResult.path;
			const ebookMd5 = ebookResult.md5;
			const userId = locals.user.id;

			// The book and everything it links to in one transaction: a failure part-way leaves no
			// half-imported book (synchronous, as better-sqlite3 transactions must be)
			db.transaction((tx) => {
				// Get or create format
				const formatName = extracted.format.toUpperCase();
				const existingFormat = tx.select().from(formats).where(eq(formats.name, formatName)).get();
				const formatId = existingFormat
					? existingFormat.id
					: tx.insert(formats).values({ name: formatName }).returning().get().id;

				// Get or create author(s)
				const authorIds: number[] = [];
				for (const authorName of authorNames) {
					if (!authorName) continue;

					// The same person already there (accents, initials, surname first ignored), else a new author
					const authorId = findOrCreateAuthorSync(tx, authorName);
					if (authorId && !authorIds.includes(authorId)) authorIds.push(authorId);
				}

				// Create book
				const isbn = customData.isbn || extracted.metadata.isbn;
				const now = new Date().toISOString();

				// Get default status (Unread)
				const unreadStatus = tx.select().from(statuses).where(eq(statuses.key, 'UNREAD')).get();

				// Try to match first subject to existing genre
				let genreId: number | null = null;
				const subjects = extracted.metadata.subjects || [];
				for (const subject of subjects) {
					const existingGenre = tx.select().from(genres).where(like(genres.name, subject)).get();
					if (existingGenre) {
						genreId = existingGenre.id;
						break;
					}
				}

				const newBook = tx.insert(books).values({
					title: bookTitle,
					coverImageUrl: coverPath,
					formatId,
					genreId,
					ebookPath,
					ebookMd5, // For KOReader sync matching
					isbn13: isbn && isbn.length === 13 ? isbn : null,
					isbn10: isbn && isbn.length === 10 ? isbn : null,
					// The file's own dc:language, else the ISBN group's; before, every import read 'English'
					language: extracted.metadata.language ?? languageFromIsbn(isbn) ?? 'English',
					publisher: customData.publisher || extracted.metadata.publisher,
					summary: customData.description || extracted.metadata.description,
					ownerId: userId,
					createdAt: now,
					updatedAt: now
				}).returning().get();

				if (ebookMd5) {
					rememberEbookHashSync(tx, newBook.id, ebookMd5, 'import');
				}

				// The importer's own library row carries the Unread status
				writePersonalSync(tx, userId, newBook.id, { statusId: unreadStatus?.id || null });

				// Link authors
				for (const authorId of authorIds) {
					tx.insert(bookAuthors).values({
						bookId: newBook.id,
						authorId,
						createdAt: now,
						updatedAt: now
					}).onConflictDoNothing().run();
				}

				// Handle series from metadata
				const seriesName = customData.series || extracted.metadata.series;
				const seriesNum = customData.seriesNumber || extracted.metadata.seriesNumber;

				if (seriesName) {
					// Find or create series
					const seriesRecord = tx.select().from(series).where(like(series.title, seriesName)).get()
						?? tx.insert(series).values({
							title: seriesName,
							createdAt: now,
							updatedAt: now
						}).returning().get();

					// Link book to series
					tx.insert(bookSeries).values({
						bookId: newBook.id,
						seriesId: seriesRecord.id,
						bookNum: seriesNum || undefined,
						createdAt: now,
						updatedAt: now
					}).onConflictDoNothing().run();
				}
			});
			committed = true;

			results.imported++;
		} catch (e) {
			if (!committed && coverPath) await removeOrphanedBookFiles([{ coverImageUrl: coverPath, ebookPath: null }]).catch(() => {});
			console.error(`Error importing ${extracted.originalFilename}:`, e);
			results.errors.push({
				filename: extracted.originalFilename,
				error: e instanceof Error ? e.message : 'Unknown error'
			});
		}
	}

	// Clean up remaining temp files
	for (const book of session) {
		try {
			await unlink(book.tempPath);
		} catch {
			// Ignore
		}
	}

	// Remove session
	pendingImports.delete(sessionId);

	return json(results);
};

// DELETE: Cancel import and clean up
export const DELETE: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}

	const sessionId = url.searchParams.get('sessionId');
	if (!sessionId) {
		throw error(400, 'Missing sessionId');
	}

	const session = pendingImports.get(sessionId);
	if (session) {
		// Clean up temp files
		for (const book of session) {
			try {
				await unlink(book.tempPath);
			} catch {
				// Ignore
			}
		}
		pendingImports.delete(sessionId);
	}

	return json({ success: true });
};
