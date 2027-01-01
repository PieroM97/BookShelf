import { describe, it, expect, beforeAll } from 'vitest';
import { db, tags, bookTags } from '#lib/server/db/index.ts';
import { getSimilarBooks } from '#lib/server/services/recommendationService.ts';
import { seedDefaults, createUser, createAuthor, createSeries, createGenre, addBook, setState } from '../helpers/fixtures';

let n = 0;
const newUser = () => createUser(`similar${++n}`);

beforeAll(seedDefaults);

async function createTag(name: string): Promise<number> {
	const [row] = await db.insert(tags).values({ name }).returning({ id: tags.id });
	return row.id;
}

async function tagBook(bookId: number, tagId: number): Promise<void> {
	const now = new Date().toISOString();
	await db.insert(bookTags).values({ bookId, tagId, createdAt: now, updatedAt: now });
}

// The book page lists series mates and the author's other books in strips of their own:
// "You might also like" covers the rest of the library
describe('similar books', () => {
	it('finds a same-genre book and leaves out series mates and books by the same author', async () => {
		const u = await newUser();
		const g = await createGenre('Genre SG');
		const a = await createAuthor('Author SA');
		const z = await createAuthor('Author SZ');
		const s = await createSeries('Series SG');
		const src = await addBook({ title: 'Src', ownerId: u, authorIds: [a], genreId: g, series: [{ id: s, bookNum: 1 }] });
		await addBook({ title: 'Same author', ownerId: u, authorIds: [a], genreId: g });
		await addBook({ title: 'Series mate', ownerId: u, authorIds: [z], genreId: g, series: [{ id: s, bookNum: 2 }] });
		await addBook({ title: 'Same genre', ownerId: u, authorIds: [z], genreId: g });
		await addBook({ title: 'Unrelated', ownerId: u, authorIds: [z] });

		const res = await getSimilarBooks(src, 8, u);
		expect(res.map((b) => b.title)).toEqual(['Same genre']);
		expect(res[0].authorName).toBe('Author SZ');
	});

	it('finds a book sharing a tag and ranks more shared tags first', async () => {
		const u = await newUser();
		const t1 = await createTag('Tag ST1');
		const t2 = await createTag('Tag ST2');
		const src = await addBook({ title: 'Src', ownerId: u });
		const one = await addBook({ title: 'One tag', ownerId: u });
		const two = await addBook({ title: 'Two tags', ownerId: u });
		await tagBook(src, t1);
		await tagBook(src, t2);
		await tagBook(one, t1);
		await tagBook(two, t1);
		await tagBook(two, t2);

		const res = await getSimilarBooks(src, 8, u);
		expect(res.map((b) => b.title)).toEqual(['Two tags', 'One tag']);
	});

	it('lists books still to read before read ones, with the viewer status', async () => {
		const u = await newUser();
		const g = await createGenre('Genre SD');
		const src = await addBook({ title: 'Src', ownerId: u, genreId: g });
		const read = await addBook({ title: 'A read', ownerId: u, genreId: g });
		await addBook({ title: 'B unread', ownerId: u, genreId: g });
		await setState(u, read, { status: 'READ' });

		const res = await getSimilarBooks(src, 8, u);
		expect(res.map((b) => [b.title, b.isDone])).toEqual([['B unread', false], ['A read', true]]);
		expect(res[1].status?.name).toEqual(expect.any(String));
	});

	it("never returns another member's private book", async () => {
		const u = await newUser();
		const v = await newUser();
		const g = await createGenre('Genre SP');
		const src = await addBook({ title: 'Src', ownerId: null, genreId: g });
		await addBook({ title: 'Private of V', ownerId: v, genreId: g });
		await addBook({ title: 'Public mate', ownerId: null, genreId: g });

		const res = await getSimilarBooks(src, 8, u);
		expect(res.map((x) => x.title)).toEqual(['Public mate']);
	});
});
