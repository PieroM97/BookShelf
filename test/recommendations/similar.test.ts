import { describe, it, expect, beforeAll } from 'vitest';
import { getSimilarBooks } from '#lib/server/services/recommendationService.ts';
import { seedDefaults, createUser, createAuthor, createSeries, addBook } from '../helpers/fixtures';

let n = 0;
const newUser = () => createUser(`similar${++n}`);

beforeAll(seedDefaults);

describe('similar books', () => {
	it('finds the other book by the same author', async () => {
		const u = await newUser();
		const a = await createAuthor('Author SA');
		const z = await createAuthor('Author SZ');
		const src = await addBook({ title: 'Src', ownerId: u, authorIds: [a] });
		await addBook({ title: 'Same', ownerId: u, authorIds: [a] });
		await addBook({ title: 'Other', ownerId: u, authorIds: [z] });

		const res = await getSimilarBooks(src, 8, u);
		expect(res.map((b) => b.title)).toEqual(['Same']);
		expect(res[0].authorName).toBe('Author SA');
	});

	it('ranks a same-series book above a same-author book', async () => {
		const u = await newUser();
		const a = await createAuthor('Author SR');
		const m = await createAuthor('Author SM');
		const s = await createSeries('Series SR');
		const src = await addBook({ title: 'Src', ownerId: u, authorIds: [a], series: [{ id: s, bookNum: 1 }] });
		await addBook({ title: 'Author mate', ownerId: u, authorIds: [a] });
		await addBook({ title: 'Series mate', ownerId: u, authorIds: [m], series: [{ id: s, bookNum: 2 }] });

		const res = await getSimilarBooks(src, 8, u);
		expect(res.map((b) => b.title).slice(0, 2)).toEqual(['Series mate', 'Author mate']);
	});

	it('matches a shared co-author', async () => {
		const u = await newUser();
		const a = await createAuthor('Author CA');
		const b = await createAuthor('Author CB');
		const c = await createAuthor('Author CC');
		const src = await addBook({ title: 'Src', ownerId: u, authorIds: [a, b] });
		await addBook({ title: 'Cand', ownerId: u, authorIds: [c, b] });

		const res = await getSimilarBooks(src, 8, u);
		expect(res.map((x) => x.title)).toContain('Cand');
	});

	it("never returns another member's private book", async () => {
		const u = await newUser();
		const v = await newUser();
		const a = await createAuthor('Author SP');
		const src = await addBook({ title: 'Src', ownerId: null, authorIds: [a] });
		await addBook({ title: 'Private of V', ownerId: v, authorIds: [a] });
		await addBook({ title: 'Public mate', ownerId: null, authorIds: [a] });

		const res = await getSimilarBooks(src, 8, u);
		expect(res.map((x) => x.title)).toEqual(['Public mate']);
	});
});
