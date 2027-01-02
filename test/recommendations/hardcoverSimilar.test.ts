import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db, books, hardcoverSimilar, userBooks, bookSeries, series as seriesTable, settings } from '#lib/server/db/index.ts';
import { setSettings } from '#lib/server/services/settingsService.ts';
import { updateBook } from '#lib/server/services/bookService.ts';
import {
	getHardcoverSuggestions,
	addHardcoverSuggestion,
	forgetHardcoverSuggestions,
	HARDCOVER_MATCHER_SETTING
} from '#lib/server/services/hardcoverSimilarService.ts';
import { HardcoverUnavailable, type HcClient, type HcCandidate, type HcSource } from '#lib/server/services/hardcoverSimilarClient.ts';
import { seedDefaults, createUser, createAuthor, createSeries, addBook, statusIdByKey } from '../helpers/fixtures';

let n = 0;
const newUser = () => createUser(`hcsim${++n}`);

beforeAll(async () => {
	await seedDefaults();
});
beforeEach(async () => {
	await setSettings({ 'metadata.hardcover_enabled': 'true', 'metadata.hardcover_api_key': 'tok' });
});

const cand = (id: number, title: string, over: Partial<HcCandidate> = {}): HcCandidate => ({
	id,
	slug: `slug-${id}`,
	title,
	altTitles: [],
	authors: [`Writer ${id}`],
	year: 2001,
	description: `About ${title}`,
	coverUrl: null,
	isbn13: null,
	isbn10: null,
	usersCount: 100,
	rating: 4,
	tags: [{ tagId: 0, tag: 'Mystery', category: 'genre', count: 5 }],
	series: null,
	localEdition: null,
	...over
});

/** An HcClient that answers from fixed data and counts its calls */
function fakeClient(opts: { id?: number | null; candidates?: HcCandidate[]; fail?: boolean; delayMs?: number } = {}) {
	const calls = { findBook: 0, source: 0, candidates: 0, languages: [] as (string | null)[] };
	const src: HcSource = { id: 1, title: 'Source', altTitles: [], authors: ['Source Author'], seriesIds: [], tags: [{ tagId: 7, tag: 'Mystery', category: 'genre', count: 5 }] };
	const client: HcClient = {
		spent: 0,
		async findBook() {
			calls.findBook++;
			if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
			if (opts.fail) throw new HardcoverUnavailable('down');
			return opts.id === undefined ? 1 : opts.id;
		},
		async source() {
			calls.source++;
			return src;
		},
		async candidates(_s, language) {
			calls.candidates++;
			calls.languages.push(language);
			return opts.candidates ?? [];
		}
	};
	return { client, calls };
}

async function sourceBook(owner: number, over: { title?: string; isbn13?: string } = {}) {
	const a = await createAuthor(`Source Author ${++n}`);
	return addBook({ title: over.title ?? `Source ${n}`, ownerId: owner, authorIds: [a], isbn13: over.isbn13 });
}

async function ageRow(bookId: number, days: number) {
	const when = new Date(Date.now() - days * 86_400_000).toISOString();
	await db.update(hardcoverSimilar).set({ fetchedAt: when }).where(eq(hardcoverSimilar.bookId, bookId));
}

const titles = (list: { title: string }[]) => list.map((s) => s.title);

