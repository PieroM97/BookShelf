import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { hardcoverConnections, hardcoverLinks, userBooks } from '#lib/server/db/schema.ts';
import {
	connectHardcover,
	disconnectHardcover,
	setHardcoverSyncEnabled,
	getHardcoverConnectionView,
	openHardcoverToken,
	NEW_TOKEN_URL
} from '#lib/server/services/hardcoverConnectionService.ts';
import { HardcoverTokenRejected, HardcoverUnavailable } from '#lib/server/services/hardcoverApi.ts';
import type { HardcoverLibraryApi } from '#lib/server/services/hardcoverLibrary.ts';
import { setSetting } from '#lib/server/services/settingsService.ts';
import { seedDefaults, createUser, addBook, setState } from '../helpers/fixtures';
import { GET, PUT, PATCH, DELETE } from '../../src/routes/api/account/hardcover/+server.ts';

process.env.SESSION_SECRET = 'a-test-session-secret-that-is-long-enough-1234';

const TOKEN = 'hc_pat_connection-test-token-AAAAAAAAAAAAAAAAAAAAAAAA';
const TOKEN2 = 'hc_pat_connection-test-token-BBBBBBBBBBBBBBBBBBBBBBBB';

/** A fake Hardcover that knows one account per token */
function fakeLib(accounts: Record<string, { id: number; username: string; missing?: string[]; down?: boolean }>) {
	const seen: string[] = [];
	const lib = (token: string): HardcoverLibraryApi => {
		seen.push(token);
		const account = accounts[token];
		return {
			dailyRemaining: null,
			async me() {
				if (account?.down) throw new HardcoverUnavailable('Hardcover could not be reached');
				if (!account) throw new HardcoverTokenRejected();
				return { id: account.id, username: account.username };
			},
			async checkScopes() {
				return account?.missing ?? [];
			}
		} as unknown as HardcoverLibraryApi;
	};
	return { lib, seen };
}

let member: number;
let admin: number;
let other: number;

beforeAll(async () => {
	await seedDefaults();
	member = await createUser('hc-conn-member');
	other = await createUser('hc-conn-other');
	admin = await createUser('hc-conn-admin');
});

beforeEach(async () => {
	await db.delete(hardcoverLinks);
	await db.delete(hardcoverConnections);
});

