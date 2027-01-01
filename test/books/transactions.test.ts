/**
 * Book writes are atomic: a failure part-way through createBook, updateBook or deleteBook leaves
 * the database as it was. Failures are injected with a temporary SQLite trigger that aborts one of
 * the later statements of the write.
 */
import { describe, it, expect, beforeAll, afterEach, afterAll } from 'vitest';
import { mkdirSync, writeFileSync, existsSync, rmSync } from 'fs';
import path from 'path';
import { randomBytes } from 'crypto';
import { and, eq, sql } from 'drizzle-orm';
import { db, books, bookAuthors, bookSeries, bookTags, tags, userBooks } from '#lib/server/db/index.ts';
import { createBook, updateBook, deleteBook } from '#lib/server/services/bookService.ts';
import { seedDefaults, createUser, createAuthor, createSeries, addBook, setState } from '../helpers/fixtures.ts';

let userId: number;
let authorA: number;
let authorB: number;
let seriesA: number;
let seriesB: number;
let tagId: number;

/** Make every matching statement on the table fail until the trigger is dropped */
function failOn(event: 'INSERT' | 'DELETE', table: string): void {
	db.run(sql.raw(`CREATE TEMP TRIGGER fail_write BEFORE ${event} ON ${table} BEGIN SELECT RAISE(ABORT, 'injected failure'); END`));
}

afterEach(() => {
	db.run(sql.raw('DROP TRIGGER IF EXISTS temp.fail_write'));
});

const tag = randomBytes(4).toString('hex');
const created: string[] = [];

afterAll(() => {
	for (const f of created) rmSync(f, { force: true });
});

beforeAll(async () => {
	await seedDefaults();
	userId = await createUser('tx-reader');
	authorA = await createAuthor('Author A');
	authorB = await createAuthor('Author B');
	seriesA = await createSeries('Series A');
	seriesB = await createSeries('Series B');
	const now = new Date().toISOString();
	[{ id: tagId }] = await db.insert(tags).values({ name: `tx-tag-${tag}`, createdAt: now, updatedAt: now }).returning({ id: tags.id });
});

async function booksTitled(title: string) {
	return db.select({ id: books.id }).from(books).where(eq(books.title, title));
}

describe('createBook', () => {
	it('leaves no book behind when a relation insert fails', async () => {
		const title = `Half-created ${tag}`;
		const counts = async () => ({
			authorLinks: (await db.select().from(bookAuthors).where(eq(bookAuthors.authorId, authorA))).length,
			seriesLinks: (await db.select().from(bookSeries).where(eq(bookSeries.seriesId, seriesA))).length,
			libraryRows: (await db.select().from(userBooks).where(eq(userBooks.userId, userId))).length
		});
		const before = await counts();
		failOn('INSERT', 'booktags');

		await expect(createBook({
			title,
			ownerId: userId,
			libraryType: 'personal',
			authors: [{ id: authorA }],
			series: [{ id: seriesA, bookNum: 1 }],
			tagIds: [tagId]
		})).rejects.toThrow(/injected failure/);

		expect(await booksTitled(title)).toEqual([]);
		// Nothing else was written for it either: no junction rows, no library row for the owner
		expect(await counts()).toEqual(before);
	});

	it('leaves no book behind when the personal row fails', async () => {
		const title = `No library row ${tag}`;
		failOn('INSERT', 'user_books');

		await expect(createBook({ title, ownerId: userId, libraryType: 'personal', authors: [{ id: authorA }] }))
			.rejects.toThrow(/injected failure/);

		expect(await booksTitled(title)).toEqual([]);
	});

	it('still writes everything when nothing fails', async () => {
		const title = `Whole ${tag}`;
		const book = await createBook({
			title,
			ownerId: userId,
			libraryType: 'personal',
			authors: [{ id: authorB }],
			series: [{ id: seriesB, bookNum: 2 }],
			tagIds: [tagId]
		});

		expect(await booksTitled(title)).toEqual([{ id: book.id }]);
		expect(await db.select().from(bookAuthors).where(eq(bookAuthors.bookId, book.id))).toHaveLength(1);
		expect(await db.select().from(bookSeries).where(eq(bookSeries.bookId, book.id))).toHaveLength(1);
		expect(await db.select().from(bookTags).where(eq(bookTags.bookId, book.id))).toHaveLength(1);
		expect(await db.select().from(userBooks).where(and(eq(userBooks.bookId, book.id), eq(userBooks.userId, userId)))).toHaveLength(1);
	});
});

