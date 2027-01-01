/** The most rows one list request returns, whatever `limit` asks for (the UI asks for at most 200) */
export const MAX_PAGE_SIZE = 500;

/**
 * A whole number from the query string, held to [min, max]; the fallback when it is missing or
 * not a number. Before, `limit=1000000` read the whole table and `limit=abc` or `page=-5` reached
 * the query as NaN or a negative offset.
 */
export function intParam(url: URL, name: string, fallback: number, max = Number.MAX_SAFE_INTEGER, min = 1): number {
	const raw = url.searchParams.get(name);
	const n = raw === null ? Number.NaN : Number.parseInt(raw, 10);
	if (!Number.isFinite(n)) return fallback;
	return Math.min(Math.max(n, min), max);
}

/** `limit` (page size), 1 to MAX_PAGE_SIZE unless a lower max is given */
export function limitParam(url: URL, fallback: number, max = MAX_PAGE_SIZE): number {
	return intParam(url, 'limit', fallback, max);
}

/** `page`, from 1 */
export function pageParam(url: URL): number {
	return intParam(url, 'page', 1);
}
