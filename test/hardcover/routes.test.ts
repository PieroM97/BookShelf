import { describe, it, expect, beforeAll, vi } from 'vitest';

// The sync route only hands the run over: no real Hardcover call from these tests
vi.mock('#lib/server/services/hardcoverSyncService.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/server/services/hardcoverSyncService.ts')>();
	return { ...actual, requestHardcoverSync: vi.fn(() => 'started') };
});

import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { hardcoverLinks } from '#lib/server/db/schema.ts';
import { requestHardcoverSync } from '#lib/server/services/hardcoverSyncService.ts';
import { POST as SYNC } from '../../src/routes/api/account/hardcover/sync/+server.ts';
import { GET as LIST, POST as RESOLVE } from '../../src/routes/api/account/hardcover/matches/+server.ts';
import { seedDefaults, addBook } from '../helpers/fixtures';
import { connectedUser } from './fakeHardcover';

process.env.SESSION_SECRET = 'a-test-session-secret-that-is-long-enough-1234';


const ev = (userId: number | null, role = 'member', body?: string | unknown): never =>
	({
		request: new Request('http://x/api/account/hardcover/x', { method: 'POST', body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }),
		locals: { user: userId ? { id: userId, role } : null }
	}) as never;

let u: number;

beforeAll(async () => {
	await seedDefaults();
	u = await connectedUser('route-user');
});

describe('POST /api/account/hardcover/sync', () => {
	it('401 signed out, 403 for guests', async () => {
		expect((await SYNC(ev(null))).status).toBe(401);
		expect((await SYNC(ev(u, 'guest'))).status).toBe(403);
	});

	it('202 with no body (a sync) and with { preview: true }', async () => {
		const mocked = vi.mocked(requestHardcoverSync);
		mocked.mockClear();
		expect((await SYNC(ev(u))).status).toBe(202);
		expect((await SYNC(ev(u, 'member', { preview: true }))).status).toBe(202);
		expect(mocked.mock.calls.map((c) => [c[0], c[1]])).toEqual([[u, false], [u, true]]);
	});

	it('400 for a body that is not { preview?: boolean }', async () => {
		expect((await SYNC(ev(u, 'member', { preview: 'yes' }))).status).toBe(400);
		expect((await SYNC(ev(u, 'member', { preview: true, other: 1 }))).status).toBe(400);
		expect((await SYNC(ev(u, 'member', '{not json'))).status).toBe(400);
	});

	it('409 already_running and 400 not_connected from the service', async () => {
		vi.mocked(requestHardcoverSync).mockReturnValueOnce('already_running').mockReturnValueOnce('not_connected');
		const busy = await SYNC(ev(u));
		expect(busy.status).toBe(409);
		expect((await busy.json()).code).toBe('already_running');
		const none = await SYNC(ev(u));
		expect(none.status).toBe(400);
		expect((await none.json()).code).toBe('not_connected');
	});
});

describe('/api/account/hardcover/matches', () => {
	it('GET: 401 signed out, 403 for guests, no-store list of the caller’s own rows', async () => {
		expect((await LIST(ev(null))).status).toBe(401);
		expect((await LIST(ev(u, 'guest'))).status).toBe(403);
		const b = await addBook({ title: 'Listed', ownerId: u });
		const now = new Date().toISOString();
		await db.insert(hardcoverLinks).values({ userId: u, bookId: b, state: 'unmatched_bs', createdAt: now, updatedAt: now });

		const res = await LIST(ev(u));
		expect(res.status).toBe(200);
		expect(res.headers.get('cache-control')).toBe('no-store');
		const body = await res.json();
		expect(body.items).toEqual([expect.objectContaining({ state: 'unmatched_bs', book: expect.objectContaining({ id: b, title: 'Listed' }) })]);
	});

	it('POST validates the body before anything else', async () => {
		expect((await RESOLVE(ev(u, 'member', { linkId: 'x', action: 'skip' }))).status).toBe(400);
		expect((await RESOLVE(ev(u, 'member', { linkId: 1, action: 'delete_everything' }))).status).toBe(400);
		expect((await RESOLVE(ev(u, 'member', { linkId: 1, action: 'link_hc', hcBookId: -3 }))).status).toBe(400);
		expect((await RESOLVE(ev(u, 'member', { linkId: 1, action: 'link_hc', hcUrl: 'x'.repeat(600) }))).status).toBe(400);
		expect((await RESOLVE(ev(u, 'member', { linkId: 1, action: 'skip', extra: true }))).status).toBe(400);
		expect((await RESOLVE(ev(u, 'guest', { linkId: 1, action: 'skip' }))).status).toBe(403);
	});

	it('POST applies a decision and answers with the service status', async () => {
		const b = await addBook({ title: 'Decided', ownerId: u });
		const now = new Date().toISOString();
		const { id } = db.insert(hardcoverLinks).values({ userId: u, bookId: b, state: 'unmatched_bs', createdAt: now, updatedAt: now }).returning({ id: hardcoverLinks.id }).get();

		expect((await RESOLVE(ev(u, 'member', { linkId: id, action: 'not_on_hc' }))).status).toBe(200);
		const [row] = await db.select().from(hardcoverLinks).where(eq(hardcoverLinks.id, id));
		expect(row.state).toBe('ignored_bs');
		expect((await RESOLVE(ev(u, 'member', { linkId: 999999, action: 'not_on_hc' }))).status).toBe(404);
	});
});
