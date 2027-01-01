/**
 * Author and narrator photos: download an image from a URL into static/photos, served at /photos/.
 * Used by "Download from URL" on the edit pages and by the automatic Wikipedia photo lookup.
 */
import { writeFile, mkdir } from 'fs/promises';
import { join } from 'path';
import { randomBytes } from 'crypto';
import { LOOKUP_USER_AGENT } from './lookupResult';
import { safeFetch, SafeFetchError, downloadErrorMessage } from '#lib/server/utils/safeFetch.ts';

const PHOTOS_DIR = join('static', 'photos');
const MAX_BYTES = 10 * 1024 * 1024;
const TIMEOUT_MS = 30_000;

export type PhotoOwner = 'author' | 'narrator';

/** A download the user can be told about (bad URL, not an image, too large, source refused) */
export class PhotoDownloadError extends Error {}

function extensionFor(url: string, contentType: string): string {
	const fromUrl = url.match(/\.(jpg|jpeg|png|gif|webp)(\?|$)/i);
	if (fromUrl) return fromUrl[1].toLowerCase() === 'jpeg' ? 'jpg' : fromUrl[1].toLowerCase();
	const byType: Record<string, string> = {
		'image/jpeg': 'jpg',
		'image/jpg': 'jpg',
		'image/png': 'png',
		'image/gif': 'gif',
		'image/webp': 'webp'
	};
	return byType[contentType] || 'jpg';
}

function filenameFor(type: PhotoOwner, id: number | undefined, extension: string): string {
	const stamp = `${Date.now()}_${randomBytes(8).toString('hex')}`;
	// The id can come from a request body: only a real id may become part of a file name
	return Number.isInteger(id) && id! > 0 ? `${type}_${id}_${stamp}.${extension}` : `${type}_${stamp}.${extension}`;
}

/**
 * Downloads the image and returns its public path, /photos/<file>; throws PhotoDownloadError.
 * Addresses on the server's own network are refused (safeFetch), redirects included.
 */
export async function downloadPhoto(url: string, type: PhotoOwner, id?: number): Promise<string> {
	let result;
	try {
		// Wikimedia refuses images to clients that do not name themselves
		result = await safeFetch(url, {
			headers: { 'User-Agent': LOOKUP_USER_AGENT, Accept: 'image/*' },
			maxBytes: MAX_BYTES,
			timeoutMs: TIMEOUT_MS
		});
	} catch (err) {
		if (err instanceof SafeFetchError) throw new PhotoDownloadError(downloadErrorMessage(err, 'photo'));
		throw err;
	}
	const contentType = result.contentType || 'image/jpeg';
	if (!contentType.startsWith('image/')) {
		throw new PhotoDownloadError('URL does not point to an image');
	}
	const buffer = result.body;

	await mkdir(PHOTOS_DIR, { recursive: true });
	const filename = filenameFor(type, id, extensionFor(url, contentType));
	await writeFile(join(PHOTOS_DIR, filename), buffer);
	return `/photos/${filename}`;
}
