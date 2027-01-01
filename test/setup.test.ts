import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, books, bookAuthors, bookSeries, statuses } from '#lib/server/db/index.ts';
import { seedDefaults, createUser, createAuthor, createSeries, addBook } from './helpers/fixtures';

describe('test database', () => {
	it('starts from an empty, migrated database with the default statuses', async () => {
		await seedDefaults();
		const keys = (await db.select({ key: statuses.key }).from(statuses)).map((s) => s.key);
		expect(keys).toEqual(expect.arrayContaining(['UNREAD', 'READ', 'CURRENT', 'NEXT', 'ON_HOLD', 'DNF']));
	});

	it('createBook stores authors and series only in the junction tables (the cause of the bug)', async () => {
		const u = await createUser('owner');
		const a = await createAuthor('Author A');
		const s = await createSeries('Series S', 3);
		const id = await addBook({ title: 'T1', ownerId: u, authorIds: [a], series: [{ id: s, bookNum: 1 }] });
		const [row] = await db.select().from(books).where(eq(books.id, id));
		expect(row.authorId).toBeNull();
		expect(row.seriesId).toBeNull();
		expect(await db.select().from(bookAuthors).where(eq(bookAuthors.bookId, id))).toHaveLength(1);
		expect(await db.select().from(bookSeries).where(eq(bookSeries.bookId, id))).toHaveLength(1);
	});
});
