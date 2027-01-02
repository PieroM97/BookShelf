import { describe, it, expect, beforeAll, vi, beforeEach } from 'vitest';

vi.mock('#lib/server/services/notificationService.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/server/services/notificationService.ts')>();
	return {
		...actual,
		notifyBookCompleted: vi.fn(async () => {}),
		notifyBookAdded: vi.fn(async () => {}),
		checkAndNotifySeriesCompletion: vi.fn(async () => {}),
		checkAndNotifyGoalsReached: vi.fn(async () => {}),
		notifyHardcoverConnectionProblem: vi.fn(async () => {})
	};
});

import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { books, hardcoverConnections, hardcoverLinks, statuses, userBooks, users } from '#lib/server/db/schema.ts';
import { runHardcoverSync } from '#lib/server/services/hardcoverSyncService.ts';
import { resolveHardcoverMatch } from '#lib/server/services/hardcoverMatchActions.ts';
import { sealSecret } from '#lib/server/services/secretBox.ts';
import { writePersonal } from '#lib/server/services/personalState.ts';
import { notifyBookCompleted, notifyHardcoverConnectionProblem } from '#lib/server/services/notificationService.ts';
import { todayInAppTz } from '#lib/server/utils/appTime.ts';
import { seedDefaults, createUser, createAuthor, addBook, setState } from '../helpers/fixtures';
import { FakeHardcover, connectedUser, state, linksOf, type CatalogBook } from './fakeHardcover';

process.env.SESSION_SECRET = 'a-test-session-secret-that-is-long-enough-1234';

let eco: number;

const run = (userId: number, fake: FakeHardcover, o: { preview?: boolean; unreadAsOwned?: boolean } = {}) =>
	runHardcoverSync(userId, { preview: o.preview ?? false }, { lib: () => fake, unreadAsOwned: o.unreadAsOwned ?? true });

const ROSE = (isbn13 = '9780156001311'): CatalogBook => ({ title: 'The Name of the Rose', altTitles: ['Il nome della rosa'], authors: ['Umberto Eco'], editions: [{ id: 91, isbn13 }] });

beforeAll(async () => {
	await seedDefaults();
	eco = await createAuthor('Umberto Eco');
});

beforeEach(() => {
	vi.mocked(notifyBookCompleted).mockClear();
	vi.mocked(notifyHardcoverConnectionProblem).mockClear();
});

