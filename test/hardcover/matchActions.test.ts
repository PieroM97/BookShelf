import { describe, it, expect, beforeAll, vi } from 'vitest';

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
import { books, hardcoverLinks, userBooks, type HardcoverLinkState } from '#lib/server/db/schema.ts';
import { listHardcoverMatches, resolveHardcoverMatch } from '#lib/server/services/hardcoverMatchActions.ts';
import { runHardcoverSync } from '#lib/server/services/hardcoverSyncService.ts';
import { seedDefaults, createUser, createAuthor, addBook, setState } from '../helpers/fixtures';
import { FakeHardcover, connectedUser, linksOf, state, type CatalogBook } from './fakeHardcover';

process.env.SESSION_SECRET = 'a-test-session-secret-that-is-long-enough-1234';

let eco: number;
const ROSE: CatalogBook = { title: 'The Name of the Rose', altTitles: ['Il nome della rosa'], authors: ['Umberto Eco'], editions: [{ id: 91, isbn13: '9780156001311' }] };
const PENDULUM: CatalogBook = { title: "Foucault's Pendulum", authors: ['Umberto Eco'], editions: [{ id: 92, isbn13: '9780156032971' }] };

async function linkRow(userId: number, values: Omit<Partial<typeof hardcoverLinks.$inferInsert>, 'candidates' | 'userId' | 'state'> & { state: HardcoverLinkState; candidates?: number[] }) {
	const now = new Date().toISOString();
	const { candidates, ...rest } = values;
	const row = db
		.insert(hardcoverLinks)
		.values({ userId, createdAt: now, updatedAt: now, ...rest, candidates: candidates ? JSON.stringify(candidates) : null })
		.returning({ id: hardcoverLinks.id })
		.get();
	return row.id;
}

async function row(linkId: number) {
	const [r] = await db.select().from(hardcoverLinks).where(eq(hardcoverLinks.id, linkId));
	return r;
}

const sync = (userId: number, fake: FakeHardcover) => runHardcoverSync(userId, { preview: false }, { lib: () => fake, unreadAsOwned: true });

beforeAll(async () => {
	await seedDefaults();
	eco = await createAuthor('Umberto Eco');
});

describe('resolveHardcoverMatch: a BookShelf book', () => {
	it('link_hc links the pair and the next run syncs it', async () => {
		const u = await connectedUser('m-link-hc', { initialSyncDoneAt: '2026-12-01T00:00:00Z' });
		const b = await addBook({ title: 'Il nome della rosa (ed. speciale)', ownerId: u, authorIds: [eco] });
		await setState(u, b, { status: 'READ', rating: 4 });
		const id = await linkRow(u, { bookId: b, state: 'unmatched_bs', candidates: [500] });
		const fake = new FakeHardcover().book(500, ROSE);

		expect(await resolveHardcoverMatch(u, { linkId: id, action: 'link_hc', hcBookId: 500 })).toEqual({ ok: true });
		expect(await row(id)).toMatchObject({ state: 'linked', bookId: b, hcBookId: 500, matchedBy: 'user', candidates: null, lastBsStatus: null, lastHcStatusId: null });

		await sync(u, fake);
		expect(fake.userBooks.get(500)).toMatchObject({ statusId: 3, rating: 4 });
	});

	it('not_on_hc → ignored_bs and never searched again', async () => {
		const u = await connectedUser('m-not-on-hc');
		const b = await addBook({ title: 'Diario minimo', ownerId: u, authorIds: [eco] });
		const id = await linkRow(u, { bookId: b, state: 'unmatched_bs', candidates: [] });
		const fake = new FakeHardcover();

		expect(await resolveHardcoverMatch(u, { linkId: id, action: 'not_on_hc' })).toEqual({ ok: true });
		expect((await row(id)).state).toBe('ignored_bs');

		await db.update(books).set({ title: 'Diario minimo (nuova edizione)' }).where(eq(books.id, b));
		await sync(u, fake);
		expect(fake.searches).toEqual([]);
		expect((await row(id)).state).toBe('ignored_bs');
	});

	it('hcUrl with a slug resolves to the book id', async () => {
		const u = await connectedUser('m-url');
		const b = await addBook({ title: 'Il pendolo', ownerId: u, authorIds: [eco] });
		const id = await linkRow(u, { bookId: b, state: 'unmatched_bs', candidates: [] });
		const fake = new FakeHardcover().book(501, PENDULUM);

		const res = await resolveHardcoverMatch(u, { linkId: id, action: 'link_hc', hcUrl: 'https://hardcover.app/books/b-501?ref=share' }, { lib: () => fake });

		expect(res).toEqual({ ok: true });
		expect((await row(id)).hcBookId).toBe(501);
	});

	it('refuses a link that is not a Hardcover book link, and a slug Hardcover does not know', async () => {
		const u = await connectedUser('m-url-bad');
		const b = await addBook({ title: 'Baudolino', ownerId: u, authorIds: [eco] });
		const id = await linkRow(u, { bookId: b, state: 'unmatched_bs' });
		const fake = new FakeHardcover();

		expect(await resolveHardcoverMatch(u, { linkId: id, action: 'link_hc', hcUrl: 'https://example.com/books/b-1' }, { lib: () => fake })).toMatchObject({ ok: false, status: 400 });
		expect(await resolveHardcoverMatch(u, { linkId: id, action: 'link_hc', hcUrl: 'https://hardcover.app/books/nope' }, { lib: () => fake })).toMatchObject({ ok: false, status: 404 });
		expect((await row(id)).state).toBe('unmatched_bs');
	});

	it('link_hc to a Hardcover book already linked to another copy → 409', async () => {
		const u = await connectedUser('m-hc-taken');
		const a = await addBook({ title: 'Rose A', ownerId: u, authorIds: [eco] });
		const b = await addBook({ title: 'Rose B', ownerId: u, authorIds: [eco] });
		await linkRow(u, { bookId: a, hcBookId: 500, state: 'linked' });
		const id = await linkRow(u, { bookId: b, state: 'unmatched_bs' });

		expect(await resolveHardcoverMatch(u, { linkId: id, action: 'link_hc', hcBookId: 500 })).toMatchObject({ ok: false, status: 409 });
	});

	it('make_linked_copy swaps the link between two copies and resets last-seen state', async () => {
		const u = await connectedUser('m-swap');
		const a = await addBook({ title: 'Rose hardcover', ownerId: u, authorIds: [eco] });
		const b = await addBook({ title: 'Rose paperback', ownerId: u, authorIds: [eco] });
		const linked = await linkRow(u, { bookId: a, hcBookId: 500, hcEditionId: 91, hcUserBookId: 77, state: 'linked', matchedBy: 'isbn', lastBsStatus: 'READ', lastBsRating: 4, lastHcStatusId: 3, lastHcOwned: 1, lastHcRating: 4, lastSyncedAt: '2026-12-01T00:00:00Z' });
		const other = await linkRow(u, { bookId: b, state: 'other_copy', candidates: [500] });

		expect(await resolveHardcoverMatch(u, { linkId: other, action: 'make_linked_copy' })).toEqual({ ok: true });

		expect(await row(other)).toMatchObject({ state: 'linked', bookId: b, hcBookId: 500, hcEditionId: 91, hcUserBookId: 77, matchedBy: 'user', lastBsStatus: null, lastBsRating: null, lastHcStatusId: null, lastHcOwned: 0, lastHcRating: null, lastSyncedAt: null, candidates: null });
		expect(await row(linked)).toMatchObject({ state: 'other_copy', bookId: a, hcBookId: null, hcUserBookId: null, candidates: '[500]', lastBsStatus: null, lastHcStatusId: null });
	});
});

