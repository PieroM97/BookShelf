import { describe, it, expect, beforeAll } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { authors, bookAuthors, books, bookSeries, userBooks } from '#lib/server/db/schema.ts';
import { createBookFromHardcover } from '#lib/server/services/hardcoverBookFactory.ts';
import type { HcBookDetails } from '#lib/server/services/hardcoverLibrary.ts';
import { seedDefaults, createUser, createAuthor, createSeries } from '../helpers/fixtures';

function details(o: Partial<HcBookDetails> = {}): HcBookDetails {
	return {
		hcBookId: 365331,
		editionId: 9226998,
		title: 'The Name of the Rose',
		altTitles: ['Il nome della rosa'],
		authors: ['Umberto Eco', 'William Weaver'],
		description: 'The year is 1327.',
		year: 1980,
		isbn13: '9780156001311',
		isbn10: '0156001314',
		asin: null,
		coverUrl: 'https://assets.hardcover.app/x.jpg',
		series: null,
		slug: 'the-name-of-the-rose',
		pages: 556,
		...o
	};
}

let user: number;
const noCover = async () => null;

beforeAll(async () => {
	await seedDefaults();
	user = await createUser('hc-factory');
});

describe('createBookFromHardcover', () => {
	it('creates a personal book owned by the user with title, authors in order, identifiers, summary and year', async () => {
		const id = await createBookFromHardcover(user, details(), { downloadCover: async () => 'covers/x.jpg' });
		const [b] = await db.select().from(books).where(eq(books.id, id));
		expect(b).toMatchObject({ title: 'The Name of the Rose', ownerId: user, libraryType: 'personal', isbn13: '9780156001311', isbn10: '0156001314', summary: 'The year is 1327.', publishYear: 1980, pageCount: 556, coverImageUrl: 'covers/x.jpg', originalCoverUrl: 'https://assets.hardcover.app/x.jpg' });
		const names = await db.select({ name: authors.name }).from(bookAuthors).innerJoin(authors, eq(authors.id, bookAuthors.authorId)).where(eq(bookAuthors.bookId, id)).orderBy(bookAuthors.displayOrder);
		expect(names.map((n) => n.name)).toEqual(['Umberto Eco', 'William Weaver']);
	});

	it('reuses an existing author spelled surname first', async () => {
		const existing = await createAuthor('Calvino, Italo');
		const id = await createBookFromHardcover(user, details({ hcBookId: 1, title: 'Invisible Cities', authors: ['Italo Calvino'], isbn13: null, isbn10: null }), { downloadCover: noCover });
		const [link] = await db.select().from(bookAuthors).where(eq(bookAuthors.bookId, id));
		expect(link.authorId).toBe(existing);
	});

	it('sets the series and position, reusing an existing series found by title', async () => {
		const existing = await createSeries('The Expanse');
		const id = await createBookFromHardcover(user, details({ hcBookId: 5, title: "Caliban's War", authors: ['James S. A. Corey'], isbn13: null, isbn10: null, series: { name: 'the expanse', position: 2 } }), { downloadCover: noCover });
		const [link] = await db.select().from(bookSeries).where(eq(bookSeries.bookId, id));
		expect(link).toMatchObject({ seriesId: existing, bookNum: 2 });
	});

	it('still creates the book with no cover when the download fails', async () => {
		const id = await createBookFromHardcover(user, details({ hcBookId: 2, title: 'No cover', isbn13: null, isbn10: null }), {
			downloadCover: async () => {
				throw new Error('network down');
			}
		});
		const [b] = await db.select().from(books).where(eq(books.id, id));
		expect(b.coverImageUrl).toBeNull();
	});

	it('puts the book in the user\'s library with no status and no rating', async () => {
		const id = await createBookFromHardcover(user, details({ hcBookId: 3, title: 'Library row', isbn13: null, isbn10: null }), { downloadCover: noCover });
		const [row] = await db.select().from(userBooks).where(and(eq(userBooks.userId, user), eq(userBooks.bookId, id)));
		expect(row).toMatchObject({ statusId: null, rating: null });
	});

	it('keeps an empty description, a missing year and a missing page count empty', async () => {
		const id = await createBookFromHardcover(user, details({ hcBookId: 4, title: 'Bare', description: null, year: null, isbn13: null, isbn10: null, coverUrl: null, pages: null }), { downloadCover: noCover });
		const [b] = await db.select().from(books).where(eq(books.id, id));
		expect(b).toMatchObject({ summary: null, publishYear: null, pageCount: null, coverImageUrl: null });
	});
});