// ---------- first sync ----------
describe('first sync', () => {
	it('pushes a Done book with rating 4.5 as Read 4.5 with a read carrying its dates, imported', async () => {
		const u = await connectedUser('hc-run-push');
		const b = await addBook({ title: 'Il nome della rosa', ownerId: u, authorIds: [eco], isbn13: '9780156001311' });
		await setState(u, b, { status: 'READ', rating: 4.5 });
		await writePersonal(u, b, { startReadingDate: '2026-03-01', completedDate: '2026-04-02' });
		const fake = new FakeHardcover().book(10, ROSE());
		const summary = await run(u, fake);
		expect(summary).toMatchObject({ outcome: 'ok', addedToHc: 1 });
		expect(fake.userBooks.get(10)).toMatchObject({ statusId: 3, rating: 4.5, editionId: 91, imported: true, reads: [{ startedAt: '2026-03-01', finishedAt: '2026-04-02' }] });
		const [link] = await linksOf(u);
		expect(link).toMatchObject({ bookId: b, hcBookId: 10, state: 'linked', matchedBy: 'isbn', lastBsStatus: 'READ', lastHcStatusId: 3, lastHcRating: 4.5 });
	});

	it('marks an Unread book owned and creates no user_book (unreadAsOwned true)', async () => {
		const u = await connectedUser('hc-run-owned');
		const b = await addBook({ title: 'Il nome della rosa', ownerId: u, authorIds: [eco], isbn13: '9780156001311' });
		await setState(u, b, { status: 'UNREAD' });
		const fake = new FakeHardcover().book(10, ROSE());
		await run(u, fake);
		expect(fake.owned.get(10)).toBe(91);
		expect(fake.userBooks.size).toBe(0);
		expect(fake.mutations).toEqual(['owned']);
	});

	it('sends nothing for an Unread book (unreadAsOwned false)', async () => {
		const u = await connectedUser('hc-run-skip');
		const b = await addBook({ title: 'Il nome della rosa', ownerId: u, authorIds: [eco], isbn13: '9780156001311' });
		await setState(u, b, { status: 'UNREAD' });
		const fake = new FakeHardcover().book(10, ROSE());
		await run(u, fake, { unreadAsOwned: false });
		expect(fake.mutations).toEqual([]);
	});

	it('creates a Hardcover-only Read book in BookShelf as Done with its rating and the read\'s finish date', async () => {
		const u = await connectedUser('hc-run-create');
		const fake = new FakeHardcover().book(20, { title: 'Solaris', authors: ['Stanisław Lem'], editions: [{ id: 201 }] }).hold(20, { statusId: 3, rating: 4, reads: [{ startedAt: '2026-04-01', finishedAt: '2026-05-01' }] });
		const summary = await run(u, fake);
		expect(summary.createdInBs).toBe(1);
		const [created] = await db.select().from(books).where(and(eq(books.title, 'Solaris'), eq(books.ownerId, u)));
		expect(await state(u, created.id)).toMatchObject({ status: 'READ', rating: 4, start: '2026-04-01', done: '2026-05-01' });
		expect(fake.mutations).toEqual([]);
		expect((await linksOf(u))[0]).toMatchObject({ bookId: created.id, hcBookId: 20, matchedBy: 'created', state: 'linked' });
	});

	it('gives a book it creates the page count Hardcover has', async () => {
		const u = await connectedUser('hc-run-create-pages');
		const fake = new FakeHardcover().book(21, { title: 'Fiasco', authors: ['Stanisław Lem'], editions: [{ id: 211 }], pages: 322 }).hold(21, { statusId: 3 });
		await run(u, fake);
		const [created] = await db.select().from(books).where(and(eq(books.title, 'Fiasco'), eq(books.ownerId, u)));
		expect(created.pageCount).toBe(322);
	});

	it('sends a Hardcover-only book to To match for a user without ADD_BOOKS', async () => {
		const u = await connectedUser('hc-run-viewer', { role: 'viewer' });
		const fake = new FakeHardcover().book(21, { title: 'Ubik', authors: ['Philip K. Dick'], editions: [{ id: 211 }] }).hold(21);
		await run(u, fake);
		expect(await db.select().from(books).where(eq(books.title, 'Ubik'))).toHaveLength(0);
		expect((await linksOf(u))[0]).toMatchObject({ bookId: null, hcBookId: 21, state: 'unmatched_hc' });
	});

	it('adds a reachable public book to the library instead of creating one', async () => {
		const u = await connectedUser('hc-run-reach');
		const pub = await addBook({ title: 'Il pendolo di Foucault', ownerId: null, authorIds: [eco] });
		const before = (await db.select().from(books)).length;
		const fake = new FakeHardcover().book(22, { title: "Foucault's Pendulum", altTitles: ['Il pendolo di Foucault'], authors: ['Umberto Eco'], editions: [{ id: 221 }] }).hold(22, { statusId: 2 });
		const summary = await run(u, fake);
		expect(summary.addedToBs).toBe(1);
		expect((await db.select().from(books)).length).toBe(before);
		expect(await state(u, pub)).toMatchObject({ status: 'CURRENT' });
		expect((await linksOf(u))[0]).toMatchObject({ bookId: pub, hcBookId: 22, matchedBy: 'reach' });
	});
});