describe('updateBook', () => {
	it('keeps the old title and relations when a later relation write fails', async () => {
		const title = `Before update ${tag}`;
		const id = await addBook({ title, ownerId: userId, authorIds: [authorA], series: [{ id: seriesA, bookNum: 1 }] });
		failOn('INSERT', 'bookseries');

		await expect(updateBook(id, {
			title: `After update ${tag}`,
			authors: [{ id: authorB }],
			series: [{ id: seriesB, bookNum: 3 }]
		})).rejects.toThrow(/injected failure/);

		const [row] = await db.select({ title: books.title }).from(books).where(eq(books.id, id));
		expect(row.title).toBe(title);
		const authorsNow = await db.select({ authorId: bookAuthors.authorId }).from(bookAuthors).where(eq(bookAuthors.bookId, id));
		expect(authorsNow).toEqual([{ authorId: authorA }]);
		const seriesNow = await db.select({ seriesId: bookSeries.seriesId, bookNum: bookSeries.bookNum }).from(bookSeries).where(eq(bookSeries.bookId, id));
		expect(seriesNow).toEqual([{ seriesId: seriesA, bookNum: 1 }]);
	});
});

describe('deleteBook', () => {
	function coverFile(): { disk: string; url: string } {
		const name = `test-tx-${tag}-${randomBytes(3).toString('hex')}.jpg`;
		const disk = path.join('static/covers', name);
		mkdirSync(path.dirname(disk), { recursive: true });
		writeFileSync(disk, 'x');
		created.push(disk);
		return { disk, url: `/covers/${name}` };
	}

	it('leaves the book whole, files included, when the final delete fails', async () => {
		const id = await addBook({ title: `Undeletable ${tag}`, ownerId: userId, authorIds: [authorA], series: [{ id: seriesA, bookNum: 4 }] });
		await setState(userId, id, { status: 'READ', rating: 4 });
		await db.insert(bookTags).values({ bookId: id, tagId, createdAt: 'now', updatedAt: 'now' });
		const cover = coverFile();
		await db.update(books).set({ coverImageUrl: cover.url }).where(eq(books.id, id));
		failOn('DELETE', 'books');

		await expect(deleteBook(id)).rejects.toThrow(/injected failure/);

		expect(await db.select({ id: books.id }).from(books).where(eq(books.id, id))).toEqual([{ id }]);
		expect(await db.select().from(bookAuthors).where(eq(bookAuthors.bookId, id))).toHaveLength(1);
		expect(await db.select().from(bookSeries).where(eq(bookSeries.bookId, id))).toHaveLength(1);
		expect(await db.select().from(bookTags).where(eq(bookTags.bookId, id))).toHaveLength(1);
		const [ub] = await db.select({ rating: userBooks.rating }).from(userBooks).where(and(eq(userBooks.bookId, id), eq(userBooks.userId, userId)));
		expect(ub?.rating).toBe(4);
		expect(existsSync(cover.disk)).toBe(true);
	});

	it('leaves the book whole when deleting one of its rows fails', async () => {
		const id = await addBook({ title: `Half-deleted ${tag}`, ownerId: userId, authorIds: [authorB] });
		failOn('DELETE', 'user_books');

		await expect(deleteBook(id)).rejects.toThrow(/injected failure/);

		expect(await db.select({ id: books.id }).from(books).where(eq(books.id, id))).toEqual([{ id }]);
		// bookauthors is deleted before user_books: it must have been rolled back
		expect(await db.select().from(bookAuthors).where(eq(bookAuthors.bookId, id))).toHaveLength(1);
	});

	it('deletes the book, its rows and its files when nothing fails', async () => {
		const id = await addBook({ title: `Deletable ${tag}`, ownerId: userId, authorIds: [authorA], series: [{ id: seriesB, bookNum: 5 }] });
		const cover = coverFile();
		await db.update(books).set({ coverImageUrl: cover.url }).where(eq(books.id, id));

		expect(await deleteBook(id)).toBe(true);

		expect(await db.select().from(books).where(eq(books.id, id))).toEqual([]);
		expect(await db.select().from(bookAuthors).where(eq(bookAuthors.bookId, id))).toEqual([]);
		expect(await db.select().from(bookSeries).where(eq(bookSeries.bookId, id))).toEqual([]);
		expect(await db.select().from(userBooks).where(eq(userBooks.bookId, id))).toEqual([]);
		expect(existsSync(cover.disk)).toBe(false);
	});
});
