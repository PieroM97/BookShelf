import { beforeAll, describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, users } from '#lib/server/db/index.ts';
import { catalogEditableBookIds } from '#lib/server/services/libraryShareService.ts';
import { addBook, createUser, seedDefaults } from '../helpers/fixtures.ts';

let member: number;
let other: number;
let librarian: number;
let publicBook: number;
let ownBook: number;
let othersBook: number;

beforeAll(async () => {
	await seedDefaults();
	member = await createUser('member');
	other = await createUser('other');
	librarian = await createUser('librarian');
	await db.update(users).set({ role: 'librarian' }).where(eq(users.id, librarian));
	publicBook = await addBook({ title: 'Public', ownerId: null });
	ownBook = await addBook({ title: 'Mine', ownerId: member });
	othersBook = await addBook({ title: 'Theirs', ownerId: other });
});

describe('catalogEditableBookIds', () => {
	it('gives a member their own books, not public or other members\' books', async () => {
		const ids = await catalogEditableBookIds({ id: member, role: 'member' }, [publicBook, ownBook, othersBook]);
		expect(ids).toEqual([ownBook]);
	});

	it('gives a librarian the public books', async () => {
		const ids = await catalogEditableBookIds({ id: librarian, role: 'librarian' }, [publicBook, ownBook]);
		expect(ids).toEqual([publicBook]);
	});

	it('gives nothing without a user or books', async () => {
		expect(await catalogEditableBookIds(null, [ownBook])).toEqual([]);
		expect(await catalogEditableBookIds({ id: member, role: 'member' }, [])).toEqual([]);
	});
});
