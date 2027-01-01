import { describe, it, expect, beforeAll } from 'vitest';
import { getRuleBasedRecommendations, type RuleBasedRecommendation } from '#lib/server/services/recommendationService.ts';
import { seedDefaults, createUser, createAuthor, createSeries, createGenre, addBook, setState } from '../helpers/fixtures';

function section(recs: RuleBasedRecommendation[], type: RuleBasedRecommendation['type'], subtitle: string) {
	return recs.find((r) => r.type === type && r.subtitle === subtitle);
}

let n = 0;
/** A fresh user per test, so no test sees another test's reading state */
const newUser = () => createUser(`reader${++n}`);

beforeAll(seedDefaults);

describe('rule-based recommendations: authors', () => {
	it('author: a 5-star read book surfaces the unread book by the same author', async () => {
		const u = await newUser();
		const a = await createAuthor('Author A1');
		const t1 = await addBook({ title: 'T1', ownerId: u, authorIds: [a] });
		await addBook({ title: 'T2', ownerId: u, authorIds: [a] });
		await setState(u, t1, { status: 'READ', rating: 5 });

		const sec = section(await getRuleBasedRecommendations(u), 'author', 'Author A1');
		expect(sec?.books.map((b) => b.title)).toEqual(['T2']);
		expect(sec?.books[0].authorName).toBe('Author A1');
	});

	it('author: only the primary author counts', async () => {
		const u = await newUser();
		const a = await createAuthor('Author A2');
		const x = await createAuthor('Translator X2');
		const t1 = await addBook({ title: 'T1', ownerId: u, authorIds: [a, x] });
		await addBook({ title: 'X1', ownerId: u, authorIds: [x] });
		await setState(u, t1, { status: 'READ', rating: 5 });

		const recs = await getRuleBasedRecommendations(u);
		expect(section(recs, 'author', 'Translator X2')).toBeUndefined();
	});

	it('excludes books the viewer is reading or abandoned', async () => {
		const u = await newUser();
		const a = await createAuthor('Author A3');
		const t1 = await addBook({ title: 'T1', ownerId: u, authorIds: [a] });
		const t2 = await addBook({ title: 'T2', ownerId: u, authorIds: [a] });
		const t3 = await addBook({ title: 'T3', ownerId: u, authorIds: [a] });
		await addBook({ title: 'T4', ownerId: u, authorIds: [a] });
		await setState(u, t1, { status: 'READ', rating: 5 });
		await setState(u, t2, { status: 'CURRENT' });
		await setState(u, t3, { status: 'DNF' });

		const recs = await getRuleBasedRecommendations(u);
		expect(section(recs, 'author', 'Author A3')?.books.map((b) => b.title)).toEqual(['T4']);
	});
});