describe('getHardcoverSuggestions: fetching and saving', () => {
	it('returns [] without calling Hardcover when the provider is off', async () => {
		await setSettings({ 'metadata.hardcover_enabled': 'false' });
		const u = await newUser();
		const b = await sourceBook(u);
		const { client, calls } = fakeClient({ candidates: [cand(10, 'X')] });
		expect(await getHardcoverSuggestions(b, u, { client })).toEqual([]);
		expect(calls.findBook).toBe(0);
	});

	it('returns [] without calling Hardcover when there is no token', async () => {
		await setSettings({ 'metadata.hardcover_api_key': '' });
		const u = await newUser();
		const b = await sourceBook(u);
		const { client, calls } = fakeClient({ candidates: [cand(10, 'X')] });
		expect(await getHardcoverSuggestions(b, u, { client })).toEqual([]);
		expect(calls.findBook).toBe(0);
	});

	it('fetches once, saves ok, and serves the saved list for 30 days', async () => {
		const u = await newUser();
		const b = await sourceBook(u);
		const first = fakeClient({ candidates: [cand(10, 'Ten')] });
		const out = await getHardcoverSuggestions(b, u, { client: first.client });
		expect(out).toEqual([{ hardcoverId: 10, title: 'Ten', authors: ['Writer 10'], coverUrl: null, year: 2001, url: 'https://hardcover.app/books/slug-10' }]);
		const [row] = await db.select().from(hardcoverSimilar).where(eq(hardcoverSimilar.bookId, b));
		expect(row).toMatchObject({ hardcoverBookId: 1, outcome: 'ok' });

		await ageRow(b, 29);
		const second = fakeClient({ candidates: [cand(11, 'Eleven')] });
		expect(titles(await getHardcoverSuggestions(b, u, { client: second.client }))).toEqual(['Ten']);
		expect(second.calls.findBook).toBe(0);
	});

	it('refetches an ok row older than 30 days', async () => {
		const u = await newUser();
		const b = await sourceBook(u);
		await getHardcoverSuggestions(b, u, { client: fakeClient({ candidates: [cand(10, 'Ten')] }).client });
		await ageRow(b, 31);
		const again = fakeClient({ candidates: [cand(11, 'Eleven')] });
		expect(titles(await getHardcoverSuggestions(b, u, { client: again.client }))).toEqual(['Eleven']);
		expect(again.calls.findBook).toBe(1);
	});

	it('saves not_found and does not ask again for 30 days', async () => {
		const u = await newUser();
		const b = await sourceBook(u);
		expect(await getHardcoverSuggestions(b, u, { client: fakeClient({ id: null }).client })).toEqual([]);
		const [row] = await db.select().from(hardcoverSimilar).where(eq(hardcoverSimilar.bookId, b));
		expect(row).toMatchObject({ hardcoverBookId: null, outcome: 'not_found' });
		await ageRow(b, 29);
		const again = fakeClient({ candidates: [cand(10, 'Ten')] });
		expect(await getHardcoverSuggestions(b, u, { client: again.client })).toEqual([]);
		expect(again.calls.findBook).toBe(0);
	});

	it('on a Hardcover failure saves failed, keeps the last good list and retries after 24 hours', async () => {
		const u = await newUser();
		const b = await sourceBook(u);
		await getHardcoverSuggestions(b, u, { client: fakeClient({ candidates: [cand(10, 'Ten')] }).client });
		await ageRow(b, 31);

		expect(titles(await getHardcoverSuggestions(b, u, { client: fakeClient({ fail: true }).client }))).toEqual(['Ten']);
		const [row] = await db.select().from(hardcoverSimilar).where(eq(hardcoverSimilar.bookId, b));
		expect(row.outcome).toBe('failed');

		const soon = fakeClient({ candidates: [cand(11, 'Eleven')] });
		await getHardcoverSuggestions(b, u, { client: soon.client });
		expect(soon.calls.findBook).toBe(0);

		await ageRow(b, 1.1);
		const later = fakeClient({ candidates: [cand(11, 'Eleven')] });
		expect(titles(await getHardcoverSuggestions(b, u, { client: later.client }))).toEqual(['Eleven']);
	});

	it('asks again, once, for the books the earlier matching found nothing for', async () => {
		const u = await newUser();
		const missed = await sourceBook(u);
		const bare = await sourceBook(u);
		await getHardcoverSuggestions(missed, u, { client: fakeClient({ id: null }).client });
		await getHardcoverSuggestions(bare, u, { client: fakeClient({ candidates: [] }).client });
		// As saved by a version before the current matching
		await db.delete(settings).where(eq(settings.key, HARDCOVER_MATCHER_SETTING));

		const again = fakeClient({ candidates: [cand(10, 'Ten')] });
		expect(titles(await getHardcoverSuggestions(missed, u, { client: again.client }))).toEqual(['Ten']);
		expect(titles(await getHardcoverSuggestions(bare, u, { client: again.client }))).toEqual(['Ten']);
		expect(again.calls.findBook).toBe(2);

		const once = fakeClient({ id: null });
		await forgetHardcoverSuggestions(missed);
		await getHardcoverSuggestions(missed, u, { client: once.client });
		const later = fakeClient({ candidates: [cand(11, 'Eleven')] });
		expect(await getHardcoverSuggestions(missed, u, { client: later.client })).toEqual([]);
		expect(later.calls.findBook).toBe(0);
	});

	it('keeps the saved lists that have suggestions when the matching changes', async () => {
		const u = await newUser();
		const b = await sourceBook(u);
		await getHardcoverSuggestions(b, u, { client: fakeClient({ candidates: [cand(10, 'Ten')] }).client });
		await db.delete(settings).where(eq(settings.key, HARDCOVER_MATCHER_SETTING));
		const again = fakeClient({ candidates: [cand(11, 'Eleven')] });
		expect(titles(await getHardcoverSuggestions(b, u, { client: again.client }))).toEqual(['Ten']);
		expect(again.calls.findBook).toBe(0);
	});

	it('answers [] on a first fetch that fails', async () => {
		const u = await newUser();
		const b = await sourceBook(u);
		expect(await getHardcoverSuggestions(b, u, { client: fakeClient({ fail: true }).client })).toEqual([]);
	});

	it('shares one fetch between two concurrent calls for the same book', async () => {
		const u = await newUser();
		const b = await sourceBook(u);
		const { client, calls } = fakeClient({ candidates: [cand(10, 'Ten')], delayMs: 30 });
		const [x, y] = await Promise.all([getHardcoverSuggestions(b, u, { client }), getHardcoverSuggestions(b, u, { client })]);
		expect(calls.findBook).toBe(1);
		expect(titles(x)).toEqual(['Ten']);
		expect(titles(y)).toEqual(['Ten']);
	});

	it('passes the book language to Hardcover as a two-letter code', async () => {
		const u = await newUser();
		const b = await sourceBook(u);
		await db.update(books).set({ language: 'Italian' }).where(eq(books.id, b));
		const { client, calls } = fakeClient({ candidates: [] });
		await getHardcoverSuggestions(b, u, { client });
		expect(calls.languages).toEqual(['it']);
	});

	it('forgets the saved row when updateBook changes title, isbn10, isbn13 or authors', async () => {
		const u = await newUser();
		const b = await sourceBook(u);
		const rows = async () => (await db.select().from(hardcoverSimilar).where(eq(hardcoverSimilar.bookId, b))).length;
		for (const change of [{ title: 'New title' }, { isbn13: '9780000000999' }, { isbn10: '0000000999' }, { authors: [] }]) {
			await getHardcoverSuggestions(b, u, { client: fakeClient({ candidates: [cand(10, 'Ten')] }).client });
			expect(await rows()).toBe(1);
			await updateBook(b, change);
			expect(await rows()).toBe(0);
		}
		await getHardcoverSuggestions(b, u, { client: fakeClient({ candidates: [cand(10, 'Ten')] }).client });
		await updateBook(b, { pageCount: 300 });
		expect(await rows()).toBe(1);
	});

	it('forgetHardcoverSuggestions drops the saved row', async () => {
		const u = await newUser();
		const b = await sourceBook(u);
		await getHardcoverSuggestions(b, u, { client: fakeClient({ candidates: [cand(10, 'Ten')] }).client });
		await forgetHardcoverSuggestions(b);
		expect(await db.select().from(hardcoverSimilar).where(eq(hardcoverSimilar.bookId, b))).toHaveLength(0);
	});
});