// ---------- later runs ----------
async function linkedPair(name: string, o: { status?: 'READ' | 'CURRENT' | 'UNREAD'; rating?: number | null; owned?: boolean } = {}) {
	const u = await connectedUser(name);
	const b = await addBook({ title: 'Il nome della rosa', ownerId: u, authorIds: [eco], isbn13: '9780156001311' });
	await setState(u, b, { status: o.status ?? 'READ', rating: o.rating ?? 4 });
	const fake = new FakeHardcover().book(10, ROSE());
	if (o.owned) fake.owned.set(10, 91);
	await run(u, fake);
	fake.mutations.length = 0;
	return { u, b, fake };
}

describe('later runs', () => {
	it('fills the page count of a book it created without one, and leaves a page count already there', async () => {
		const u = await connectedUser('hc-run-backfill-pages');
		const fake = new FakeHardcover()
			.book(22, { title: 'Eden', authors: ['Stanisław Lem'], editions: [{ id: 221 }] }).hold(22, { statusId: 3 })
			.book(23, { title: 'Golem XIV', authors: ['Stanisław Lem'], editions: [{ id: 231 }] }).hold(23, { statusId: 3 });
		await run(u, fake);
		const created = async (title: string) => (await db.select().from(books).where(and(eq(books.title, title), eq(books.ownerId, u))))[0];
		expect((await created('Eden')).pageCount).toBeNull();
		await db.update(books).set({ pageCount: 150 }).where(eq(books.id, (await created('Golem XIV')).id));

		fake.catalog.get(22)!.pages = 265;
		fake.catalog.get(23)!.pages = 200;
		const summary = await run(u, fake);
		expect((await created('Eden')).pageCount).toBe(265);
		expect((await created('Golem XIV')).pageCount).toBe(150);
		expect(fake.mutations).toEqual([]);
		expect(summary.outcome).toBe('ok');
	});

	it('fills no page count in a preview', async () => {
		const u = await connectedUser('hc-run-backfill-preview');
		const fake = new FakeHardcover().book(24, { title: 'Pirx', authors: ['Stanisław Lem'], editions: [{ id: 241 }] }).hold(24, { statusId: 3 });
		await run(u, fake);
		fake.catalog.get(24)!.pages = 300;
		await run(u, fake, { preview: true });
		const [b] = await db.select().from(books).where(and(eq(books.title, 'Pirx'), eq(books.ownerId, u)));
		expect(b.pageCount).toBeNull();
	});

	it('makes no write at a second run with no changes', async () => {
		const { u, fake } = await linkedPair('hc-run-idle');
		const summary = await run(u, fake);
		expect(fake.mutations).toEqual([]);
		expect(summary).toMatchObject({ outcome: 'ok', addedToHc: 0, updatedOnHc: 0, updatedInBs: 0 });
	});

	it('takes a rating changed on Hardcover, writes nothing to Hardcover', async () => {
		const { u, b, fake } = await linkedPair('hc-run-pull-rating');
		const ub = fake.userBooks.get(10)!;
		ub.rating = 2.5;
		ub.updatedAt = new Date(Date.now() + 5000).toISOString();
		await run(u, fake);
		expect((await state(u, b))!.rating).toBe(2.5);
		expect(fake.mutations).toEqual([]);
	});

	it('sends a status changed in BookShelf with one update, writes nothing to BookShelf', async () => {
		const { u, b, fake } = await linkedPair('hc-run-push-status');
		await setState(u, b, { status: 'CURRENT' });
		await run(u, fake);
		expect(fake.mutations).toEqual(['update']);
		expect(fake.userBooks.get(10)!.statusId).toBe(2);
		expect((await state(u, b))!.status).toBe('CURRENT');
	});

	it('keeps a book removed from the BookShelf library as removed_bs and never adds it back', async () => {
		const { u, b, fake } = await linkedPair('hc-run-removed-bs');
		await db.delete(userBooks).where(and(eq(userBooks.userId, u), eq(userBooks.bookId, b)));
		await run(u, fake);
		await run(u, fake);
		expect(await state(u, b)).toBeNull();
		expect((await linksOf(u)).map((l) => l.state)).toEqual(['removed_bs']);
		expect(fake.mutations).toEqual([]);
	});

	it('keeps a deleted linked book as removed_bs and never recreates it', async () => {
		const { u, b, fake } = await linkedPair('hc-run-deleted-bs');
		await db.delete(books).where(eq(books.id, b));
		await run(u, fake);
		await run(u, fake);
		expect(await db.select().from(books).where(and(eq(books.ownerId, u), eq(books.title, 'The Name of the Rose')))).toHaveLength(0);
		expect((await linksOf(u))[0]).toMatchObject({ bookId: null, state: 'removed_bs' });
		expect(fake.mutations).toEqual([]);
	});

	it('keeps a book gone from Hardcover as removed_hc and never pushes it back', async () => {
		const { u, b, fake } = await linkedPair('hc-run-removed-hc');
		fake.userBooks.delete(10);
		await run(u, fake);
		await setState(u, b, { status: 'CURRENT' });
		await run(u, fake);
		expect((await linksOf(u))[0]).toMatchObject({ state: 'removed_hc' });
		expect(fake.mutations).toEqual([]);
		expect((await state(u, b))!.status).toBe('CURRENT');
	});

	it('keeps BookShelf Done when the user_book is deleted on Hardcover but the book stays owned', async () => {
		const { u, b, fake } = await linkedPair('hc-run-hc-status-removed', { owned: true });
		fake.userBooks.delete(10);
		await run(u, fake);
		expect((await state(u, b))).toMatchObject({ status: 'READ', rating: 4 });
		expect((await linksOf(u))[0]).toMatchObject({ state: 'linked', note: 'hc_status_removed' });
		expect(fake.mutations).toEqual([]);
	});
});

