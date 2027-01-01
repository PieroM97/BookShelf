/**
 * List loads fetch relations for a whole page at once (inArray + grouping) instead of per book:
 * each book must still get exactly its own authors, series, tags and lookups, primary first.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, books, tags, bookTags } from '#lib/server/db/index.ts';
import { getBooks, getBooksCardData } from '#lib/server/services/bookService.ts';
import { seedDefaults, createUser, createAuthor, createSeries, createGenre, addBook, setState } from '../helpers/fixtures.ts';

let userId: number;
let first: number;
let second: number;
let bare: number;

beforeAll(async () => {
	await seedDefaults();
	userId = await createUser('batch-reader');
	const [ann, bob, cy] = [await createAuthor('Ann'), await createAuthor('Bob'), await createAuthor('Cy')];
	const [saga, cycle] = [await createSeries('Saga'), await createSeries('Cycle')];
	const genre = await createGenre('Batch Genre');
	const now = new Date().toISOString();
	const [red, blue] = await db.insert(tags).values([
		{ name: 'batch-red', color: '#f00', createdAt: now, updatedAt: now },
		{ name: 'batch-blue', color: '#00f', createdAt: now, updatedAt: now }
	]).returning({ id: tags.id });

	first = await addBook({ title: 'Batch First', ownerId: userId, authorIds: [ann, bob], series: [{ id: saga, bookNum: 1 }, { id: cycle, bookNum: 7 }], genreId: genre });
	second = await addBook({ title: 'Batch Second', ownerId: userId, authorIds: [cy], series: [{ id: cycle, bookNum: 2 }] });
	bare = await addBook({ title: 'Batch Bare', ownerId: userId });
	await db.insert(bookTags).values([
		{ bookId: first, tagId: red.id, createdAt: now, updatedAt: now },
		{ bookId: first, tagId: blue.id, createdAt: now, updatedAt: now },
		{ bookId: second, tagId: blue.id, createdAt: now, updatedAt: now }
	]);
	await setState(userId, first, { status: 'READ', rating: 5 });
	await setState(userId, second, { status: 'CURRENT' });
});

describe('getBooks', () => {
	it('gives every book its own relations, primary first', async () => {
		const { items } = await getBooks({ userId, libraryType: 'personal', sort: 'title', order: 'asc', limit: 50 });
		const byTitle = new Map(items.map((b) => [b.title, b]));

		const a = byTitle.get('Batch First')!;
		expect(a.authors.map((x) => x.name)).toEqual(['Ann', 'Bob']);
		expect(a.authors[0]).toEqual({ id: expect.any(Number), name: 'Ann', role: 'Author', isPrimary: true });
		expect(a.series.map((x) => [x.title, x.bookNum])).toEqual([['Saga', 1], ['Cycle', 7]]);
		expect(a.series[0]).toEqual({ id: expect.any(Number), title: 'Saga', bookNum: 1, bookNumEnd: null });
		expect(a.tags.map((t) => t.name)).toEqual(['batch-red', 'batch-blue']);
		expect(a.status?.name).toBeTruthy();
		expect(a.genre).toEqual({ id: expect.any(Number), name: 'Batch Genre' });

		const b = byTitle.get('Batch Second')!;
		expect(b.authors.map((x) => x.name)).toEqual(['Cy']);
		expect(b.series.map((x) => [x.title, x.bookNum])).toEqual([['Cycle', 2]]);
		expect(b.tags.map((t) => t.name)).toEqual(['batch-blue']);
		expect(b.status?.id).not.toBe(a.status?.id);
		expect(b.genre).toBeNull();

		const c = byTitle.get('Batch Bare')!;
		expect(c.authors).toEqual([]);
		expect(c.series).toEqual([]);
		expect(c.tags).toEqual([]);
		expect(c.status).toBeNull();
		expect(c.format).toBeNull();
		expect(c.narrator).toBeNull();
	});
});

describe('getBooksCardData', () => {
	it('keeps the requested order and each book’s primary author and series', async () => {
		const cards = await getBooksCardData([second, bare, first], userId);
		expect(cards.map((c) => c.id)).toEqual([second, bare, first]);

		const [b, c, a] = cards;
		expect([a.authorName, a.seriesName, a.bookNum, a.rating]).toEqual(['Ann', 'Saga', 1, 5]);
		expect(a.tags.map((t) => t.name)).toEqual(['batch-red', 'batch-blue']);
		expect(a.genre?.name).toBe('Batch Genre');
		expect([b.authorName, b.seriesName, b.bookNum]).toEqual(['Cy', 'Cycle', 2]);
		expect([c.authorName, c.seriesName, c.status, c.tags]).toEqual([null, null, null, []]);
	});

	it('returns nothing for no ids and skips unknown ones', async () => {
		expect(await getBooksCardData([], userId)).toEqual([]);
		const [maxRow] = await db.select({ id: books.id }).from(books).where(eq(books.title, 'Batch Bare'));
		const cards = await getBooksCardData([maxRow.id + 100000, first], userId);
		expect(cards.map((c) => c.id)).toEqual([first]);
	});
});
