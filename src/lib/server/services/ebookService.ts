/**
 * Ebook Service
 *
 * Handles ebook file uploads, metadata extraction, and file management.
 */

import { unlink, mkdir, open } from 'fs/promises';
import { existsSync, createReadStream, createWriteStream } from 'fs';
import { join, extname, basename } from 'path';
import { randomBytes, createHash } from 'crypto';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import type { ReadableStream as NodeWebReadableStream } from 'stream/web';

// Configuration
const EBOOKS_DIR = 'static/ebooks';
const ALLOWED_EXTENSIONS = ['.epub', '.pdf', '.cbz'];
const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100MB

// Ensure ebooks directory exists
async function ensureEbooksDir() {
	if (!existsSync(EBOOKS_DIR)) {
		await mkdir(EBOOKS_DIR, { recursive: true });
	}
}

/**
 * Generate a safe filename for the ebook
 */
function generateFilename(originalName: string, bookId?: number): string {
	const ext = extname(originalName).toLowerCase();
	const timestamp = Date.now();
	const random = randomBytes(8).toString('hex');

	// Sanitize original name for prefix
	const baseName = basename(originalName, ext)
		.toLowerCase()
		.replace(/[^a-z0-9]/g, '_')
		.substring(0, 50);

	if (bookId) {
		return `book_${bookId}_${baseName}_${timestamp}_${random}${ext}`;
	}
	return `${baseName}_${timestamp}_${random}${ext}`;
}

/**
 * Validate ebook file
 */
function validateEbook(filename: string, size: number): { valid: boolean; error?: string } {
	const ext = extname(filename).toLowerCase();

	if (!ALLOWED_EXTENSIONS.includes(ext)) {
		return {
			valid: false,
			error: `Invalid file type. Only ${ALLOWED_EXTENSIONS.join(', ')} files are allowed.`
		};
	}

	if (size > MAX_FILE_SIZE) {
		return {
			valid: false,
			error: `File too large. Maximum size is ${MAX_FILE_SIZE / 1024 / 1024}MB.`
		};
	}

	// Check for dangerous patterns
	const dangerousPatterns = ['.php', '.exe', '.sh', '.bat', '.cmd', '.js', '.html'];
	const lowerName = filename.toLowerCase();
	for (const pattern of dangerousPatterns) {
		if (lowerName.includes(pattern) && !lowerName.endsWith(ext)) {
			return { valid: false, error: 'File contains prohibited extension pattern.' };
		}
	}

	return { valid: true };
}

const KOREADER_BLOCK = 1024;

// KOReader loops i from -1 to 10
// i=-1: lshift(1024, -2) = lshift(1024, 30) = 0 (32-bit signed overflow)
// i=0:  lshift(1024, 0) = 1024
// i=1:  lshift(1024, 2) = 4096, etc.
const KOREADER_OFFSETS: number[] = Array.from({ length: 12 }, (_, k) => {
	const shift = 2 * (k - 1);
	// Simulate LuaJIT's bit.lshift behavior with 32-bit signed overflow
	const maskedShift = ((shift % 32) + 32) % 32; // Mask to 0-31 range
	return (1024 << maskedShift) | 0; // Force 32-bit signed result
});

/**
 * Compute KOReader-compatible partial MD5 hash
 *
 * KOReader uses LuaJIT's bit.lshift(1024, 2*i) for i = -1 to 10.
 * LuaJIT bit.lshift uses lower 5 bits of shift count: -2 & 31 = 30
 * And 1024 << 30 = 0 in 32-bit signed arithmetic (overflow wraps to 0)!
 *
 * So when i=-1: lshift(1024, -2) = lshift(1024, 30) = 0
 * KOReader seeks to position 0 first, then 1024, 4096, 16384...
 *
 * Offsets: 0, 1024, 4096, 16384, 65536, 262144, 1048576, ...
 *
 * Reference: http://bitop.luajit.org/api.html
 */
export function computeKoreaderMd5(buffer: Buffer): string {
	const md5 = createHash('md5');
	for (const offset of KOREADER_OFFSETS) {
		if (offset >= buffer.length) {
			continue; // KOReader continues the loop, doesn't break
		}

		// Read up to blockSize bytes from the offset
		const chunk = buffer.subarray(offset, Math.min(offset + KOREADER_BLOCK, buffer.length));
		if (chunk.length > 0) {
			md5.update(chunk);
		}
	}

	return md5.digest('hex');
}

/**
 * The same partial MD5 read straight from a file: only the sampled blocks (12 KiB at most) are
 * read, never the whole file
 */
export async function koreaderMd5OfFile(filepath: string): Promise<string> {
	const handle = await open(filepath, 'r');
	try {
		const { size } = await handle.stat();
		const md5 = createHash('md5');
		const block = Buffer.alloc(KOREADER_BLOCK);
		for (const offset of KOREADER_OFFSETS) {
			if (offset >= size) continue;
			const { bytesRead } = await handle.read(block, 0, Math.min(KOREADER_BLOCK, size - offset), offset);
			if (bytesRead > 0) md5.update(block.subarray(0, bytesRead));
		}
		return md5.digest('hex');
	} finally {
		await handle.close();
	}
}

/**
 * Compute KOReader-compatible partial MD5 hash of a file by path
 */
export async function computeFileKoreaderMd5(filepath: string): Promise<string | null> {
	try {
		return await koreaderMd5OfFile(filepath);
	} catch {
		return null;
	}
}

/**
 * Save an ebook file. The upload is streamed to disk and hashed from there, not copied into
 * another buffer first.
 */