describe('two copies of one book', () => {
	it('links the rated copy, marks the other other_copy, and stays stable', async () => {
		const u = await connectedUser('hc-run-copies');
		const it_ = await addBook({ title: 'Il nome della rosa', ownerId: u, authorIds: [eco], isbn13: '9788845278655' });
		const en = await addBook({ title: 'The Name of the Rose', ownerId: u, authorIds: [eco], isbn13: '9780156001311' });
		await setState(u, it_, { status: 'NEXT' });
		await setState(u, en, { status: 'READ', rating: 3 });
		const fake = new FakeHardcover().book(10, { ...ROSE(), editions: [{ id: 91, isbn13: '9780156001311' }, { id: 92, isbn13: '9788845278655' }] });
		await run(u, fake);
		const links = await linksOf(u);
		expect(links.find((l) => l.bookId === en)).toMatchObject({ state: 'linked', hcBookId: 10 });
		expect(links.find((l) => l.bookId === it_)).toMatchObject({ state: 'other_copy', hcBookId: null });
		expect(fake.userBooks.get(10)).toMatchObject({ statusId: 3, rating: 3 });
		fake.mutations.length = 0;
		await run(u, fake);
		await run(u, fake);
		expect(fake.mutations).toEqual([]);
		expect((await state(u, it_))!.status).toBe('NEXT');
		expect((await state(u, en))!.status).toBe('READ');
	});
});

