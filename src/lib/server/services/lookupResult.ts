/**
 * Shared pieces of the automatic metadata lookups (author photos from Wikipedia,
 * first publication from Wikidata / Open Library).
 */
import { duplicateNameKey } from '#lib/server/utils/nameNormalization.ts';

/** found: the value; no_match: the sources answered but nothing fits; failed: a source could not be reached */
export type LookupResult<T> = { status: 'found'; value: T } | { status: 'no_match' } | { status: 'failed'; error: string };

/**
 * Names the software and its public project page, as Wikimedia's User-Agent policy asks
 * (anonymous-looking agents are throttled harder). Nothing about this instance or its users.
 */
export const LOOKUP_USER_AGENT = 'BookShelf (+https://github.com/iamernie/BookShelf)';

const TIMEOUT_MS = 15_000;

/** Comparison key for names and titles: case, accents, quotes, punctuation and spaces do not count */
export function matchKey(s: string): string {
	return duplicateNameKey(
		s
			.normalize('NFD')
			.replace(/[̀-ͯ]/g, '')
			.replace(/['’‘"“”]/g, '')
	);
}

/**
 * GET a JSON document; throws on network errors, timeouts, non-2xx answers and API error
 * bodies (MediaWiki and Wikibase report errors such as internal database failures with HTTP 200)
 */
export async function fetchLookupJson<T>(url: string): Promise<T> {
	const host = new URL(url).hostname;
	const response = await fetch(url, {
		headers: { 'User-Agent': LOOKUP_USER_AGENT, Accept: 'application/json' },
		signal: AbortSignal.timeout(TIMEOUT_MS)
	});
	if (!response.ok) throw new Error(`${host} answered HTTP ${response.status}`);
	const body: unknown = await response.json();
	if (body && typeof body === 'object' && 'error' in body && body.error) {
		const { error } = body;
		const code = typeof error === 'object' && 'code' in error ? String(error.code) : String(error);
		throw new Error(`${host} answered with an error: ${code}`);
	}
	return body as T;
}

export function describeLookupError(err: unknown): string {
	return err instanceof Error ? err.message : String(err);
}
