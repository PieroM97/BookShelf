/**
 * Basic Auth for the OPDS catalog. E-reader apps send it with every request, so each one is a
 * password check held to the sign-in form's rules: the password sign-in switch, a per-IP limit on
 * failed attempts, the account lockout, admin approval and email verification.
 *
 * An API token also works as the password (any user name). That is how single sign-on accounts,
 * which have no password, and everyone while password sign-in is off reach the catalog.
 */
import { validateCredentials, isEmailVerified, getUserApprovalStatus, type AuthUser } from './authService';
import { validateToken as validateApiToken, looksLikeApiToken } from './apiTokenService';
import { isLocalLoginDisabled } from './localLoginService';
import { getSetting } from './settingsService';
import { createLogger } from './loggerService';
import { loginLimiter, getClientIP } from '#lib/server/middleware/rateLimiter.ts';

const log = createLogger('opds-auth');
const LIMIT_KEY = 'opds';

function readBasicCredentials(request: Request): { email: string; password: string } | null {
	const header = request.headers.get('Authorization');
	if (!header?.startsWith('Basic ')) return null;
	// UTF-8, and split at the first colon only: a password may contain colons
	const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
	const sep = decoded.indexOf(':');
	if (sep <= 0) return null;
	const password = decoded.slice(sep + 1);
	if (!password) return null;
	return { email: decoded.slice(0, sep).trim().toLowerCase(), password };
}

/** The sign-in form refuses these accounts after a correct password; so does OPDS */
async function accountMaySignIn(userId: number): Promise<boolean> {
	const approval = await getUserApprovalStatus(userId);
	if (approval === 'pending' || approval === 'rejected') return false;
	if ((await getSetting('registration.require_email_verification')) === 'true') {
		return isEmailVerified(userId);
	}
	return true;
}

/** The signed-in user for an OPDS request, or null (answer 401) */
export async function authenticateOpds(request: Request): Promise<AuthUser | null> {
	const credentials = readBasicCredentials(request);
	if (!credentials) return null;

	try {
		if (looksLikeApiToken(credentials.password)) {
			const user = await validateApiToken(credentials.password);
			if (user) return user;
		}

		if (await isLocalLoginDisabled()) return null;

		// Blocked clients get no password check at all (no bcrypt work either)
		if (loginLimiter.isBlocked(request, LIMIT_KEY)) return null;

		const user = await validateCredentials(credentials.email, credentials.password);
		if (!user) {
			// Only failures count: a reader app authenticates every page it loads
			loginLimiter.check(request, LIMIT_KEY);
			return null;
		}
		return (await accountMaySignIn(user.id)) ? user : null;
	} catch (e) {
		log.error('OPDS sign-in check failed; refusing it', { error: e instanceof Error ? e.message : String(e), ip: getClientIP(request) });
		return null;
	}
}