describe('resolveHardcoverMatch: a Hardcover book', () => {
	it('link_bs links it to a book the user can reach and adds that book to the library', async () => {
		const u = await connectedUser('m-link-bs');
		const pub = await addBook({ title: 'Il nome della rosa', ownerId: null, authorIds: [eco] });
		const id = await linkRow(u, { hcBookId: 500, hcEditionId: 91, hcUserBookId: 70, state: 'unmatched_hc', candidates: [pub] });

		expect(await resolveHardcoverMatch(u, { linkId: id, action: 'link_bs', bookId: pub })).toEqual({ ok: true });

		expect(await row(id)).toMatchObject({ state: 'linked', bookId: pub, hcBookId: 500, hcEditionId: 91, hcUserBookId: 70, matchedBy: 'user' });
		expect(await db.select().from(userBooks).where(and(eq(userBooks.userId, u), eq(userBooks.bookId, pub)))).toHaveLength(1);
	});

	it('link_bs to a book the user cannot reach → 404', async () => {
		const u = await connectedUser('m-link-bs-far');
		const stranger = await createUser('m-stranger');
		const theirs = await addBook({ title: 'Private copy', ownerId: stranger, authorIds: [eco] });
		const id = await linkRow(u, { hcBookId: 500, state: 'unmatched_hc' });

		expect(await resolveHardcoverMatch(u, { linkId: id, action: 'link_bs', bookId: theirs })).toMatchObject({ ok: false, status: 404 });
		expect((await row(id)).state).toBe('unmatched_hc');
	});

	it('add_new: the next run creates the book with Hardcover state', async () => {
		const u = await connectedUser('m-add-new', { initialSyncDoneAt: '2026-12-01T00:00:00Z' });
		const fake = new FakeHardcover().book(502, PENDULUM).hold(502, { statusId: 3, rating: 5 });
		const id = await linkRow(u, { hcBookId: 502, state: 'unmatched_hc', candidates: [] });

		expect(await resolveHardcoverMatch(u, { linkId: id, action: 'add_new' })).toEqual({ ok: true });
		expect((await listHardcoverMatches(u, { lib: () => fake })).items.find((i) => i.linkId === id)?.queued).toBe('add_new');

		await sync(u, fake);
		const [link] = (await linksOf(u)).filter((l) => l.hcBookId === 502);
		expect(link).toMatchObject({ state: 'linked', matchedBy: 'created' });
		expect(await state(u, link.bookId!)).toMatchObject({ status: 'READ', rating: 5 });
	});

	it('add_new without ADD_BOOKS → 403', async () => {
		const u = await connectedUser('m-add-viewer', { role: 'viewer' });
		const id = await linkRow(u, { hcBookId: 503, state: 'unmatched_hc' });

		expect(await resolveHardcoverMatch(u, { linkId: id, action: 'add_new' })).toMatchObject({ ok: false, status: 403 });
	});

	it('skip → ignored_hc and the next run does not ask again', async () => {
		const u = await connectedUser('m-skip');
		const fake = new FakeHardcover().book(504, PENDULUM).hold(504, { statusId: 1 });
		const id = await linkRow(u, { hcBookId: 504, state: 'unmatched_hc' });

		expect(await resolveHardcoverMatch(u, { linkId: id, action: 'skip' })).toEqual({ ok: true });
		const summary = await sync(u, fake);

		expect((await row(id)).state).toBe('ignored_hc');
		expect(summary.createdInBs).toBe(0);
		expect(summary.toMatch).toBe(0);
	});
});