describe('getHardcoverSuggestions: what each viewer sees', () => {
	it('hides candidates the viewer can reach by ISBN, by title, or by alternative title and author', async () => {
		const u = await newUser();
		const tolkien = await createAuthor('J. R. R. Tolkien');
		await addBook({ title: 'Something else', ownerId: u, isbn13: '9780000000020' });
		await addBook({ title: 'Il Signore degli Anelli', ownerId: u, authorIds: [tolkien] });
		const b = await sourceBook(u);
		const out = await getHardcoverSuggestions(b, u, {
			client: fakeClient({
				candidates: [
					cand(20, 'Same ISBN', { isbn13: '9780000000020' }),
					cand(21, 'The Lord of the Rings', { altTitles: ['Il Signore degli Anelli'], authors: ['J.R.R. Tolkien'] }),
					cand(22, 'Same title, other author', { altTitles: ['Il Signore degli Anelli'], authors: ['Someone Else'] }),
					cand(23, 'Kept')
				]
			}).client
		});
		expect(titles(out)).toEqual(['Same title, other author', 'Kept']);
	});

	it('hides a candidate shown under its Italian edition when the viewer owns the original edition', async () => {
		const u = await newUser();
		await addBook({ title: "Foucault's Pendulum (Vintage Classics)", ownerId: u, isbn13: '9780099287155' });
		await db.update(books).set({ language: 'Italian' }).where(eq(books.id, await sourceBook(u)));
		const [{ id: b }] = await db.all<{ id: number }>(sql`SELECT MAX(id) AS id FROM books WHERE ownerId = ${u}`);
		const out = await getHardcoverSuggestions(b, u, {
			client: fakeClient({
				candidates: [
					cand(60, "Foucault's Pendulum", { isbn13: '9780099287155', localEdition: { title: 'Il pendolo di Foucault', isbn13: '9788845292613', isbn10: null } }),
					cand(61, 'Kept')
				]
			}).client
		});
		expect(titles(out)).toEqual(['Kept']);
	});

	it('hides a series entry when the viewer reaches any book of a series with that title', async () => {
		const u = await newUser();
		const s = await createSeries('Harry Potter');
		await addBook({ title: 'Harry Potter e il prigioniero di Azkaban', ownerId: u, series: [{ id: s, bookNum: 3 }] });
		const b = await sourceBook(u);
		const out = await getHardcoverSuggestions(b, u, {
			client: fakeClient({
				candidates: [
					cand(30, 'HP 5', { series: { id: 1, name: 'Harry Potter', position: 5, firstVolume: null } }),
					cand(31, 'Kept')
				]
			}).client
		});
		expect(titles(out)).toEqual(['Kept']);
	});

	it('does not hide a book only another member can reach', async () => {
		const u = await newUser();
		const other = await newUser();
		await addBook({ title: 'Private Copy', ownerId: other, isbn13: '9780000000040' });
		const b = await sourceBook(u);
		const out = await getHardcoverSuggestions(b, u, { client: fakeClient({ candidates: [cand(40, 'Private Copy', { isbn13: '9780000000040' })] }).client });
		expect(titles(out)).toEqual(['Private Copy']);
	});

	it('returns at most 8', async () => {
		const u = await newUser();
		const b = await sourceBook(u);
		const many = Array.from({ length: 12 }, (_, i) => cand(100 + i, `Book ${i}`));
		expect(await getHardcoverSuggestions(b, u, { client: fakeClient({ candidates: many }).client })).toHaveLength(8);
	});
});

