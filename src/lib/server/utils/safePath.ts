import path from 'path';

/**
 * Resolves relPath under baseDir, or returns null when the result would leave baseDir
 * (`..` segments, an absolute path, a NUL byte) or would be baseDir itself.
 */
export function resolveInside(baseDir: string, relPath: string): string | null {
	if (!relPath || relPath.includes('\0')) return null;
	const base = path.resolve(baseDir);
	const full = path.resolve(base, relPath);
	const rel = path.relative(base, full);
	if (rel === '' || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return null;
	return full;
}

/**
 * A book cover as the app stores it: a file under /covers/ or an http(s) address.
 * Anything else could point a file-serving route at another file on the server.
 */
export function isSafeCoverUrl(value: string): boolean {
	if (value.includes('\0') || value.includes('\\')) return false;
	if (value.startsWith('/covers/')) {
		return !value.split('/').some((segment) => segment === '..' || segment === '.');
	}
	try {
		const url = new URL(value);
		return url.protocol === 'http:' || url.protocol === 'https:';
	} catch {
		return false;
	}
}
