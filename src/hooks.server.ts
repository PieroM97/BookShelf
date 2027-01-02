import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { redirect, error, json } from '@sveltejs/kit';
import { dev } from '$app/env';
import { getSession } from '#lib/server/services/authService.ts';
import { authenticateOpds } from '#lib/server/services/opdsAuthService.ts';
import { authenticateApiToken, tokenAllowsMethod } from '#lib/server/services/apiTokenService.ts';
import { createLogger, logRequest, logError } from '#lib/server/services/loggerService.ts';
import { checkSetupNeeded } from '#lib/server/services/setupService.ts';
import { migrationStatus } from '#lib/server/db/index.ts';
import { startAbsSyncScheduler } from '#lib/server/services/absSyncService.ts';
import { startHardcoverSyncScheduler } from '#lib/server/services/hardcoverSyncService.ts';
import { startAudibleSuggestScheduler } from '#lib/server/services/audibleSuggestService.ts';
import { startEnrichmentScheduler } from '#lib/server/services/enrichmentService.ts';
import { initializeWatchers } from '#lib/server/services/fileWatcherService.ts';
import { startBackupScheduler } from '#lib/server/services/backupService.ts';
import { bypassNeedsRepair } from '#lib/server/services/localLoginService.ts';
import { logSecretBoxStatusAtBoot } from '#lib/server/services/absConnectionService.ts';
import { isCrossSiteRequest, trustedOriginsFromEnv } from '#lib/server/utils/originCheck.ts';
import { skipsSetupRedirect } from '#lib/server/utils/setupRedirect.ts';
import { rememberClientAddress, resolveClientAddress } from '#lib/server/middleware/rateLimiter.ts';
import { FALLBACK_CSP, WIDGET_CSP, addSources, nonceOf, snippetOrigins, withNonce } from '#lib/server/utils/csp.ts';
import { LOCALE_COOKIE, pickLocale } from '#lib/i18n/locale.ts';

const log = createLogger('hooks');

// Server startup: background jobs
export const init: ServerInit = () => {
	try {
		startAbsSyncScheduler();
	} catch (e) {
		log.error('Failed to start Audiobookshelf sync scheduler', { error: e instanceof Error ? e.message : String(e) });
	}
	try {
		// Members' Audiobookshelf keys are sealed under SESSION_SECRET; say so once when it is unusable
		logSecretBoxStatusAtBoot();
	} catch (e) {
		log.error('Failed to check secret storage', { error: e instanceof Error ? e.message : String(e) });
	}
	try {
		// Each member's hourly Hardcover library sync (Account → Hardcover, Sync on)
		startHardcoverSyncScheduler();
	} catch (e) {
		log.error('Failed to start Hardcover sync scheduler', { error: e instanceof Error ? e.message : String(e) });
	}
	try {
		startAudibleSuggestScheduler();
	} catch (e) {
		log.error('Failed to start Audible series refresh scheduler', { error: e instanceof Error ? e.message : String(e) });
	}
	try {
		// Author photos from Wikipedia, Released from the first publication
		startEnrichmentScheduler();
	} catch (e) {
		log.error('Failed to start the author photo and first publication scheduler', { error: e instanceof Error ? e.message : String(e) });
	}
	try {
		// Automatic backups with retention (Admin → Settings → Backups)
		startBackupScheduler();
	} catch (e) {
		log.error('Failed to start the backup scheduler', { error: e instanceof Error ? e.message : String(e) });
	}
	// BookDrop folders keep being watched across restarts
	initializeWatchers().catch((e) => log.error('Failed to start BookDrop folder watchers', { error: e instanceof Error ? e.message : String(e) }));
	// Read-only: password sign-in off with no emergency URL can only come from a hand edit or a restore
	bypassNeedsRepair()
		.then((broken) => {
			if (broken) log.error('Password sign-in is off but no emergency sign-in URL exists. An admin can create one with Rotate URL on the single sign-on settings page.');
		})
		.catch((e) => log.error('Failed to check the password sign-in setting', { error: e instanceof Error ? e.message : String(e) }));
};