describe('rule-based recommendations: series', () => {
	it('series: reading book 1 surfaces book 2, with the series count in the subtitle', async () => {
		const u = await newUser();
		const s = await createSeries('Series S1', 3);
		const s1 = await addBook({ title: 'S1', ownerId: u, series: [{ id: s, bookNum: 1 }] });
		await addBook({ title: 'S2', ownerId: u, series: [{ id: s, bookNum: 2 }] });
		await setState(u, s1, { status: 'READ' });

		const sec = section(await getRuleBasedRecommendations(u), 'series', 'Series S1 (1/3 read)');
		expect(sec?.books.map((b) => [b.title, b.bookNum])).toEqual([['S2', 2]]);
	});

	it('series: once as many books as numBooks are read, the subtitle drops the total (no "3/3" or "4/3")', async () => {
		const u = await newUser();
		const s = await createSeries('Trio', 3);
		const read = [];
		for (const num of [1, 2, 3]) read.push(await addBook({ title: `T${num}`, ownerId: u, series: [{ id: s, bookNum: num }] }));
		await addBook({ title: 'T0', ownerId: u, series: [{ id: s, bookNum: 0 }] });
		await addBook({ title: 'T2.5', ownerId: u, series: [{ id: s, bookNum: 2.5 }] });
		for (const id of read) await setState(u, id, { status: 'READ' });

		const recs = await getRuleBasedRecommendations(u);
		expect(section(recs, 'series', 'Trio (3 read)')?.books.map((b) => b.title)).toEqual(['T0', 'T2.5']);
	});

	it('series: a series without numBooks still appears', async () => {
		const u = await newUser();
		const s = await createSeries('Series N');
		const n1 = await addBook({ title: 'N1', ownerId: u, series: [{ id: s, bookNum: 1 }] });
		await addBook({ title: 'N2', ownerId: u, series: [{ id: s, bookNum: 2 }] });
		await setState(u, n1, { status: 'READ' });

		const recs = await getRuleBasedRecommendations(u);
		expect(section(recs, 'series', 'Series N (1 read)')?.books.map((b) => b.title)).toEqual(['N2']);
	});

	it('series: books follow the series order, unnumbered last', async () => {
		const u = await newUser();
		const s = await createSeries('Series O');
		const o1 = await addBook({ title: 'O1', ownerId: u, series: [{ id: s, bookNum: 1 }] });
		await addBook({ title: 'O-unnumbered', ownerId: u, series: [{ id: s }] });
		await addBook({ title: 'O3', ownerId: u, series: [{ id: s, bookNum: 3 }] });
		await addBook({ title: 'O2', ownerId: u, series: [{ id: s, bookNum: 2 }] });
		await setState(u, o1, { status: 'READ' });

		const sec = section(await getRuleBasedRecommendations(u), 'series', 'Series O (1 read)');
		expect(sec?.books.map((b) => b.title)).toEqual(['O2', 'O3', 'O-unnumbered']);
	});

	it('series: a book in two series shows its number in each', async () => {
		const u = await newUser();
		const universe = await createSeries('Universe');
		const trilogy = await createSeries('Trilogy');
		const u4 = await addBook({ title: 'U4', ownerId: u, series: [{ id: universe, bookNum: 4 }] });
		const t1 = await addBook({ title: 'Tr1', ownerId: u, series: [{ id: trilogy, bookNum: 1 }] });
		await addBook({ title: 'B', ownerId: u, series: [{ id: universe, bookNum: 5 }, { id: trilogy, bookNum: 2 }] });
		await setState(u, u4, { status: 'READ' });
		await setState(u, t1, { status: 'READ' });

		const recs = await getRuleBasedRecommendations(u);
		expect(section(recs, 'series', 'Universe (1 read)')?.books[0]).toMatchObject({ title: 'B', bookNum: 5 });
		expect(section(recs, 'series', 'Trilogy (1 read)')?.books[0]).toMatchObject({ title: 'B', bookNum: 2 });
	});
});

describe('rule-based recommendations: genres', () => {
	it('genre cards show the primary author name and series title from the junctions', async () => {
		const u = await newUser();
		const g = await createGenre('Genre G');
		const a = await createAuthor('Author G');
		const s = await createSeries('Series G');
		const r1 = await addBook({ title: 'R1', ownerId: u, genreId: g });
		const r2 = await addBook({ title: 'R2', ownerId: u, genreId: g });
		await addBook({ title: 'Candidate', ownerId: u, genreId: g, authorIds: [a], series: [{ id: s, bookNum: 1 }] });
		await setState(u, r1, { status: 'READ' });
		await setState(u, r2, { status: 'READ' });

		const recs = await getRuleBasedRecommendations(u);
		expect(section(recs, 'genre', 'Genre G')?.books[0]).toMatchObject({
			title: 'Candidate',
			authorName: 'Author G',
			seriesTitle: 'Series G'
		});
	});
});

describe('rule-based recommendations: privacy', () => {
	it("another member's rating never shapes the viewer's list", async () => {
		const u = await newUser();
		const v = await newUser();
		const p = await createAuthor('Author P');
		const p1 = await addBook({ title: 'P1', ownerId: null, authorIds: [p] });
		await addBook({ title: 'P2', ownerId: null, authorIds: [p] });
		await setState(v, p1, { status: 'READ', rating: 5 });

		expect(section(await getRuleBasedRecommendations(u), 'author', 'Author P')).toBeUndefined();
	});

	it("another member's private book is never a candidate", async () => {
		const u = await newUser();
		const v = await newUser();
		const q = await createAuthor('Author Q');
		const q1 = await addBook({ title: 'Q1', ownerId: null, authorIds: [q] });
		await addBook({ title: 'Q-private', ownerId: v, authorIds: [q] });
		await addBook({ title: 'Q-public', ownerId: null, authorIds: [q] });
		await setState(u, q1, { status: 'READ', rating: 5 });

		const recs = await getRuleBasedRecommendations(u);
		expect(section(recs, 'author', 'Author Q')?.books.map((b) => b.title)).toEqual(['Q-public']);
	});
});