describe('stopping and failing', () => {
	it('stops as partial when the quota runs low and continues at the next run without duplicates', async () => {
		const u = await connectedUser('hc-run-quota');
		const fake = new FakeHardcover();
		for (let i = 0; i < 5; i++) {
			const isbn = `978000000000${i}`;
			fake.book(300 + i, { title: `Quota ${i}`, authors: ['A'], editions: [{ id: 3000 + i, isbn13: isbn }] });
			const b = await addBook({ title: `Quota ${i}`, ownerId: u, isbn13: isbn });
			await setState(u, b, { status: 'READ' });
		}
		fake.quotaAfter = 3;
		const first = await run(u, fake);
		expect(first).toMatchObject({ outcome: 'partial', stoppedFor: 'quota', addedToHc: 3 });
		expect(fake.userBooks.size).toBe(3);
		fake.quotaAfter = null;
		const second = await run(u, fake);
		expect(second.outcome).toBe('ok');
		expect(fake.userBooks.size).toBe(5);
		expect((await linksOf(u)).filter((l) => l.state === 'linked')).toHaveLength(5);
	});

	it('fails on a rejected token, keeps the switch on and notifies once across two runs', async () => {
		const { u, fake } = await linkedPair('hc-run-401');
		fake.rejectToken = true;
		const first = await run(u, fake);
		await run(u, fake);
		expect(first).toMatchObject({ outcome: 'failed', stoppedFor: 'token' });
		const [conn] = await db.select().from(hardcoverConnections).where(eq(hardcoverConnections.userId, u));
		expect(conn).toMatchObject({ lastError: 'token_rejected', syncEnabled: 1, lastRunOutcome: 'failed' });
		expect(vi.mocked(notifyHardcoverConnectionProblem)).toHaveBeenCalledTimes(1);
		expect(vi.mocked(notifyHardcoverConnectionProblem)).toHaveBeenCalledWith(u, 'token_rejected', undefined);
	});

	it('preview writes nothing anywhere and reports what a sync would do', async () => {
		const u = await connectedUser('hc-run-preview');
		const b = await addBook({ title: 'Il nome della rosa', ownerId: u, authorIds: [eco], isbn13: '9780156001311' });
		await setState(u, b, { status: 'READ', rating: 4 });
		const fake = new FakeHardcover().book(10, ROSE()).book(20, { title: 'Solaris', authors: ['Stanisław Lem'], editions: [{ id: 201 }] }).hold(20);
		const booksBefore = (await db.select().from(books)).length;
		const summary = await run(u, fake, { preview: true });
		expect(summary).toMatchObject({ kind: 'preview', outcome: 'ok', addedToHc: 1, createdInBs: 1 });
		expect(summary.samples).toEqual(expect.arrayContaining([
			{ action: 'add_to_hardcover', bookId: b, hcBookId: 10, title: 'Il nome della rosa' },
			{ action: 'create_in_bookshelf', bookId: null, hcBookId: 20, title: 'Solaris' }
		]));
		expect(fake.mutations).toEqual([]);
		expect(await linksOf(u)).toHaveLength(0);
		expect((await db.select().from(books)).length).toBe(booksBefore);
		expect(await state(u, b)).toMatchObject({ status: 'READ', rating: 4 });
		const [conn] = await db.select().from(hardcoverConnections).where(eq(hardcoverConnections.userId, u));
		expect(conn).toMatchObject({ lastRunKind: 'preview', initialSyncDoneAt: null });
	});

	it('does not repeat a failed search unless the book\'s title changes', async () => {
		const u = await connectedUser('hc-run-search');
		const b = await addBook({ title: 'Un libro sconosciuto', ownerId: u, authorIds: [eco] });
		await setState(u, b, { status: 'READ' });
		const fake = new FakeHardcover();
		await run(u, fake);
		await run(u, fake);
		expect(fake.searches).toEqual(['Un libro sconosciuto']);
		expect((await linksOf(u))[0]).toMatchObject({ bookId: b, state: 'unmatched_bs' });
		await db.update(books).set({ title: 'Un libro ritrovato' }).where(eq(books.id, b));
		await run(u, fake);
		expect(fake.searches).toEqual(['Un libro sconosciuto', 'Un libro ritrovato']);
	});

	it('links a book found by search through title and author', async () => {
		const u = await connectedUser('hc-run-search-hit');
		const b = await addBook({ title: 'Il nome della rosa', ownerId: u, authorIds: [eco] });
		await setState(u, b, { status: 'CURRENT' });
		const fake = new FakeHardcover().book(10, ROSE());
		await run(u, fake);
		expect((await linksOf(u))[0]).toMatchObject({ bookId: b, hcBookId: 10, state: 'linked', matchedBy: 'title' });
		expect(fake.userBooks.get(10)).toMatchObject({ statusId: 2, editionId: 91 });
	});

	it('links an Italian title Hardcover files under the original work, the author spelled another way', async () => {
		const u = await connectedUser('hc-run-edition-title');
		const tolstoj = await createAuthor('Lev Tolstoj');
		const b = await addBook({ title: 'Guerra e pace', ownerId: u, authorIds: [tolstoj] });
		await setState(u, b, { status: 'READ' });
		const fake = new FakeHardcover().book(30, { title: 'War and Peace', authors: ['Leo Tolstoy'], editions: [{ id: 301 }, { id: 302, title: 'Guerra e pace' }] });
		await run(u, fake);
		expect((await linksOf(u))[0]).toMatchObject({ bookId: b, hcBookId: 30, state: 'linked', matchedBy: 'title' });
	});

	it('looks a book up with all its authors, not only the first', async () => {
		const u = await connectedUser('hc-run-all-authors');
		const fruttero = await createAuthor('Carlo Fruttero');
		const lucentini = await createAuthor('Franco Lucentini');
		const b = await addBook({ title: 'La donna della domenica', ownerId: u, authorIds: [fruttero, lucentini] });
		await setState(u, b, { status: 'READ' });
		// Hardcover credits only the second author
		const fake = new FakeHardcover().book(31, { title: 'The Sunday Woman', authors: ['Franco Lucentini'], editions: [{ id: 311, title: 'La donna della domenica' }] });
		await run(u, fake);
		expect(fake.searchAuthors).toEqual([['Carlo Fruttero', 'Franco Lucentini']]);
		expect((await linksOf(u))[0]).toMatchObject({ bookId: b, hcBookId: 31, state: 'linked' });
	});

	it('searches a book left in To match again once the matching has improved, then not again', async () => {
		const u = await connectedUser('hc-run-matcher-version');
		const tolstoj = await createAuthor('Lev Tolstoj');
		const b = await addBook({ title: 'Guerra e pace', ownerId: u, authorIds: [tolstoj] });
		await setState(u, b, { status: 'READ' });
		const now = new Date().toISOString();
		// Left in To match by the earlier matching, with the search key it saved (identifiers, title, authors)
		await db.insert(hardcoverLinks).values({ userId: u, bookId: b, state: 'unmatched_bs', candidates: '[]', searchKey: '[[],"guerraepace",["lev tolstoj"]]', createdAt: now, updatedAt: now });
		const lost = new FakeHardcover();
		await run(u, lost);
		expect(lost.searches).toEqual(['Guerra e pace']);
		await run(u, lost);
		expect(lost.searches).toEqual(['Guerra e pace']);
	});

	it('sends a completion notification only when the pulled finish date is today', async () => {
		const { u, b, fake } = await linkedPair('hc-run-notify', { status: 'CURRENT', rating: null });
		const ub = fake.userBooks.get(10)!;
		ub.statusId = 3;
		ub.reads = [{ startedAt: '2026-01-01', finishedAt: '2026-02-01' }];
		ub.updatedAt = new Date(Date.now() + 5000).toISOString();
		await run(u, fake);
		expect((await state(u, b))).toMatchObject({ status: 'READ', done: '2026-02-01' });
		expect(vi.mocked(notifyBookCompleted)).not.toHaveBeenCalled();

		const other = await linkedPair('hc-run-notify-today', { status: 'CURRENT', rating: null });
		const ub2 = other.fake.userBooks.get(10)!;
		ub2.statusId = 3;
		ub2.reads = [{ startedAt: '2026-01-01', finishedAt: todayInAppTz() }];
		ub2.updatedAt = new Date(Date.now() + 5000).toISOString();
		await run(other.u, other.fake);
		expect(vi.mocked(notifyBookCompleted)).toHaveBeenCalledTimes(1);
	});
});