// Optional analytics snippet (operator-set env var, full script tag).
// Injected before </body> on rendered pages; unset = zero markup emitted.
const UMAMI_SNIPPET = process.env.UMAMI_SNIPPET?.trim() || null;

// Security headers to add to all responses
const securityHeaders: Record<string, string> = {
	'X-Frame-Options': 'SAMEORIGIN',
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	// The camera is for the ISBN barcode scanner on the Add book page, this origin only
	'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
	// Pages keep SvelteKit's stricter per-request policy (kit.csp); this covers everything else
	'Content-Security-Policy': FALLBACK_CSP
};

// Where the analytics snippet loads from and reports to: pages let it connect there
const UMAMI_ORIGINS = UMAMI_SNIPPET ? snippetOrigins(UMAMI_SNIPPET) : [];

/**
 * The policy a response leaves with: widget embeds are framed by other sites (and their cover
 * fallback uses onerror); pages keep SvelteKit's nonce policy, opened to the analytics origins;
 * anything else gets the fallback.
 */
function pageCsp(isWidgetEmbed: boolean, fromSvelteKit: string | null): string {
	if (isWidgetEmbed) return WIDGET_CSP;
	if (fromSvelteKit) return addSources(fromSvelteKit, 'connect-src', UMAMI_ORIGINS);
	return FALLBACK_CSP;
}

