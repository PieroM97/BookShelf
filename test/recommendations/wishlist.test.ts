import { describe, it, expect, beforeAll } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db, books, userBooks, authors, bookAuthors } from '#lib/server/db/index.ts';
import { addRecommendationToLibrary } from '#lib/server/services/recommendationService.ts';
import { seedDefaults, createUser, createAuthor, addBook, statusIdByKey } from '../helpers/fixtures';

beforeAll(seedDefaults);

describe('adding a recommended book to the wishlist', () => {
	it("adds a recommended book to the viewer's own library with the NEXT status and its author in bookauthors", async () => {
		const u = await createUser('wisher');
		// The default statuses have no WISHLIST, so NEXT is used
		const res = await addRecommendationToLibrary({ title: 'Wanted', author: 'New Author' }, u);
		expect(res.success).toBe(true);

		const [book] = await db.select().from(books).where(eq(books.id, res.bookId!));
		expect(book).toMatchObject({ ownerId: u, libraryType: 'personal' });

		const [row] = await db
			.select()
			.from(userBooks)
			.where(and(eq(userBooks.userId, u), eq(userBooks.bookId, res.bookId!)));
		expect(row.statusId).toBe(await statusIdByKey('NEXT'));

		const names = await db
			.select({ name: authors.name })
			.from(bookAuthors)
			.innerJoin(authors, eq(authors.id, bookAuthors.authorId))
			.where(eq(bookAuthors.bookId, res.bookId!));
		expect(names).toEqual([{ name: 'New Author' }]);
	});

	it('refuses a title the viewer can already reach', async () => {
		const u = await createUser('owner-of-owned');
		const a = await createAuthor('Author W');
		await addBook({ title: 'Owned', ownerId: u, authorIds: [a] });

		expect(await addRecommendationToLibrary({ title: 'owned', author: 'X' }, u)).toMatchObject({
			success: false,
			error: 'Book already in library'
		});
	});
});
