import { describe, it, expect, beforeEach } from 'vitest';
import {
	hcPost,
	parseDailyRemaining,
	HardcoverTokenRejected,
	HardcoverScopeMissing,
	HardcoverQuotaLow,
	HardcoverUnavailable,
	HardcoverRateLimited,
	HardcoverQueryError
} from '#lib/server/services/hardcoverApi.ts';

const TOKEN = 'hc_pat_secret-token-value-123';

type Reply = { status: number; body: unknown; headers?: Record<string, string> };

/** A fetch that answers from a queue and records what was sent */
function fakeFetch(replies: Reply[]) {
	const sent: { url: string; init: RequestInit }[] = [];
	const impl = (async (url: string | URL | Request, init?: RequestInit) => {
		sent.push({ url: String(url), init: init ?? {} });
		const r = replies.shift();
		if (!r) throw new Error('no more replies');
		return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json', ...(r.headers ?? {}) } });
	}) as typeof fetch;
	return { impl, sent };
}

const sleeps: number[] = [];
const sleep = async (ms: number) => {
	sleeps.push(ms);
};

async function caught(p: Promise<unknown>): Promise<Error> {
	try {
		await p;
	} catch (e) {
		return e as Error;
	}
	throw new Error('expected a rejection');
}

beforeEach(() => {
	sleeps.length = 0;
	delete (globalThis as Record<string, unknown>).__hardcoverPace;
	delete (globalThis as Record<string, unknown>).__hardcoverQuota;
});