describe('the first sync is quiet on Hardcover', () => {
	it('inserts imported until a sync ends ok, a partial first sync included, then not', async () => {
		const u = await connectedUser('hc-run-imported');
		const fake = new FakeHardcover();
		for (let i = 0; i < 2; i++) {
			const isbn = `978111111111${i}`;
			fake.book(400 + i, { title: `Imp ${i}`, authors: ['A'], editions: [{ id: 4000 + i, isbn13: isbn }] });
			const b = await addBook({ title: `Imp ${i}`, ownerId: u, isbn13: isbn });
			await setState(u, b, { status: 'READ' });
		}
		fake.quotaAfter = 1;
		expect((await run(u, fake)).outcome).toBe('partial');
		fake.quotaAfter = null;
		expect((await run(u, fake)).outcome).toBe('ok');
		expect([...fake.userBooks.values()].map((ub) => ub.imported)).toEqual([true, true]);
		const [conn] = await db.select().from(hardcoverConnections).where(eq(hardcoverConnections.userId, u));
		expect(conn.initialSyncDoneAt).toBeTruthy();

		fake.book(402, { title: 'Imp later', authors: ['A'], editions: [{ id: 4002, isbn13: '9781111111119' }] });
		const later = await addBook({ title: 'Imp later', ownerId: u, isbn13: '9781111111119' });
		await setState(u, later, { status: 'READ' });
		await run(u, fake);
		expect(fake.userBooks.get(402)!.imported).toBe(false);
	});

	it('removes the ListActivities of the books it marked owned during the first sync', async () => {
		const u = await connectedUser('hc-run-activities');
		const fake = new FakeHardcover();
		for (let i = 0; i < 3; i++) {
			const isbn = `978222222222${i}`;
			fake.book(500 + i, { title: `Own ${i}`, authors: ['A'], editions: [{ id: 5000 + i, isbn13: isbn }] });
			const b = await addBook({ title: `Own ${i}`, ownerId: u, isbn13: isbn });
			await setState(u, b, { status: 'UNREAD' });
		}
		fake.activities.push({ id: 1, bookId: 999, createdAt: '2020-01-01T00:00:00Z' });
		const summary = await run(u, fake);
		expect(fake.owned.size).toBe(3);
		expect(fake.activities.map((a) => a.id)).toEqual([1]);
		expect(fake.activityQueries).toBe(1);
		expect(fake.activityDeletes).toBe(1);
		expect(summary.activitiesLeft).toBe(0);
	});

	it('ends ok with activitiesLeft when the token lacks the social scopes', async () => {
		const u = await connectedUser('hc-run-no-social');
		const fake = new FakeHardcover();
		fake.socialScopes = false;
		fake.book(600, { title: 'Own alone', authors: ['A'], editions: [{ id: 6000, isbn13: '9783333333333' }] });
		const b = await addBook({ title: 'Own alone', ownerId: u, isbn13: '9783333333333' });
		await setState(u, b, { status: 'UNREAD' });
		const summary = await run(u, fake);
		expect(summary).toMatchObject({ outcome: 'ok' });
		expect(summary.activitiesLeft).toBeGreaterThan(0);
		expect(fake.activities).toHaveLength(1);
	});
});