describe('resolveHardcoverMatch: removed pairs and ownership', () => {
	it('relink puts a pair removed on Hardcover back as a first link', async () => {
		const u = await connectedUser('m-relink');
		const b = await addBook({ title: 'Rose relinked', ownerId: u, authorIds: [eco] });
		const id = await linkRow(u, { bookId: b, hcBookId: 500, state: 'removed_hc', lastBsStatus: 'READ', lastHcStatusId: 3 });

		expect(await resolveHardcoverMatch(u, { linkId: id, action: 'relink' })).toEqual({ ok: true });
		expect(await row(id)).toMatchObject({ state: 'linked', lastBsStatus: null, lastHcStatusId: null, matchedBy: 'user' });
	});

	it("another user's linkId → 404", async () => {
		const owner = await connectedUser('m-owner');
		const intruder = await connectedUser('m-intruder');
		const b = await addBook({ title: 'Mine', ownerId: owner, authorIds: [eco] });
		const id = await linkRow(owner, { bookId: b, state: 'unmatched_bs' });

		expect(await resolveHardcoverMatch(intruder, { linkId: id, action: 'not_on_hc' })).toMatchObject({ ok: false, status: 404 });
		expect((await row(id)).state).toBe('unmatched_bs');
	});

	it('an action that does not fit the row → 400', async () => {
		const u = await connectedUser('m-wrong');
		const b = await addBook({ title: 'Wrong action', ownerId: u, authorIds: [eco] });
		const id = await linkRow(u, { bookId: b, state: 'unmatched_bs' });

		expect(await resolveHardcoverMatch(u, { linkId: id, action: 'skip' })).toMatchObject({ ok: false, status: 400 });
	});
});

describe('listHardcoverMatches', () => {
	it('lists both kinds with titles from both sides', async () => {
		const u = await connectedUser('m-list');
		const mine = await addBook({ title: 'Il nome della rosa', ownerId: u, authorIds: [eco] });
		const pub = await addBook({ title: 'Il pendolo di Foucault', ownerId: null, authorIds: [eco] });
		const bsRow = await linkRow(u, { bookId: mine, state: 'unmatched_bs', candidates: [500, 501] });
		const hcRow = await linkRow(u, { hcBookId: 501, state: 'unmatched_hc', candidates: [pub] });
		await linkRow(u, { bookId: await addBook({ title: 'Linked', ownerId: u }), hcBookId: 505, state: 'linked' });
		const fake = new FakeHardcover().book(500, ROSE).book(501, PENDULUM);

		const { items, hardcoverReachable } = await listHardcoverMatches(u, { lib: () => fake });

		expect(hardcoverReachable).toBe(true);
		expect(items.map((i) => i.linkId).sort()).toEqual([bsRow, hcRow].sort());
		const bs = items.find((i) => i.linkId === bsRow)!;
		expect(bs.book).toMatchObject({ id: mine, title: 'Il nome della rosa', authors: ['Umberto Eco'] });
		expect(bs.hcCandidates.map((c) => [c.id, c.title])).toEqual([[500, 'The Name of the Rose'], [501, "Foucault's Pendulum"]]);
		const hc = items.find((i) => i.linkId === hcRow)!;
		expect(hc.hc).toMatchObject({ id: 501, title: "Foucault's Pendulum", slug: 'b-501' });
		expect(hc.bsCandidates).toEqual([expect.objectContaining({ id: pub, title: 'Il pendolo di Foucault' })]);
	});

	it('still lists the rows when Hardcover cannot be reached', async () => {
		const u = await connectedUser('m-list-down');
		const mine = await addBook({ title: 'Offline', ownerId: u });
		await linkRow(u, { bookId: mine, state: 'unmatched_bs', candidates: [500] });
		const fake = new FakeHardcover();
		fake.rejectToken = true;

		const { items, hardcoverReachable } = await listHardcoverMatches(u, { lib: () => fake });

		expect(hardcoverReachable).toBe(false);
		expect(items).toHaveLength(1);
		expect(items[0].hcCandidates).toEqual([{ id: 500, title: null, authors: [], slug: null, year: null, coverUrl: null }]);
	});
});