describe('connectHardcover', () => {
	it('stores the token sealed with a fingerprint and the Hardcover id and username; sync starts off', async () => {
		const { lib } = fakeLib({ [TOKEN]: { id: 239402, username: 'reader' } });
		const res = await connectHardcover({ userId: member, actorRole: 'member', token: ` Bearer ${TOKEN} ` }, { lib });
		expect(res.ok).toBe(true);
		const [row] = await db.select().from(hardcoverConnections).where(eq(hardcoverConnections.userId, member));
		expect(row.tokenCiphertext).not.toContain(TOKEN);
		expect(row.tokenFingerprint).toBeTruthy();
		expect(row).toMatchObject({ hcUserId: 239402, hcUsername: 'reader', syncEnabled: 0 });
		expect(openHardcoverToken(row)).toBe(TOKEN);
		if (res.ok) expect(res.view).toMatchObject({ connected: true, hcUsername: 'reader', syncEnabled: false });
	});

	it('never puts the token in a view or a result', async () => {
		const { lib } = fakeLib({ [TOKEN]: { id: 1, username: 'u' } });
		const results = [
			await connectHardcover({ userId: member, actorRole: 'member', token: TOKEN }, { lib }),
			await connectHardcover({ userId: other, actorRole: 'member', token: TOKEN }, { lib }),
			await connectHardcover({ userId: other, actorRole: 'member', token: 'hc_pat_unknown' }, { lib }),
			await getHardcoverConnectionView(member, 'member'),
			await setHardcoverSyncEnabled(member, true)
		];
		for (const r of results) expect(JSON.stringify(r)).not.toContain(TOKEN);
	});

	it('refuses a token Hardcover rejects with 400 token_rejected', async () => {
		const { lib } = fakeLib({});
		expect(await connectHardcover({ userId: member, actorRole: 'member', token: TOKEN }, { lib })).toMatchObject({ ok: false, status: 400, code: 'token_rejected' });
	});

	it('refuses an empty or malformed token with 400 invalid_token, without calling Hardcover', async () => {
		const { lib, seen } = fakeLib({ [TOKEN]: { id: 1, username: 'u' } });
		for (const token of ['', '   ', 42, 'two words', null]) {
			expect(await connectHardcover({ userId: member, actorRole: 'member', token }, { lib })).toMatchObject({ ok: false, status: 400, code: 'invalid_token' });
		}
		expect(seen).toHaveLength(0);
	});

	it('refuses a token missing scopes with 400 scope_missing and the list', async () => {
		const { lib } = fakeLib({ [TOKEN]: { id: 1, username: 'u', missing: ['read:lists'] } });
		expect(await connectHardcover({ userId: member, actorRole: 'member', token: TOKEN }, { lib })).toMatchObject({ ok: false, status: 400, code: 'scope_missing', scopes: ['read:lists'] });
	});

	it('answers 502 unavailable when Hardcover cannot be reached', async () => {
		const { lib } = fakeLib({ [TOKEN]: { id: 1, username: 'u', down: true } });
		expect(await connectHardcover({ userId: member, actorRole: 'member', token: TOKEN }, { lib })).toMatchObject({ ok: false, status: 502, code: 'unavailable' });
	});

	it('refuses a Hardcover account already connected to another BookShelf user with 409 already_linked', async () => {
		const { lib } = fakeLib({ [TOKEN]: { id: 7, username: 'u' }, [TOKEN2]: { id: 7, username: 'u' } });
		await connectHardcover({ userId: member, actorRole: 'member', token: TOKEN }, { lib });
		expect(await connectHardcover({ userId: other, actorRole: 'member', token: TOKEN2 }, { lib })).toMatchObject({ ok: false, status: 409, code: 'already_linked' });
	});

	it('reconnecting with a new token for the same account replaces it and keeps links and the switch', async () => {
		const { lib } = fakeLib({ [TOKEN]: { id: 8, username: 'u' }, [TOKEN2]: { id: 8, username: 'u' } });
		await connectHardcover({ userId: member, actorRole: 'member', token: TOKEN }, { lib });
		await setHardcoverSyncEnabled(member, true);
		const b = await addBook({ title: 'Kept link', ownerId: member });
		await db.insert(hardcoverLinks).values({ userId: member, bookId: b, hcBookId: 5, state: 'linked', createdAt: 'x', updatedAt: 'x' });
		await connectHardcover({ userId: member, actorRole: 'member', token: TOKEN2 }, { lib });
		const [row] = await db.select().from(hardcoverConnections).where(eq(hardcoverConnections.userId, member));
		expect(openHardcoverToken(row)).toBe(TOKEN2);
		expect(row.syncEnabled).toBe(1);
		expect(await db.select().from(hardcoverLinks).where(eq(hardcoverLinks.userId, member))).toHaveLength(1);
	});

	it('connecting another Hardcover account drops the old links and turns sync off', async () => {
		const { lib } = fakeLib({ [TOKEN]: { id: 9, username: 'a' }, [TOKEN2]: { id: 10, username: 'b' } });
		await connectHardcover({ userId: member, actorRole: 'member', token: TOKEN }, { lib });
		await setHardcoverSyncEnabled(member, true);
		const b = await addBook({ title: 'Old account link', ownerId: member });
		await db.insert(hardcoverLinks).values({ userId: member, bookId: b, hcBookId: 5, state: 'linked', createdAt: 'x', updatedAt: 'x' });
		await connectHardcover({ userId: member, actorRole: 'member', token: TOKEN2 }, { lib });
		const [row] = await db.select().from(hardcoverConnections).where(eq(hardcoverConnections.userId, member));
		expect(row).toMatchObject({ hcUserId: 10, syncEnabled: 0, initialSyncDoneAt: null });
		expect(await db.select().from(hardcoverLinks).where(eq(hardcoverLinks.userId, member))).toHaveLength(0);
	});

	it('useMetadataKey: 403 for a non-admin, 400 with no key saved, a copy for an admin', async () => {
		const { lib } = fakeLib({ [TOKEN]: { id: 11, username: 'admin' } });
		await setSetting('metadata.hardcover_api_key', '');
		expect(await connectHardcover({ userId: member, actorRole: 'member', useMetadataKey: true }, { lib })).toMatchObject({ ok: false, status: 403, code: 'forbidden' });
		expect(await connectHardcover({ userId: admin, actorRole: 'admin', useMetadataKey: true }, { lib })).toMatchObject({ ok: false, status: 400, code: 'no_metadata_key' });
		await setSetting('metadata.hardcover_api_key', `Bearer ${TOKEN}`);
		expect((await connectHardcover({ userId: admin, actorRole: 'admin', useMetadataKey: true }, { lib })).ok).toBe(true);
		await setSetting('metadata.hardcover_api_key', TOKEN2);
		const [row] = await db.select().from(hardcoverConnections).where(eq(hardcoverConnections.userId, admin));
		expect(openHardcoverToken(row)).toBe(TOKEN);
		expect((await getHardcoverConnectionView(admin, 'admin')).canUseMetadataKey).toBe(true);
		expect((await getHardcoverConnectionView(member, 'member')).canUseMetadataKey).toBe(false);
	});

	it('answers 503 secret_unavailable when SESSION_SECRET cannot seal', async () => {
		const { lib, seen } = fakeLib({ [TOKEN]: { id: 12, username: 'u' } });
		const saved = process.env.SESSION_SECRET;
		process.env.SESSION_SECRET = 'short';
		try {
			expect(await connectHardcover({ userId: member, actorRole: 'member', token: TOKEN }, { lib })).toMatchObject({ ok: false, status: 503, code: 'secret_unavailable' });
		} finally {
			process.env.SESSION_SECRET = saved;
		}
		expect(seen).toHaveLength(0);
	});

	it('refuses guests with 403 forbidden', async () => {
		const { lib } = fakeLib({ [TOKEN]: { id: 13, username: 'u' } });
		expect(await connectHardcover({ userId: member, actorRole: 'guest', token: TOKEN }, { lib })).toMatchObject({ ok: false, status: 403, code: 'forbidden' });
	});
});