export async function saveEbook(
	file: File,
	bookId?: number
): Promise<{ success: boolean; filename?: string; format?: string; md5?: string; error?: string }> {
	// Validate
	const validation = validateEbook(file.name, file.size);
	if (!validation.valid) {
		return { success: false, error: validation.error };
	}

	await ensureEbooksDir();

	const filename = generateFilename(file.name, bookId);
	const filepath = join(EBOOKS_DIR, filename);
	const format = extname(file.name).toLowerCase().replace('.', '');

	try {
		await writeUpload(file, filepath);

		// Compute KOReader-compatible partial MD5 hash for sync
		const md5 = await koreaderMd5OfFile(filepath);

		return {
			success: true,
			filename,
			format,
			md5
		};
	} catch (err) {
		console.error('Error saving ebook:', err);
		await unlink(filepath).catch(() => {});
		return { success: false, error: 'Failed to save ebook file' };
	}
}

/**
 * Write an uploaded file to disk by streaming it, never holding a second full copy in memory.
 * 'wx' by default: an existing file is never overwritten.
 */
export async function writeUpload(file: Blob, filepath: string, flags = 'wx'): Promise<void> {
	await pipeline(Readable.fromWeb(file.stream() as NodeWebReadableStream), createWriteStream(filepath, { flags }));
}

/**
 * A file as a web stream for a Response body, with backpressure: chunks are read only as fast
 * as the client takes them
 */
export function fileResponseStream(stream: Readable): ReadableStream<Uint8Array> {
	return Readable.toWeb(stream) as ReadableStream<Uint8Array>;
}

/**
 * Delete an ebook file
 */
export async function deleteEbook(filename: string): Promise<boolean> {
	if (!filename) return false;

	// Prevent path traversal
	const safeName = basename(filename);
	const filepath = join(EBOOKS_DIR, safeName);

	try {
		if (existsSync(filepath)) {
			await unlink(filepath);
			return true;
		}
		return false;
	} catch (err) {
		console.error('Error deleting ebook:', err);
		return false;
	}
}

/**
 * Get ebook file path (validates it exists and is in the ebooks directory)
 * Handles both simple filenames and full paths from BookDrop imports
 */
export function getEbookPath(filename: string): string | null {
	if (!filename) return null;

	// Handle paths that start with /ebooks/ (from BookDrop's saveEbookFile)
	let normalizedPath = filename;
	if (filename.startsWith('/ebooks/')) {
		normalizedPath = filename.substring(8); // Remove /ebooks/ prefix
	} else if (filename.startsWith('/covers/')) {
		// Wrong path type
		return null;
	}

	// For simple filenames, use basename; for subdirectory paths, use as-is
	const filepath = normalizedPath.includes('/')
		? join(EBOOKS_DIR, normalizedPath)
		: join(EBOOKS_DIR, basename(normalizedPath));

	// Security check - make sure we're in the ebooks dir
	const resolvedPath = join(process.cwd(), filepath);
	const resolvedEbooksDir = join(process.cwd(), EBOOKS_DIR);
	if (!resolvedPath.startsWith(resolvedEbooksDir)) {
		return null;
	}

	if (!existsSync(filepath)) {
		return null;
	}

	return filepath;
}

/**
 * Check if an ebook exists
 */
export function ebookExists(filename: string): boolean {
	return getEbookPath(filename) !== null;
}

/**
 * Get ebook file as a readable stream
 */
export function getEbookStream(filename: string): Readable | null {
	const filepath = getEbookPath(filename);
	if (!filepath) return null;

	return createReadStream(filepath);
}

/**
 * Get content type for ebook format
 */
export function getContentType(format: string): string {
	const types: Record<string, string> = {
		epub: 'application/epub+zip',
		pdf: 'application/pdf',
		cbz: 'application/x-cbz'
	};
	return types[format.toLowerCase()] || 'application/octet-stream';
}

/**
 * Extract EPUB metadata using basic ZIP parsing
 * This is a simplified version - for full metadata extraction,
 * we'd use a dedicated EPUB library on the server side
 */
export async function extractEpubMetadata(filename: string): Promise<EpubMetadata | null> {
	const filepath = getEbookPath(filename);
	if (!filepath) return null;

	try {
		// For now, return null - full EPUB parsing requires additional dependencies
		// The client-side epub.js will handle the actual parsing
		return null;
	} catch (err) {
		console.error('Error extracting EPUB metadata:', err);
		return null;
	}
}

export interface EpubMetadata {
	title?: string;
	author?: string;
	authors?: string[];
	description?: string;
	publisher?: string;
	language?: string;
	isbn?: string;
	series?: string;
	seriesIndex?: number;
	publishDate?: string;
	subjects?: string[];
	coverImage?: string; // Base64 data URL
	coverMimeType?: string;
}

export interface ReadingProgress {
	location: string; // CFI for EPUB, page for PDF
	percentage: number;
	chapter?: string;
	currentPage?: number;
	totalPages?: number;
	savedAt: string;
	source?: string; // 'koreader' when a device wrote it; percentage is always 0-100 then
}

/**
 * Parse reading progress from JSON string
 */
export function parseReadingProgress(json: string | null): ReadingProgress | null {
	if (!json) return null;

	try {
		return JSON.parse(json) as ReadingProgress;
	} catch {
		return null;
	}
}

/**
 * Stringify reading progress to JSON
 */
export function stringifyReadingProgress(progress: ReadingProgress): string {
	return JSON.stringify(progress);
}