describe('after the review', () => {
	it('treats a pair linked by hand in To match as a first link: Hardcover Read comes into an Unread book', async () => {
		const u = await connectedUser('hc-run-manual-link', { initialSyncDoneAt: '2026-01-01T00:00:00Z' });
		const b = await addBook({ title: 'Diario minimo', ownerId: u, authorIds: [eco] });
		await setState(u, b, { status: 'UNREAD' });
		const fake = new FakeHardcover().book(40, { title: 'Misreadings', authors: ['Umberto Eco'], editions: [{ id: 401 }] }).hold(40, { statusId: 3, rating: 4 });
		const now = new Date().toISOString();
		const [row] = await db.insert(hardcoverLinks).values({ userId: u, hcBookId: 40, state: 'unmatched_hc', candidates: JSON.stringify([b]), createdAt: now, updatedAt: now }).returning();
		expect(await resolveHardcoverMatch(u, { linkId: row.id, action: 'link_bs', bookId: b })).toEqual({ ok: true });
		await run(u, fake);
		expect(await state(u, b)).toMatchObject({ status: 'READ', rating: 4 });
		expect(fake.mutations).toEqual([]);
	});

	it("removes the first sync's ListActivities even when the run stops at the daily limit", async () => {
		const u = await connectedUser('hc-run-activities-quota');
		const fake = new FakeHardcover();
		for (let i = 0; i < 3; i++) {
			const isbn = `978444444444${i}`;
			fake.book(700 + i, { title: `Own quota ${i}`, authors: ['A'], editions: [{ id: 7000 + i, isbn13: isbn }] });
			const b = await addBook({ title: `Own quota ${i}`, ownerId: u, isbn13: isbn });
			await setState(u, b, { status: 'UNREAD' });
		}
		fake.quotaAfter = 2;
		const summary = await runHardcoverSync(u, { preview: false }, { lib: (_t, o) => (o?.reserve === 0 ? fake.unreserved() : fake), unreadAsOwned: true });
		expect(summary).toMatchObject({ outcome: 'partial', stoppedFor: 'quota', activitiesLeft: 0 });
		expect(fake.owned.size).toBe(2);
		expect(fake.activities).toEqual([]);
	});

	it('changes nothing when Hardcover sends back an empty library while five linked books were there', async () => {
		const u = await connectedUser('hc-run-empty-library');
		const fake = new FakeHardcover();
		for (let i = 0; i < 5; i++) {
			const isbn = `978666666666${i}`;
			fake.book(900 + i, { title: `Held ${i}`, authors: ['A'], editions: [{ id: 9000 + i, isbn13: isbn }] });
			const b = await addBook({ title: `Held ${i}`, ownerId: u, isbn13: isbn });
			await setState(u, b, { status: 'READ' });
		}
		await run(u, fake);
		expect(fake.userBooks.size).toBe(5);
		fake.userBooks.clear();
		fake.mutations.length = 0;
		const summary = await run(u, fake);
		expect(summary).toMatchObject({ outcome: 'partial', stoppedFor: 'empty_library' });
		expect((await linksOf(u)).map((l) => l.state)).toEqual(['linked', 'linked', 'linked', 'linked', 'linked']);
		expect(fake.mutations).toEqual([]);
	});

	it('keeps a pair whose write is refused linked, and retries the write without a new search', async () => {
		const u = await connectedUser('hc-run-refused');
		const b = await addBook({ title: 'Baudolino', ownerId: u, authorIds: [eco] });
		await setState(u, b, { status: 'READ', rating: 5 });
		const fake = new FakeHardcover().book(50, { title: 'Baudolino', authors: ['Umberto Eco'], editions: [{ id: 501 }] });
		fake.refuse.add(50);
		const first = await run(u, fake);
		expect(first.errors).toBe(1);
		await run(u, fake);
		expect(fake.searches).toEqual(['Baudolino']);
		fake.refuse.clear();
		await run(u, fake);
		expect(fake.userBooks.get(50)).toMatchObject({ statusId: 3, rating: 5 });
		expect((await linksOf(u))[0]).toMatchObject({ bookId: b, hcBookId: 50, state: 'linked', matchedBy: 'title' });
	});

	it('stops after five books in a row fail on Hardcover', async () => {
		const u = await connectedUser('hc-run-breaker');
		const fake = new FakeHardcover();
		for (let i = 0; i < 7; i++) {
			const isbn = `978555555555${i}`;
			fake.book(800 + i, { title: `Fail ${i}`, authors: ['A'], editions: [{ id: 8000 + i, isbn13: isbn }] });
			fake.refuse.add(800 + i);
			const b = await addBook({ title: `Fail ${i}`, ownerId: u, isbn13: isbn });
			await setState(u, b, { status: 'READ' });
		}
		const summary = await run(u, fake);
		expect(summary).toMatchObject({ outcome: 'partial', stoppedFor: 'errors', errors: 5 });
	});
});
