/**
 * A link typed by a user (an author's website, a Wikipedia page) made safe to put in an href:
 * http(s) addresses are kept, a bare host like "example.com/about" gets https://, and anything
 * else (javascript:, data:, mailto:, relative paths, garbage) gives null. Used when saving and
 * again when rendering, so rows saved before the check can't run script either.
 */
export function externalLink(value: string | null | undefined): string | null {
	const trimmed = value?.trim();
	if (!trimmed) return null;

	const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed);
	const candidate = hasScheme ? trimmed : /^[^\s/?#]+\.[^\s/?#]+([/?#]\S*)?$/.test(trimmed) ? `https://${trimmed}` : null;
	if (!candidate) return null;

	try {
		const url = new URL(candidate);
		return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
	} catch {
		return null;
	}
}
