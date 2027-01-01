/**
 * Content Security Policy helpers.
 *
 * Pages get SvelteKit's per-request policy (kit.csp in vite.config.ts): scripts only from
 * BookShelf itself or with that request's nonce. Everything else (API answers, files, feeds)
 * gets FALLBACK_CSP from the hook. The optional analytics snippet (UMAMI_SNIPPET) is an
 * operator-set script tag: it gets the page's nonce, and its origins may receive its data.
 */

/** For responses that aren't pages: no plugins, no <base>, no inline handlers, framed only by BookShelf */
export const FALLBACK_CSP = "base-uri 'self'; object-src 'none'; script-src-attr 'none'; frame-ancestors 'self'";

/** Widget embeds are framed by other sites and their cover fallback uses onerror */
export const WIDGET_CSP = "base-uri 'self'; object-src 'none'";

/** The nonce SvelteKit put on its own scripts in this chunk of the page, if any */
export function nonceOf(html: string): string | null {
	return /<script[^>]*\snonce="([^"]+)"/.exec(html)?.[1] ?? null;
}

/** The snippet with the page's nonce on each of its script tags */
export function withNonce(snippet: string, nonce: string | null): string {
	if (!nonce) return snippet;
	return snippet.replace(/<script\b(?![^>]*\snonce=)/gi, `<script nonce="${nonce}"`);
}

/** http(s) origins the snippet loads from or reports to (src and data-host-url attributes) */
export function snippetOrigins(snippet: string): string[] {
	const origins = new Set<string>();
	for (const match of snippet.matchAll(/\s(?:src|data-host-url)\s*=\s*["']([^"']+)["']/gi)) {
		try {
			const url = new URL(match[1]);
			if (url.protocol === 'https:' || url.protocol === 'http:') origins.add(url.origin);
		} catch {
			// a relative src is already covered by 'self'
		}
	}
	return [...origins];
}

/** The policy with extra sources added to one directive (created if the policy lacks it) */
export function addSources(policy: string, directive: string, sources: string[]): string {
	if (sources.length === 0) return policy;
	const parts = policy.split(';').map((p) => p.trim()).filter(Boolean);
	const at = parts.findIndex((p) => p.split(/\s+/)[0] === directive);
	if (at === -1) return [...parts, `${directive} ${sources.join(' ')}`].join('; ');
	const have = new Set(parts[at].split(/\s+/).slice(1));
	const extra = sources.filter((s) => !have.has(s));
	if (extra.length > 0) parts[at] = `${parts[at]} ${extra.join(' ')}`;
	return parts.join('; ');
}