describe('addHardcoverSuggestion', () => {
	it('creates a personal book with authors, series, ISBN, year, summary and the Wishlist/Next status', async () => {
		const u = await newUser();
		const b = await sourceBook(u);
		await getHardcoverSuggestions(b, u, {
			client: fakeClient({
				candidates: [cand(50, 'The Eye of the World', {
					authors: ['Robert Jordan'],
					isbn13: '9780812511819',
					year: 1990,
					description: 'Moiraine arrives',
					series: { id: 9, name: 'The Wheel of Time', position: 1, firstVolume: null }
				})]
			}).client
		});
		const res = await addHardcoverSuggestion(u, b, 50);
		expect(res).toMatchObject({ ok: true, created: true, book: { title: 'The Eye of the World' } });
		if (!res.ok) throw new Error('unreachable');

		const [row] = await db.select().from(books).where(eq(books.id, res.book.id));
		expect(row).toMatchObject({ isbn13: '9780812511819', publishYear: 1990, summary: 'Moiraine arrives', ownerId: u, libraryType: 'personal' });
		const authorsOf = await db.all<{ name: string }>(sql`SELECT a.name FROM bookauthors ba JOIN authors a ON a.id = ba.authorId WHERE ba.bookId = ${res.book.id}`);
		expect(authorsOf.map((a) => a.name)).toEqual(['Robert Jordan']);
		const ser = await db.select({ title: seriesTable.title, bookNum: bookSeries.bookNum }).from(bookSeries).innerJoin(seriesTable, eq(seriesTable.id, bookSeries.seriesId)).where(eq(bookSeries.bookId, res.book.id));
		expect(ser).toEqual([{ title: 'The Wheel of Time', bookNum: 1 }]);
		const [ub] = await db.select().from(userBooks).where(sql`${userBooks.userId} = ${u} AND ${userBooks.bookId} = ${res.book.id}`);
		const wishlistOrNext = await statusIdByKey('NEXT');
		expect(ub.statusId).toBe(wishlistOrNext);
	});

	it('joins an existing series with the same title instead of creating a second one', async () => {
		const u = await newUser();
		const s = await createSeries('The Expanse');
		const b = await sourceBook(u);
		await getHardcoverSuggestions(b, u, { client: fakeClient({ candidates: [cand(51, 'Leviathan Wakes', { series: { id: 3, name: 'The Expanse', position: 1, firstVolume: null } })] }).client });
		const res = await addHardcoverSuggestion(u, b, 51);
		if (!res.ok) throw new Error('not added');
		const [link] = await db.select().from(bookSeries).where(eq(bookSeries.bookId, res.book.id));
		expect(link.seriesId).toBe(s);
	});

	it('returns the viewer’s own copy instead of a second book', async () => {
		const u = await newUser();
		const b = await sourceBook(u);
		await getHardcoverSuggestions(b, u, { client: fakeClient({ candidates: [cand(52, 'Dune', { isbn13: '9780441172719' })] }).client });
		const first = await addHardcoverSuggestion(u, b, 52);
		const again = await addHardcoverSuggestion(u, b, 52);
		expect(first).toMatchObject({ ok: true, created: true });
		expect(again).toMatchObject({ ok: true, created: false });
		if (!first.ok || !again.ok) throw new Error('unreachable');
		expect(again.book.id).toBe(first.book.id);
	});

	it('rejects an id not in the book’s saved list', async () => {
		const u = await newUser();
		const b = await sourceBook(u);
		await getHardcoverSuggestions(b, u, { client: fakeClient({ candidates: [cand(53, 'Listed')] }).client });
		expect(await addHardcoverSuggestion(u, b, 999)).toMatchObject({ ok: false, status: 404 });
		expect(await addHardcoverSuggestion(u, 987654, 53)).toMatchObject({ ok: false, status: 404 });
	});

	it('two concurrent adds of the same id create one book', async () => {
		const u = await newUser();
		const b = await sourceBook(u);
		await getHardcoverSuggestions(b, u, { client: fakeClient({ candidates: [cand(54, 'Hyperion')] }).client });
		const [x, y] = await Promise.all([addHardcoverSuggestion(u, b, 54), addHardcoverSuggestion(u, b, 54)]);
		if (!x.ok || !y.ok) throw new Error('not added');
		expect(x.book.id).toBe(y.book.id);
		expect([x.created, y.created].sort()).toEqual([false, true]);
		const count = await db.all<{ n: number }>(sql`SELECT COUNT(*) AS n FROM books WHERE title = 'Hyperion' AND ownerId = ${u}`);
		expect(count[0].n).toBe(1);
	});
});