describe('hcPost', () => {
	it('returns data and the daily remaining', async () => {
		const f = fakeFetch([{ status: 200, body: { data: { me: [{ id: 1 }] } }, headers: { RateLimit: '"Free";r=8;t=0, "daily";r=4231;t=51234' } }]);
		const res = await hcPost<{ me: { id: number }[] }>(TOKEN, 'query { me { id } }', {}, { fetchImpl: f.impl, sleep });
		expect(res.data.me[0].id).toBe(1);
		expect(res.dailyRemaining).toBe(4231);
		const headers = f.sent[0].init.headers as Record<string, string>;
		expect(headers.authorization).toBe(`Bearer ${TOKEN}`);
		expect(headers['User-Agent']).toMatch(/^BookShelf\//);
	});

	it('turns a 401 into HardcoverTokenRejected', async () => {
		const f = fakeFetch([{ status: 401, body: { error: 'invalid_token' } }]);
		expect(await caught(hcPost(TOKEN, 'query { me { id } }', {}, { fetchImpl: f.impl, sleep }))).toBeInstanceOf(HardcoverTokenRejected);
	});

	it('turns a missing scope into HardcoverScopeMissing with the scopes', async () => {
		const f = fakeFetch([{ status: 403, body: { error: 'insufficient_scope', error_description: 'x', scope: 'write:library' } }]);
		const err = await caught(hcPost(TOKEN, 'mutation { x }', {}, { fetchImpl: f.impl, sleep }));
		expect(err).toBeInstanceOf(HardcoverScopeMissing);
		expect((err as HardcoverScopeMissing).scopes).toEqual(['write:library']);
	});

	it('waits Retry-After seconds on a 429 and retries once', async () => {
		const f = fakeFetch([
			{ status: 429, body: { error: 'Too Many Requests' }, headers: { 'Retry-After': '2' } },
			{ status: 200, body: { data: { ok: true } } }
		]);
		const res = await hcPost<{ ok: boolean }>(TOKEN, 'query { ok }', {}, { fetchImpl: f.impl, sleep });
		expect(res.data.ok).toBe(true);
		expect(sleeps).toContain(2000);
		expect(f.sent).toHaveLength(2);
	});

	it('gives up after a second 429', async () => {
		const f = fakeFetch([
			{ status: 429, body: {}, headers: { 'Retry-After': '1' } },
			{ status: 429, body: {}, headers: { 'Retry-After': '1' } }
		]);
		expect(await caught(hcPost(TOKEN, 'query { ok }', {}, { fetchImpl: f.impl, sleep }))).toBeInstanceOf(HardcoverRateLimited);
	});

	it('turns GraphQL errors into HardcoverUnavailable', async () => {
		const f = fakeFetch([{ status: 200, body: { errors: [{ message: 'field not found' }] } }]);
		const err = await caught(hcPost(TOKEN, 'query { nope }', {}, { fetchImpl: f.impl, sleep }));
		expect(err).toBeInstanceOf(HardcoverQueryError);
		expect(err).toBeInstanceOf(HardcoverUnavailable);
		expect(err.message).toContain('field not found');
	});

	it('turns a 500 and a network failure into HardcoverUnavailable', async () => {
		const f = fakeFetch([{ status: 500, body: {} }]);
		expect(await caught(hcPost(TOKEN, 'query { ok }', {}, { fetchImpl: f.impl, sleep }))).toBeInstanceOf(HardcoverUnavailable);
		const broken = (async () => {
			throw new TypeError('fetch failed');
		}) as typeof fetch;
		expect(await caught(hcPost(TOKEN, 'query { ok }', {}, { fetchImpl: broken, sleep }))).toBeInstanceOf(HardcoverUnavailable);
	});

	it('refuses to send once the daily remaining is at the reserve, unless the reserve is 0', async () => {
		const f = fakeFetch([
			{ status: 200, body: { data: { ok: 1 } }, headers: { RateLimit: '"Free";r=8;t=0, "daily";r=1000;t=600' } },
			{ status: 200, body: { data: { ok: 2 } } }
		]);
		await hcPost(TOKEN, 'query { ok }', {}, { fetchImpl: f.impl, sleep });
		const err = await caught(hcPost(TOKEN, 'query { ok }', {}, { fetchImpl: f.impl, sleep }));
		expect(err).toBeInstanceOf(HardcoverQuotaLow);
		expect((err as HardcoverQuotaLow).resetInSec).toBeGreaterThan(0);
		expect(f.sent).toHaveLength(1);
		const res = await hcPost<{ ok: number }>(TOKEN, 'query { ok }', {}, { fetchImpl: f.impl, sleep, reserve: 0 });
		expect(res.data.ok).toBe(2);
	});

	it('never puts the token in an error', async () => {
		for (const reply of [
			{ status: 401, body: { error: `bad token ${TOKEN}` } },
			{ status: 403, body: { error: 'insufficient_scope', scope: 'read:me' } },
			{ status: 500, body: { error: TOKEN } },
			{ status: 200, body: { errors: [{ message: `oops ${TOKEN}` }] } }
		]) {
			const f = fakeFetch([reply]);
			const err = await caught(hcPost(TOKEN, 'query { ok }', {}, { fetchImpl: f.impl, sleep }));
			expect(JSON.stringify({ ...err, message: err.message, stack: err.stack })).not.toContain(TOKEN);
		}
	});

	it('spaces requests at least 1100 ms apart across callers', async () => {
		const f = fakeFetch([
			{ status: 200, body: { data: { a: 1 } } },
			{ status: 200, body: { data: { b: 2 } } }
		]);
		await Promise.all([
			hcPost(TOKEN, 'query { a }', {}, { fetchImpl: f.impl, sleep }),
			hcPost('another-token', 'query { b }', {}, { fetchImpl: f.impl, sleep })
		]);
		expect(f.sent).toHaveLength(2);
		expect(Math.max(...sleeps)).toBeGreaterThanOrEqual(1000);
	});
});

describe('parseDailyRemaining', () => {
	it('reads the daily bucket', () => {
		expect(parseDailyRemaining('"Free";r=8;t=0, "daily";r=4231;t=51234')).toBe(4231);
		expect(parseDailyRemaining('"daily";r=0;t=10')).toBe(0);
		expect(parseDailyRemaining(null)).toBeNull();
		expect(parseDailyRemaining('garbage')).toBeNull();
	});
});