describe('view, switch and disconnect', () => {
	it('an unconnected view carries the new token link', async () => {
		const view = await getHardcoverConnectionView(member, 'member');
		expect(view).toMatchObject({ connected: false, syncEnabled: false, initialSyncDone: false, toMatch: 0, newTokenUrl: NEW_TOKEN_URL });
		expect(NEW_TOKEN_URL).toMatch(/^https:\/\/hardcover\.app\/account\/api/);
		expect(NEW_TOKEN_URL).toContain('write:library');
	});

	it('counts books waiting in To match', async () => {
		const { lib } = fakeLib({ [TOKEN]: { id: 14, username: 'u' } });
		await connectHardcover({ userId: member, actorRole: 'member', token: TOKEN }, { lib });
		const b = await addBook({ title: 'Waiting', ownerId: member });
		await db.insert(hardcoverLinks).values([
			{ userId: member, bookId: b, state: 'unmatched_bs', createdAt: 'x', updatedAt: 'x' },
			{ userId: member, hcBookId: 77, state: 'unmatched_hc', createdAt: 'x', updatedAt: 'x' },
			{ userId: member, hcBookId: 78, state: 'ignored_hc', createdAt: 'x', updatedAt: 'x' }
		]);
		expect((await getHardcoverConnectionView(member, 'member')).toMatch).toBe(2);
	});

	it('disconnect removes the connection and the links, never user_books', async () => {
		const { lib } = fakeLib({ [TOKEN]: { id: 15, username: 'u' } });
		await connectHardcover({ userId: member, actorRole: 'member', token: TOKEN }, { lib });
		const b = await addBook({ title: 'Stays', ownerId: member });
		await setState(member, b, { status: 'READ', rating: 4 });
		await db.insert(hardcoverLinks).values({ userId: member, bookId: b, hcBookId: 5, state: 'linked', createdAt: 'x', updatedAt: 'x' });
		await disconnectHardcover(member);
		expect(await db.select().from(hardcoverConnections).where(eq(hardcoverConnections.userId, member))).toHaveLength(0);
		expect(await db.select().from(hardcoverLinks).where(eq(hardcoverLinks.userId, member))).toHaveLength(0);
		const [ub] = await db.select().from(userBooks).where(eq(userBooks.bookId, b));
		expect(ub.rating).toBe(4);
	});
});

describe('the account route', () => {
	type Ev = Parameters<typeof GET>[0];
	const ev = (userId: number | null, role = 'member', body?: unknown): Ev =>
		({
			request: new Request('http://x/api/account/hardcover', { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }),
			locals: { user: userId ? { id: userId, role } : null }
		}) as unknown as Ev;

	it('401 signed out, 403 for guests', async () => {
		expect((await GET(ev(null))).status).toBe(401);
		expect((await GET(ev(member, 'guest'))).status).toBe(403);
		expect((await PUT(ev(member, 'guest', { token: TOKEN }))).status).toBe(403);
	});

	it('GET answers no-store with the view', async () => {
		const res = await GET(ev(member));
		expect(res.headers.get('cache-control')).toBe('no-store');
		expect((await res.json()).connection).toMatchObject({ connected: false });
	});

	it('PATCH takes syncEnabled only and 404s when not connected', async () => {
		expect((await PATCH(ev(member, 'member', { syncEnabled: true }))).status).toBe(404);
		expect((await PATCH(ev(member, 'member', { syncEnabled: 'yes' }))).status).toBe(400);
		expect((await PATCH(ev(member, 'member', { syncEnabled: true, other: 1 }))).status).toBe(400);
	});

	it('PUT refuses a bad token without calling Hardcover and rate limits after 10 attempts', async () => {
		const user = await createUser('hc-conn-limited');
		for (let i = 0; i < 10; i++) expect((await PUT(ev(user, 'member', { token: '' }))).status).toBe(400);
		const res = await PUT(ev(user, 'member', { token: '' }));
		expect(res.status).toBe(429);
		expect(res.headers.get('Retry-After')).toBeTruthy();
	});

	it('DELETE when not connected answers the empty view', async () => {
		const res = await DELETE(ev(member));
		expect(res.status).toBe(200);
		expect((await res.json()).connection.connected).toBe(false);
	});
});
