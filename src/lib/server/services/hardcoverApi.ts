/**
 * Hardcover GraphQL transport, shared by every Hardcover feature on the server.
 *
 * - One request at a time across the whole server, 1.1 s apart (free plan: 60 a minute, burst 10).
 * - A 429 waits the seconds Hardcover states (Retry-After) and is retried once.
 * - The daily quota (5,000 on the free plan) is read from the RateLimit header; callers that can
 *   wait (the library sync) keep a reserve and get HardcoverQuotaLow instead of spending it.
 * - The token is sent only in the authorization header: never in an error, a log line or a result.
 */

import { APP_CONFIG } from '#lib/config/app.ts';
import { secretFingerprint } from './secretBox';

export const HARDCOVER_API_URL = 'https://api.hardcover.app/v1/graphql';
const MIN_GAP_MS = 1100;
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_RESERVE = 1000;

export class HardcoverTokenRejected extends Error {
	constructor() {
		super('Hardcover rejected the token (missing, invalid or expired)');
		this.name = 'HardcoverTokenRejected';
	}
}

export class HardcoverScopeMissing extends Error {
	constructor(readonly scopes: string[]) {
		super(`The Hardcover token lacks a permission: ${scopes.join(', ') || 'unknown'}`);
		this.name = 'HardcoverScopeMissing';
	}
}

export class HardcoverQuotaLow extends Error {
	constructor(readonly resetInSec: number) {
		super('The Hardcover daily quota is nearly spent');
		this.name = 'HardcoverQuotaLow';
	}
}

export class HardcoverUnavailable extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'HardcoverUnavailable';
	}
}

/** A 429 twice in a row: wait for the next run */
export class HardcoverRateLimited extends HardcoverUnavailable {
	constructor() {
		super('Hardcover is rate limiting requests');
		this.name = 'HardcoverRateLimited';
	}
}

/** Hardcover answered, with GraphQL errors: about this request, not the connection */
export class HardcoverQueryError extends HardcoverUnavailable {
	constructor(message: string) {
		super(message);
		this.name = 'HardcoverQueryError';
	}
}

export interface HcCallOptions {
	fetchImpl?: typeof fetch;
	sleep?: (ms: number) => Promise<void>;
	timeoutMs?: number;
	/** Daily requests to leave for others; the library sync keeps the default, interactive features pass 0 */
	reserve?: number;
}

type PaceGlobal = typeof globalThis & {
	__hardcoverPace?: { last: number; chain: Promise<void> };
	__hardcoverQuota?: Map<string, { remaining: number; resetAt: number }>;
};

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Wait for this caller's turn: one request at a time server-wide, MIN_GAP_MS apart (survives HMR) */
export function hcPace(sleep: (ms: number) => Promise<void> = realSleep): Promise<void> {
	const g = globalThis as PaceGlobal;
	const st = (g.__hardcoverPace ??= { last: 0, chain: Promise.resolve() });
	const turn = st.chain.then(async () => {
		const wait = st.last + MIN_GAP_MS - Date.now();
		if (wait > 0) await sleep(wait);
		st.last = Date.now();
	});
	st.chain = turn.catch(() => undefined);
	return turn;
}

/** Remaining requests of the "daily" bucket in a RateLimit header, e.g. `"Free";r=8;t=0, "daily";r=4231;t=51234` */
export function parseDailyRemaining(header: string | null): number | null {
	return parseDaily(header)?.remaining ?? null;
}

function parseDaily(header: string | null): { remaining: number; resetInSec: number } | null {
	if (!header) return null;
	const m = /"daily";r=(\d+);t=(\d+)/.exec(header);
	return m ? { remaining: Number(m[1]), resetInSec: Number(m[2]) } : null;
}

function quotaBook(): Map<string, { remaining: number; resetAt: number }> {
	const g = globalThis as PaceGlobal;
	return (g.__hardcoverQuota ??= new Map());
}

/** Strip anything that could carry the token out of text Hardcover sent back */
function scrub(text: string, token: string): string {
	return token ? text.split(token).join('[token]') : text;
}

async function send(token: string, body: string, opts: HcCallOptions): Promise<Response> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
	try {
		return await (opts.fetchImpl ?? fetch)(HARDCOVER_API_URL, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json',
				authorization: `Bearer ${token}`,
				'User-Agent': `BookShelf/${APP_CONFIG.version} (self-hosted; Hardcover sync)`
			},
			body,
			signal: controller.signal
		});
	} catch (e) {
		const aborted = e instanceof Error && e.name === 'AbortError';
		throw new HardcoverUnavailable(aborted ? 'Hardcover did not answer in time' : 'Hardcover could not be reached');
	} finally {
		clearTimeout(timer);
	}
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
	try {
		const body = await res.json();
		return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
	} catch {
		return {};
	}
}

/**
 * POST one GraphQL request. Throws HardcoverTokenRejected (401), HardcoverScopeMissing (403
 * insufficient_scope), HardcoverQuotaLow (daily remaining at or under the reserve, nothing sent) or
 * HardcoverUnavailable (anything else: network, timeout, 5xx, other 403s, GraphQL errors, a second 429).
 */
export async function hcPost<T>(token: string, query: string, variables: Record<string, unknown>, opts: HcCallOptions = {}): Promise<{ data: T; dailyRemaining: number | null }> {
	const sleep = opts.sleep ?? realSleep;
	const reserve = opts.reserve ?? DEFAULT_RESERVE;
	const key = secretFingerprint(token);
	const quota = quotaBook().get(key);
	if (reserve > 0 && quota && quota.remaining <= reserve && Date.now() < quota.resetAt) {
		throw new HardcoverQuotaLow(Math.ceil((quota.resetAt - Date.now()) / 1000));
	}

	const body = JSON.stringify({ query, variables });
	for (let attempt = 0; attempt < 2; attempt++) {
		await hcPace(sleep);
		const res = await send(token, body, opts);

		const daily = parseDaily(res.headers.get('ratelimit'));
		if (daily) quotaBook().set(key, { remaining: daily.remaining, resetAt: Date.now() + daily.resetInSec * 1000 });

		if (res.status === 429) {
			if (attempt === 0) {
				const wait = Number(res.headers.get('retry-after'));
				await sleep((Number.isFinite(wait) && wait > 0 ? wait : 10) * 1000);
				continue;
			}
			throw new HardcoverRateLimited();
		}
		const json = await readJson(res);
		if (res.status === 401) throw new HardcoverTokenRejected();
		if (res.status === 403) {
			if (json.error === 'insufficient_scope') {
				const scopes = typeof json.scope === 'string' ? json.scope.split(/[\s,]+/).filter(Boolean) : [];
				throw new HardcoverScopeMissing(scopes);
			}
			throw new HardcoverUnavailable(`Hardcover refused the request (${scrub(String(json.error ?? 'forbidden'), token)})`);
		}
		if (!res.ok) throw new HardcoverUnavailable(`Hardcover answered HTTP ${res.status}`);
		if (Array.isArray(json.errors) && json.errors.length > 0) {
			const first = json.errors[0] as { message?: unknown };
			throw new HardcoverQueryError(`Hardcover query failed: ${scrub(String(first?.message ?? 'unknown error'), token)}`);
		}
		return { data: (json.data ?? {}) as T, dailyRemaining: daily?.remaining ?? null };
	}
	throw new HardcoverRateLimited();
}
