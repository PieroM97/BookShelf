import { describe, it, expect, beforeAll } from 'vitest';
import { db, audibleSeriesBooks } from '#lib/server/db/index.ts';
import { buildSeriesStrip, getNextReads } from '#lib/server/services/nextReadsService.ts';
import type { AudibleSuggestion, StripBook } from '#lib/types/index.ts';
import { seedDefaults, createUser, createAuthor, createSeries, addBook, setState } from '../helpers/fixtures';

let n = 0;
const newUser = () => createUser(`nextreads${++n}`);

beforeAll(seedDefaults);

const book = (id: number, isDone = false): StripBook => ({
	id,
	title: `Book ${id}`,
	coverImageUrl: null,
	authorName: null,
	status: null,
	isDone
});

const missing = (asin: string, sequence: number | null, isRange = false): AudibleSuggestion => ({
	asin,
	title: `Audible ${asin}`,
	subtitle: null,
	sequence,
	sequenceLabel: sequence === null ? null : String(sequence),
	isRange,
	authors: [],
	narrators: [],
	runtimeMin: null,
	coverUrl: null,
	releaseDate: null,
	audibleUrl: `https://www.audible.com/pd/${asin}`
});

const shape = (items: ReturnType<typeof buildSeriesStrip>['items']) =>
	items.map((i) => (i.kind === 'owned' ? `b${i.book.id}` : `m:${i.suggestion.asin}`));

describe('buildSeriesStrip', () => {
	it('merges owned and missing volumes by number and marks the first unread one after this book', () => {
		const strip = buildSeriesStrip(
			[{ book: book(3), num: 3 }, { book: book(1, true), num: 1 }, { book: book(4), num: 4 }],
			[missing('A2', 2), missing('A5', 5)],
			3
		);
		expect(shape(strip.items)).toEqual(['b1', 'm:A2', 'b3', 'b4', 'm:A5']);
		expect(strip.items.find((i) => i.kind === 'owned' && i.isCurrent)).toMatchObject({ book: { id: 3 } });
		expect(strip.nextIndex).toBe(3);
	});

	it('skips read volumes after this book and lands on a missing one', () => {
		const strip = buildSeriesStrip(
			[{ book: book(1), num: 1 }, { book: book(2, true), num: 2 }],
			[missing('A3', 3)],
			1
		);
		expect(shape(strip.items)).toEqual(['b1', 'b2', 'm:A3']);
		expect(strip.nextIndex).toBe(2);
	});

	it('drops a missing volume whose number is already in the library, and omnibus ranges', () => {
		const strip = buildSeriesStrip(
			[{ book: book(1), num: 1 }, { book: book(2), num: 2 }],
			[missing('DUP2', 2), missing('OMNI', 1, true), missing('A3', 3)],
			1
		);
		expect(shape(strip.items)).toEqual(['b1', 'b2', 'm:A3']);
	});

	it('puts unnumbered volumes last and has no next when everything after this book is read', () => {
		const strip = buildSeriesStrip(
			[{ book: book(9, true), num: null }, { book: book(2, true), num: 2 }, { book: book(1), num: 1 }],
			[],
			1
		);
		expect(shape(strip.items)).toEqual(['b1', 'b2', 'b9']);
		expect(strip.nextIndex).toBeNull();
	});
});

describe('getNextReads', () => {
	it('builds the series strip with missing Audible volumes and the author strip without series mates', async () => {
		const u = await newUser();
		const a = await createAuthor('Author NR');
		const s = await createSeries('Series NR');
		const b1 = await addBook({ title: 'NR One', ownerId: u, authorIds: [a], series: [{ id: s, bookNum: 1 }] });
		const b2 = await addBook({ title: 'NR Two', ownerId: u, authorIds: [a], series: [{ id: s, bookNum: 2 }] });
		const readStandalone = await addBook({ title: 'NR A Standalone', ownerId: u, authorIds: [a] });
		await addBook({ title: 'NR B Standalone', ownerId: u, authorIds: [a] });
		await setState(u, b1, { status: 'READ' });
		await setState(u, readStandalone, { status: 'READ' });
		await db.insert(audibleSeriesBooks).values({
			seriesId: s,
			asin: 'B0NR000003',
			sequence: 3,
			sequenceRaw: '3',
			title: 'NR Three',
			authors: '[]',
			narrators: '[]',
			fetchedAt: new Date().toISOString()
		});

		const res = await getNextReads({ id: b2, series: [{ id: s, title: 'Series NR' }], authors: [{ id: a, name: 'Author NR' }] }, u);

		expect(res.series).toHaveLength(1);
		expect(shape(res.series[0].items)).toEqual([`b${b1}`, `b${b2}`, 'm:B0NR000003']);
		expect(res.series[0].nextIndex).toBe(2);
		expect(res.series[0].items[0]).toMatchObject({ kind: 'owned', book: { isDone: true, status: { name: expect.any(String) } } });
		// Unread first, the read one after; neither this book nor its series mate
		expect(res.author?.books.map((b) => b.title)).toEqual(['NR B Standalone', 'NR A Standalone']);
	});

	it('hides a series strip that holds only this book', async () => {
		const u = await newUser();
		const s = await createSeries('Series Lone');
		const only = await addBook({ title: 'Lone', ownerId: u, series: [{ id: s, bookNum: 1 }] });

		const res = await getNextReads({ id: only, series: [{ id: s, title: 'Series Lone' }], authors: [] }, u);
		expect(res.series).toEqual([]);
		expect(res.author).toBeNull();
	});
});
