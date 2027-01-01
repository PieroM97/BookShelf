/**
 * Cover Image Service
 * Handles downloading and storing book cover images
 */

import { writeFile, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import { join } from 'path';
import { randomBytes } from 'crypto';
import { safeFetch, SafeFetchError, downloadErrorMessage } from '#lib/server/utils/safeFetch.ts';

const COVERS_DIR = 'static/covers';

async function ensureCoversDir() {
	if (!existsSync(COVERS_DIR)) {
		await mkdir(COVERS_DIR, { recursive: true });
	}
}

function getExtension(url: string, contentType: string): string {
	const urlMatch = url.match(/\.(jpg|jpeg|png|gif|webp)(\?|$)/i);
	if (urlMatch) {
		return urlMatch[1].toLowerCase() === 'jpeg' ? 'jpg' : urlMatch[1].toLowerCase();
	}

	const typeMap: Record<string, string> = {
		'image/jpeg': 'jpg',
		'image/jpg': 'jpg',
		'image/png': 'png',
		'image/gif': 'gif',
		'image/webp': 'webp'
	};

	return typeMap[contentType] || 'jpg';
}

function generateFilename(bookId: number | undefined, extension: string): string {
	const timestamp = Date.now();
	const random = randomBytes(8).toString('hex');
	// The id can come from a request body: only a real id may become part of a file name
	if (Number.isInteger(bookId) && bookId! > 0) {
		return `book_${bookId}_${timestamp}_${random}.${extension}`;
	}
	return `cover_${timestamp}_${random}.${extension}`;
}

export type CoverImageType = 'jpg' | 'png' | 'gif' | 'webp';

export const MAX_COVER_BYTES = 10 * 1024 * 1024;

/**
 * Recognise a cover image from its first bytes, whatever its name or stated type says
 */
export function detectCoverImageType(buffer: Buffer): CoverImageType | null {
	if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
	if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
	if (buffer.length >= 6 && ['GIF87a', 'GIF89a'].includes(buffer.subarray(0, 6).toString('ascii'))) return 'gif';
	if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
	return null;
}

export class CoverImageError extends Error {}

/**
 * Save image bytes the user supplied (pasted or picked) as a cover
 * @returns The public path of the saved cover
 */
export async function saveCoverImage(buffer: Buffer, bookId?: number): Promise<string> {
	if (buffer.length === 0) throw new CoverImageError('The image is empty');
	if (buffer.length > MAX_COVER_BYTES) throw new CoverImageError('Image file too large (max 10MB)');
	const extension = detectCoverImageType(buffer);
	if (!extension) throw new CoverImageError('Only JPG, PNG, GIF and WebP images can be used as a cover');

	await ensureCoversDir();
	const filename = generateFilename(bookId, extension);
	await writeFile(join(COVERS_DIR, filename), buffer);
	return `/covers/${filename}`;
}

const DOWNLOAD_HEADERS = {
	'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
	Accept: 'image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
	'Accept-Language': 'en-US,en;q=0.9',
	Referer: 'https://books.google.com/'
};

/**
 * Download a cover image from a URL and save it locally. Addresses on the server's own network
 * are refused (safeFetch), redirects included.
 * @returns The public path of the saved cover
 * @throws CoverImageError with a message the user can be shown
 */
export async function fetchAndSaveCover(url: string, bookId?: number): Promise<string> {
	let result;
	try {
		result = await safeFetch(url, { headers: DOWNLOAD_HEADERS, maxBytes: MAX_COVER_BYTES, timeoutMs: 30_000 });
	} catch (err) {
		if (err instanceof SafeFetchError) throw new CoverImageError(downloadErrorMessage(err, 'cover image'));
		throw err;
	}

	const contentType = result.contentType || 'image/jpeg';
	if (!contentType.startsWith('image/')) {
		throw new CoverImageError('URL does not point to an image');
	}
	// Google Books sometimes returns tiny placeholder images
	if (result.body.length < 1000) {
		throw new CoverImageError('Image too small - likely a placeholder image');
	}

	await ensureCoversDir();
	const filename = generateFilename(bookId, getExtension(url, contentType));
	await writeFile(join(COVERS_DIR, filename), result.body);
	return `/covers/${filename}`;
}

/**
 * Download a cover image from a URL and save it locally
 * @param url The URL of the cover image
 * @param bookId Optional book ID to include in filename
 * @returns The local path to the saved cover image, or null if download failed
 */
export async function downloadCoverImage(url: string, bookId?: number): Promise<string | null> {
	if (!url) return null;
	try {
		return await fetchAndSaveCover(url, bookId);
	} catch (err) {
		console.error('[coverService] Cover download failed:', err instanceof Error ? err.message : err);
		return null;
	}
}