// Add HSTS only in production (requires HTTPS)
if (!dev) {
	securityHeaders['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
}

// Cross-site request protection (replaces SvelteKit's build-time check, see originCheck.ts)
const TRUSTED_ORIGINS = trustedOriginsFromEnv();

const PUBLIC_PATHS = [
	'/login',
	'/reset-password',
	'/api/auth/login',
	'/api/auth/forgot-password',
	'/api/auth/reset-password',
	'/api/auth/oidc/providers',
	'/auth/oidc', // OIDC initiate and callback routes
	'/api/docs',
	'/docs',
	'/setup',
	'/api/setup',
	'/health',
	'/widgets',
	'/api/v1', // REST API v1 - uses widget token auth
	'/signup',
	'/api/auth/signup',
	'/upgrade',
	'/api/system/migration-status'
];

// Widget URLs carry a capability key in the path; never write it to the logs
const WIDGET_KEY_PATH = /^\/widgets\/(api|embed)\/w\/[^/]+/;

function redactWidgetKey(pathname: string): string {
	return pathname.replace(WIDGET_KEY_PATH, '/widgets/$1/w/[key]');
}

// Full URL for the debug log: the emergency sign-in secret (?t=) is replaced, then widget keys
function redactUrlForLog(url: URL): string {
	let href = url.href;
	if (url.searchParams.has('t')) {
		const copy = new URL(url.href);
		copy.searchParams.set('t', '[redacted]');
		href = copy.href;
	}
	return href.replace(url.pathname, redactWidgetKey(url.pathname));
}

// KOReader sync routes that use header-based auth (x-auth-user, x-auth-key)
// These are handled by the endpoints themselves, so we skip session auth for them
const KOREADER_SYNC_PATHS = [
	'/api/koreader/users/auth',
	'/api/koreader/users/create',
	'/api/koreader/syncs/progress'
];

// Kobo sync routes that use token-based auth (token in URL path)
// These are handled by the endpoints themselves, so we skip session auth for them
const KOBO_SYNC_PATH_PREFIX = '/api/kobo/';

// Handle Basic Auth for OPDS routes (same rules as the sign-in form; see opdsAuthService)
async function handleOPDSAuth(event: Parameters<Handle>[0]['event']): Promise<boolean> {
	const user = await authenticateOpds(event.request);
	if (!user) return false;
	event.locals.user = user;
	return true;
}

export const handle: Handle = async ({ event, resolve }) => {
	// Interface language: the account menu's choice (cookie), else the browser's, else English
	event.locals.locale = pickLocale(event.cookies.get(LOCALE_COOKIE), event.request.headers.get('accept-language'));
	// Who connected, for rate limits and logs (see resolveClientAddress)
	try {
		rememberClientAddress(event.request, resolveClientAddress(event.getClientAddress(), event.request.headers));
	} catch {
		// No client address (prerendering): limits fall back to a shared "unknown"
	}

	// Check if database migration is in progress
	const isUpgradePath = event.url.pathname.startsWith('/upgrade') ||
		event.url.pathname.startsWith('/api/system/migration-status');

	if (migrationStatus.inProgress && !isUpgradePath) {
		throw redirect(303, '/upgrade');
	}

	// A page on another site (or another port or subdomain of this one) must not act with the
	// visitor's session. Only requests carrying the session cookie can be abused that way.
	if (event.cookies.get('session') && isCrossSiteRequest(event.request, event.url, TRUSTED_ORIGINS)) {
		log.warn('Cross-site request refused', {
			method: event.request.method,
			path: redactWidgetKey(event.url.pathname),
			origin: event.request.headers.get('origin')
		});
		const message = 'Cross-site request refused. If you reach BookShelf at this address on purpose, add it to TRUSTED_ORIGINS.';
		return event.url.pathname.startsWith('/api/')
			? json({ message }, { status: 403 })
			: new Response(message, { status: 403, headers: { 'Content-Type': 'text/plain' } });
	}

	const isOPDSRoute = event.url.pathname.startsWith('/opds');

	// Handle OPDS routes with Basic Auth
	if (isOPDSRoute) {
		const isAuthenticated = await handleOPDSAuth(event);

		if (!isAuthenticated) {
			const authResponse = new Response('Unauthorized', {
				status: 401,
				headers: {
					'WWW-Authenticate': 'Basic realm="BookShelf OPDS"',
					'Content-Type': 'text/plain'
				}
			});
			// Add security headers to auth response
			for (const [header, value] of Object.entries(securityHeaders)) {
				authResponse.headers.set(header, value);
			}
			return authResponse;
		}

		const opdsResponse = await resolve(event);
		// Add security headers to OPDS response
		const opdsWithHeaders = new Response(opdsResponse.body, opdsResponse);
		for (const [header, value] of Object.entries(securityHeaders)) {
			opdsWithHeaders.headers.set(header, value);
		}
		return opdsWithHeaders;
	}

	// Handle KOReader sync routes - these use custom header auth (x-auth-user, x-auth-key)
	// Authentication is handled by the endpoints themselves
	const isKoreaderRoute = KOREADER_SYNC_PATHS.some((path) => event.url.pathname.startsWith(path));
	if (isKoreaderRoute) {
		const koreaderResponse = await resolve(event);
		// Add security headers
		const koreaderWithHeaders = new Response(koreaderResponse.body, koreaderResponse);
		for (const [header, value] of Object.entries(securityHeaders)) {
			koreaderWithHeaders.headers.set(header, value);
		}
		return koreaderWithHeaders;
	}

	// Handle Kobo sync routes - these use token-based auth (token in URL path)
	// Authentication is handled by the endpoints themselves
	// Exclude /api/kobo/settings and /api/kobo/ping which use normal session auth
	const isKoboRoute = event.url.pathname.startsWith(KOBO_SYNC_PATH_PREFIX) &&
		!event.url.pathname.startsWith('/api/kobo/settings') &&
		!event.url.pathname.startsWith('/api/kobo/ping');
	if (isKoboRoute) {
		const koboResponse = await resolve(event);
		// Add security headers
		const koboWithHeaders = new Response(koboResponse.body, koboResponse);
		for (const [header, value] of Object.entries(securityHeaders)) {
			koboWithHeaders.headers.set(header, value);
		}
		return koboWithHeaders;
	}

	const sessionId = event.cookies.get('session');

	if (sessionId) {
		const session = await getSession(sessionId);
		if (session) {
			event.locals.user = session.user;
		} else {
			// Invalid/expired session, clear cookie
			event.cookies.delete('session', { path: '/' });
		}
	}

	// Check for Bearer token authentication (API tokens)
	// Only check if no session auth and it's an API route
	if (!event.locals.user && event.url.pathname.startsWith('/api/')) {
		const authHeader = event.request.headers.get('Authorization');
		if (authHeader?.startsWith('Bearer ')) {
			const token = authHeader.slice(7);
			const auth = await authenticateApiToken(token);
			if (auth) {
				if (!tokenAllowsMethod(auth.permissions, event.request.method)) {
					return json({ message: 'This API token is read-only' }, { status: 403 });
				}
				event.locals.user = auth.user;
			}
		}
	}

	// Check if route requires authentication
	const isPublicPath = PUBLIC_PATHS.some((path) => event.url.pathname.startsWith(path));
	// Check if setup is needed (not for the setup pages themselves, nor for the health check)
	if (!skipsSetupRedirect(event.url.pathname)) {
		try {
			const setupStatus = await checkSetupNeeded();
			if (setupStatus.needsSetup) {
				throw redirect(303, '/setup');
			}
		} catch (e) {
			// If it's a redirect, rethrow it
			if (e instanceof Response || (e && typeof e === 'object' && 'status' in e)) {
				throw e;
			}
			// Otherwise log and continue (database might not be ready)
			log.warn('Setup check failed:', e as Record<string, unknown>);
		}
	}

	if (!event.locals.user && !isPublicPath) {
		throw redirect(303, '/login');
	}

	// Redirect logged-in users away from login page
	if (event.locals.user && event.url.pathname === '/login') {
		throw redirect(303, '/');
	}

	// Log request with timing
	const start = Date.now();
	// The snippet runs under the page's policy: it takes the nonce SvelteKit gave its own scripts
	let pageNonce: string | null = null;
	const response = await resolve(event, {
		transformPageChunk: ({ html, done }) => {
			// The page's language, for screen readers, hyphenation and the browser's translate offer
			let out = html.replace('<html lang="en">', `<html lang="${event.locals.locale}">`);
			if (UMAMI_SNIPPET) {
				pageNonce ??= nonceOf(html);
				if (done && out.includes('</body>')) out = out.replace('</body>', `${withNonce(UMAMI_SNIPPET, pageNonce)}</body>`);
			}
			return out;
		}
	});
	const duration = Date.now() - start;

	logRequest(event.request.method, redactWidgetKey(event.url.pathname), response.status, duration);

	// Add security headers to response
	// Widget embeds are iframed by external sites (no X-Frame-Options) and set their
	// own Referrer-Policy (no-referrer) so the keyed URL never leaks as a referer
	const isWidgetEmbed = event.url.pathname.startsWith('/widgets/embed/w/');
	const responseWithHeaders = new Response(response.body, response);
	for (const [header, value] of Object.entries(securityHeaders)) {
		if (isWidgetEmbed && (header === 'X-Frame-Options' || header === 'Referrer-Policy')) continue;
		if (header === 'Content-Security-Policy') {
			responseWithHeaders.headers.set(header, pageCsp(isWidgetEmbed, response.headers.get(header)));
			continue;
		}
		responseWithHeaders.headers.set(header, value);
	}

	return responseWithHeaders;
};

// Global error handler
export const handleError: HandleServerError = async (input) => {
	const { event } = input;

	// An error() the app threw on purpose already carries the body it wants
	// sent (message and, where set, code): pass it through untouched
	if (input.kind === 'app') {
		return input.error;
	}

	if (input.kind === 'unknown') {
		// Real faults (thrown by our code or code it calls): log with a stack
		const err = input.error;
		const where = `${event.request.method} ${redactWidgetKey(event.url.pathname)}`;
		logError(err instanceof Error ? err : new Error(String(err)), where);
		return { message: 'Internal Server Error' };
	}

	// Framework errors (404s, 405s...) and validation errors are expected
	// client traffic, not server faults: keep them out of the error log and
	// let kit's defaults (status + safe message) stand
	log.debug('Error details', {
		kind: input.kind,
		url: redactUrlForLog(event.url),
		method: event.request.method,
		userAgent: event.request.headers.get('user-agent')
	});
};
