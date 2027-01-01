/**
 * Cross-site request check for browser requests that carry the session cookie.
 *
 * SvelteKit's own check is compiled in at build time (vite.config.ts), so a Docker image built
 * once could not know each install's addresses; it stays off and this runs instead. A request
 * that changes something (POST, PUT, PATCH, DELETE) and names an Origin is allowed only from:
 * - the server's own address as the app sees it (ORIGIN, or the Host the request came in on),
 * - the address the browser used to reach the server (its Host header, http or https),
 * - the extra addresses in TRUSTED_ORIGINS (comma-separated), for setups reached in other ways.
 * Requests without an Origin header come from apps and scripts, not from a page in a browser.
 */
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function originOf(value: string): string | null {
	try {
		const origin = new URL(value).origin;
		return origin === 'null' ? null : origin;
	} catch {
		return null;
	}
}

/** ORIGIN and TRUSTED_ORIGINS as origins (scheme, host and port), unparsable entries dropped */
export function trustedOriginsFromEnv(env: Record<string, string | undefined> = process.env): string[] {
	const listed = [env.ORIGIN ?? '', ...(env.TRUSTED_ORIGINS ?? '').split(',')];
	return listed
		.map((value) => value.trim())
		.filter(Boolean)
		.map(originOf)
		.filter((origin): origin is string => origin !== null);
}

/** True when a browser page on another site (or another port or subdomain) sent this request */
export function isCrossSiteRequest(request: Request, url: URL, trustedOrigins: string[]): boolean {
	if (!UNSAFE_METHODS.has(request.method)) return false;
	const origin = request.headers.get('origin');
	if (origin === null) return false;
	if (origin === url.origin) return false;
	const host = request.headers.get('host');
	if (host && (origin === `http://${host}` || origin === `https://${host}`)) return false;
	return !trustedOrigins.includes(origin);
}
