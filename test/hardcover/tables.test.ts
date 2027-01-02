import { describe, it, expect, beforeAll } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';

import { books, hardcoverConnections, hardcoverLinks } from '#lib/server/db/schema.ts';
import { mergeBooks } from '#lib/server/services/bookService.ts';
import { applyStatusChange } from '#lib/server/services/statusService.ts';
import { shouldNotify } from '#lib/server/services/notificationService.ts';
import { updateUserPreferences, getUserPreferences } from '#lib/server/services/userPreferencesService.ts';
import { setSetting } from '#lib/server/services/settingsService.ts';
import { seedDefaults, createUser, addBook, statusIdByKey } from '../helpers/fixtures';

const sqlite = db.$client;

const now = () => new Date().toISOString();
let u1: number;
let u2: number;

async function link(userId: number, bookId: number | null, hcBookId: number | null, state: 'linked' | 'unmatched_bs' = 'linked') {
	const [row] = await db
		.insert(hardcoverLinks)
		.values({ userId, bookId, hcBookId, state, createdAt: now(), updatedAt: now() })
		.returning();
	return row;
}

beforeAll(async () => {
	await seedDefaults();
	u1 = await createUser('hc-tables-1');
	u2 = await createUser('hc-tables-2');
});

describe('hardcover tables', () => {
	it('a fresh DB has both tables and the preference column', () => {
		const cols = (t: string) => (sqlite.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
		expect(cols('hardcover_connections')).toEqual(expect.arrayContaining(['userId', 'hcUserId', 'tokenCiphertext', 'tokenFingerprint', 'syncEnabled', 'lastRunSummary', 'initialSyncDoneAt', 'notifiedError']));
		expect(cols('hardcover_links')).toEqual(expect.arrayContaining(['userId', 'bookId', 'hcBookId', 'hcEditionId', 'hcUserBookId', 'state', 'matchedBy', 'lastBsStatus', 'lastBsRating', 'lastHcStatusId', 'lastHcOwned', 'lastHcRating', 'candidates', 'searchKey']));
		expect(cols('user_preferences')).toContain('notifyHardcoverConnection');
	});

	it('one connection per user and per Hardcover account', async () => {
		const values = { tokenCiphertext: 'x', tokenFingerprint: 'f', connectedAt: now(), createdAt: now(), updatedAt: now() };
		await db.insert(hardcoverConnections).values({ ...values, userId: u1, hcUserId: 1 });
		await expect(db.insert(hardcoverConnections).values({ ...values, userId: u1, hcUserId: 2 })).rejects.toThrow();
		await expect(db.insert(hardcoverConnections).values({ ...values, userId: u2, hcUserId: 1 })).rejects.toThrow();
	});

	it('a second link for the same user and book is refused, another user may link it', async () => {
		const b = await addBook({ title: 'Twice', ownerId: null });
		await link(u1, b, 100);
		await expect(link(u1, b, 101)).rejects.toThrow();
		await expect(link(u1, null, 100)).rejects.toThrow();
		await expect(link(u2, b, 100)).resolves.toBeTruthy();
	});

	it('refuses an unknown state', async () => {
		const b = await addBook({ title: 'State', ownerId: null });
		expect(() => sqlite.prepare("INSERT INTO hardcover_links (userId, bookId, state, createdAt, updatedAt) VALUES (?, ?, 'bogus', 'x', 'x')").run(u1, b)).toThrow();
	});

	it('deleting a linked book leaves the link with bookId null', async () => {
		const b = await addBook({ title: 'Gone', ownerId: null });
		const row = await link(u1, b, 200);
		await db.delete(books).where(eq(books.id, b));
		const [after] = await db.select().from(hardcoverLinks).where(eq(hardcoverLinks.id, row.id));
		expect(after.bookId).toBeNull();
		expect(after.hcBookId).toBe(200);
	});
});

describe('mergeBooks and links', () => {
	it('moves the source link to the target', async () => {
		const target = await addBook({ title: 'Merge target', ownerId: null });
		const source = await addBook({ title: 'Merge source', ownerId: null });
		const row = await link(u1, source, 300);
		await mergeBooks(target, source);
		const [after] = await db.select().from(hardcoverLinks).where(eq(hardcoverLinks.id, row.id));
		expect(after.bookId).toBe(target);
		expect(after.state).toBe('linked');
	});

	it('when both are linked for the same user, the source link becomes removed_bs with bookId null', async () => {
		const target = await addBook({ title: 'Both target', ownerId: null });
		const source = await addBook({ title: 'Both source', ownerId: null });
		const kept = await link(u1, target, 400);
		const dropped = await link(u1, source, 401);
		await mergeBooks(target, source);
		const [k] = await db.select().from(hardcoverLinks).where(eq(hardcoverLinks.id, kept.id));
		const [d] = await db.select().from(hardcoverLinks).where(eq(hardcoverLinks.id, dropped.id));
		expect(k).toMatchObject({ bookId: target, hcBookId: 400, state: 'linked' });
		expect(d).toMatchObject({ bookId: null, hcBookId: 401, state: 'removed_bs' });
		const onTarget = await db.select().from(hardcoverLinks).where(and(eq(hardcoverLinks.userId, u1), eq(hardcoverLinks.bookId, target)));
		expect(onTarget).toHaveLength(1);
	});

	it("when the target is another copy of the linked source, the source's link moves to it and the target's row goes", async () => {
		const target = await addBook({ title: 'Copy target', ownerId: null });
		const source = await addBook({ title: 'Copy source', ownerId: null });
		const [other] = await db.insert(hardcoverLinks).values({ userId: u1, bookId: target, hcBookId: null, state: 'other_copy', candidates: '[500]', createdAt: now(), updatedAt: now() }).returning();
		const linked = await link(u1, source, 500);
		await mergeBooks(target, source);
		const [moved] = await db.select().from(hardcoverLinks).where(eq(hardcoverLinks.id, linked.id));
		expect(moved).toMatchObject({ bookId: target, hcBookId: 500, state: 'linked' });
		expect(await db.select().from(hardcoverLinks).where(eq(hardcoverLinks.id, other.id))).toHaveLength(0);
	});

	it('a source row that is not linked goes when the target has a row of its own', async () => {
		const target = await addBook({ title: 'Linked target', ownerId: null });
		const source = await addBook({ title: 'Other copy source', ownerId: null });
		const kept = await link(u1, target, 510);
		const [other] = await db.insert(hardcoverLinks).values({ userId: u1, bookId: source, hcBookId: null, state: 'other_copy', candidates: '[510]', createdAt: now(), updatedAt: now() }).returning();
		await mergeBooks(target, source);
		expect(await db.select().from(hardcoverLinks).where(eq(hardcoverLinks.id, other.id))).toHaveLength(0);
		const [k] = await db.select().from(hardcoverLinks).where(eq(hardcoverLinks.id, kept.id));
		expect(k).toMatchObject({ bookId: target, hcBookId: 510, state: 'linked' });
	});
});

describe('status source and notification preference', () => {
	it('applyStatusChange accepts source hardcover_sync', async () => {
		const b = await addBook({ title: 'Status source', ownerId: u1 });
		const readId = await statusIdByKey('READ');
		await expect(applyStatusChange([b], readId, { source: 'hardcover_sync', userId: u1, notify: false })).resolves.not.toThrow();
	});

	it('notifyHardcoverConnectionProblem respects notifyHardcoverConnection false', async () => {
		await setSetting('notifications.ntfy_enabled', 'true');
		await updateUserPreferences(u2, { ntfyEnabled: true, ntfyTopic: 'hc-test-topic' });
		expect((await getUserPreferences(u2)).notifyHardcoverConnection).toBe(true);
		expect(await shouldNotify(u2, 'hardcover_connection_problem')).toBe(true);
		await updateUserPreferences(u2, { notifyHardcoverConnection: false });
		expect(await shouldNotify(u2, 'hardcover_connection_problem')).toBe(false);
	});
});
