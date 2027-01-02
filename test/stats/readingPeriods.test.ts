import { describe, it, expect, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, books, readingSessions } from '#lib/server/db/index.ts';
import { getHeatmapDataForSource } from '#lib/server/services/readingSessionService.ts';
import { writePersonal } from '#lib/server/services/personalState.ts';
import {
	toDay,
	readingPace,
	readingPeriod,
	spreadPeriods,
	getEstimatedReadingDays,
	bulkStampedFinishes,
	type PeriodRow,
	type ReadingPeriod
} from '#lib/server/services/readingPeriods.ts';
import { createUser, addBook, seedDefaults, statusIdByKey } from '../helpers/fixtures';

function row(overrides: Partial<PeriodRow>): PeriodRow {
	return {
		bookId: 1,
		title: 'Book',
		pageCount: null,
		absItemId: null,
		statusKey: 'READ',
		startReadingDate: null,
		completedDate: null,
		dnfDate: null,
		dnfPage: null,
		dnfPercent: null,
		...overrides
	};
}

describe('toDay', () => {
	it('keeps a plain day', () => {
		expect(toDay('2026-03-04')).toBe('2026-03-04');
	});

	it('reads a timestamp as its day', () => {
		expect(toDay('2026-03-04T10:00:00.000Z')).toBe('2026-03-04');
	});

	it('skips values without a day', () => {
		expect(toDay('2026')).toBeNull();
		expect(toDay('2026-03')).toBeNull();
		expect(toDay('')).toBeNull();
		expect(toDay(null)).toBeNull();
	});
});

describe('readingPace', () => {
	it('is the median pages per day of fully dated books', () => {
		const rows = [
			row({ pageCount: 300, startReadingDate: '2026-01-01', completedDate: '2026-01-10' }),
			row({ pageCount: 200, startReadingDate: '2026-02-01', completedDate: '2026-02-02' }),
			row({ pageCount: 100, startReadingDate: '2026-03-01', completedDate: '2026-03-01' }),
			row({ pageCount: 500, completedDate: '2026-04-01' })
		];
		expect(readingPace(rows)).toBe(100);
	});

	it('falls back to 30 pages a day', () => {
		expect(readingPace([row({ completedDate: '2026-04-01', pageCount: 500 })])).toBe(30);
	});
});

describe('readingPeriod', () => {
	const today = '2026-06-30';
	const pace = 50;

	it('runs from start to finish', () => {
		expect(readingPeriod(row({ pageCount: 200, startReadingDate: '2026-03-01', completedDate: '2026-03-10' }), pace, today)).toEqual({
			bookId: 1,
			title: 'Book',
			start: '2026-03-01',
			end: '2026-03-10',
			pages: 200
		});
	});

	it('estimates the start of a finish-only book from its pages', () => {
		const p = readingPeriod(row({ pageCount: 200, completedDate: '2026-03-10' }), pace, today);
		expect(p).toMatchObject({ start: '2026-03-07', end: '2026-03-10' });
	});

	it('estimates a finish-only book without pages as 300 pages', () => {
		const p = readingPeriod(row({ completedDate: '2026-03-10' }), pace, today);
		expect(p).toMatchObject({ start: '2026-03-05', end: '2026-03-10', pages: null });
	});

	it('runs a book being read up to today', () => {
		const p = readingPeriod(row({ statusKey: 'CURRENT', startReadingDate: '2026-06-20' }), pace, today);
		expect(p).toMatchObject({ start: '2026-06-20', end: '2026-06-30' });
	});

	it('ends an abandoned book on its DNF date, with the pages read', () => {
		const p = readingPeriod(
			row({ statusKey: 'DNF', pageCount: 400, startReadingDate: '2026-06-20', dnfDate: '2026-06-25', dnfPage: 80 }),
			pace,
			today
		);
		expect(p).toMatchObject({ start: '2026-06-20', end: '2026-06-25', pages: 80 });
	});

	it('skips a paused book and a year-only finish', () => {
		expect(readingPeriod(row({ statusKey: 'ON_HOLD', startReadingDate: '2026-06-20' }), pace, today)).toBeNull();
		expect(readingPeriod(row({ completedDate: '2019' }), pace, today)).toBeNull();
	});

	it('makes a finish before the start a single day', () => {
		const p = readingPeriod(row({ startReadingDate: '2026-03-10', completedDate: '2026-03-08' }), pace, today);
		expect(p).toMatchObject({ start: '2026-03-08', end: '2026-03-08' });
	});

	it('stops at today and skips a future start', () => {
		expect(readingPeriod(row({ startReadingDate: '2026-06-25', completedDate: '2026-07-05' }), pace, today)).toMatchObject({
			start: '2026-06-25',
			end: '2026-06-30'
		});
		expect(readingPeriod(row({ statusKey: 'CURRENT', startReadingDate: '2026-07-01' }), pace, today)).toBeNull();
	});
});

describe('spreadPeriods', () => {
	const period = (p: Partial<ReadingPeriod>): ReadingPeriod => ({ bookId: 1, title: 'Book', start: '2026-01-01', end: '2026-01-01', pages: null, ...p });

	it("spreads a New Year read over the whole period but returns only the year's days", () => {
		const days = spreadPeriods([period({ start: '2025-12-22', end: '2026-01-10', pages: 200 })], 2026, '2026-06-30');
		expect([...days.keys()]).toHaveLength(10);
		expect(days.get('2026-01-01')).toEqual([{ bookId: 1, title: 'Book', pagesPerDay: 10, minutes: 15 }]);
		expect(days.has('2025-12-31')).toBe(false);
	});

	it('gives a book without pages a medium day', () => {
		const days = spreadPeriods([period({ start: '2026-02-01', end: '2026-02-03' })], 2026, '2026-06-30');
		expect(days.get('2026-02-02')).toEqual([{ bookId: 1, title: 'Book', pagesPerDay: null, minutes: 20 }]);
	});

	it('lists every book read on the same day', () => {
		const days = spreadPeriods(
			[period({ start: '2026-02-01', end: '2026-02-02', pages: 100 }), period({ bookId: 2, title: 'Other', start: '2026-02-02', end: '2026-02-02', pages: 40 })],
			2026,
			'2026-06-30'
		);
		expect(days.get('2026-02-02')?.map((b) => b.bookId)).toEqual([1, 2]);
	});
});

describe('getEstimatedReadingDays', () => {
	let alice: number;
	let aliceBook: number;
	let audiobook: number;
	let bobBook: number;

	beforeAll(async () => {
		await seedDefaults();
		const read = await statusIdByKey('READ');
		alice = await createUser('periods-alice');
		const bob = await createUser('periods-bob');
		aliceBook = await addBook({ title: 'Alice paper book', ownerId: alice });
		audiobook = await addBook({ title: 'Alice audiobook', ownerId: alice });
		bobBook = await addBook({ title: 'Bob book', ownerId: bob });
		await db.update(books).set({ pageCount: 200 }).where(eq(books.id, aliceBook));
		await db.update(books).set({ absItemId: 'abs-1' }).where(eq(books.id, audiobook));
		await writePersonal(alice, aliceBook, { statusId: read, startReadingDate: '2026-03-01', completedDate: '2026-03-10' });
		await writePersonal(alice, audiobook, { statusId: read, startReadingDate: '2026-03-01', completedDate: '2026-03-02' });
		await writePersonal(bob, bobBook, { statusId: read, startReadingDate: '2026-03-01', completedDate: '2026-03-10' });
	});

	it("maps the viewer's own books to their days", async () => {
		const days = await getEstimatedReadingDays(alice, 2026, { skipAbsLinked: false });
		expect(days.get('2026-03-05')).toEqual([{ bookId: aliceBook, title: 'Alice paper book', pagesPerDay: 20, minutes: 30 }]);
		expect(days.get('2026-03-01')?.map((b) => b.bookId).sort()).toEqual([aliceBook, audiobook].sort());
		const all = [...days.values()].flat().map((b) => b.bookId);
		expect(all).not.toContain(bobBook);
	});

	it('leaves out books linked to Audiobookshelf when asked', async () => {
		const days = await getEstimatedReadingDays(alice, 2026, { skipAbsLinked: true });
		expect(days.get('2026-03-01')?.map((b) => b.bookId)).toEqual([aliceBook]);
	});
});

describe('toDay with stored formats', () => {
	it('reads a UTC-midnight timestamp as the calendar date it stores', () => {
		expect(toDay('2026-01-01T00:00:00.000Z')).toBe('2026-01-01');
		expect(toDay('2026-03-04 00:00:00.000 +00:00')).toBe('2026-03-04');
	});

	it('skips dates that do not exist', () => {
		expect(toDay('2026-13-01')).toBeNull();
		expect(toDay('2026-02-30')).toBeNull();
	});
});

describe('readingPeriod of a book still being read', () => {
	it('stops an old start after twice the expected reading time, at least 30 days', () => {
		const p = readingPeriod(row({ statusKey: 'CURRENT', pageCount: 300, startReadingDate: '2024-05-01' }), 50, '2026-06-30');
		expect(p).toMatchObject({ start: '2024-05-01', end: '2024-05-30' });
	});
});

describe('bulkStampedFinishes', () => {
	it('flags a finish date shared by four books without their own start', () => {
		const rows = [1, 2, 3, 4].map((id) => row({ bookId: id, completedDate: '2026-06-15' }));
		expect(bulkStampedFinishes(rows)).toEqual(new Set(['2026-06-15']));
	});

	it('counts a start on the finish day as no start, and leaves real periods out', () => {
		const rows = [
			row({ bookId: 1, completedDate: '2026-06-15' }),
			row({ bookId: 2, completedDate: '2026-06-15', startReadingDate: '2026-06-15' }),
			row({ bookId: 3, completedDate: '2026-06-15' }),
			row({ bookId: 4, completedDate: '2026-06-15', startReadingDate: '2026-06-01' })
		];
		expect(bulkStampedFinishes(rows).size).toBe(0);
		rows[3] = row({ bookId: 4, completedDate: '2026-06-15' });
		expect(bulkStampedFinishes(rows).has('2026-06-15')).toBe(true);
	});
});

describe('getEstimatedReadingDays skips', () => {
	let erin: number;
	let realPeriod: number;
	let ownCopy: number;

	beforeAll(async () => {
		await seedDefaults();
		const read = await statusIdByKey('READ');
		erin = await createUser('periods-erin');
		for (let i = 0; i < 4; i++) {
			const b = await addBook({ title: `Bulk ${i}`, ownerId: erin });
			await writePersonal(erin, b, { statusId: read, completedDate: '2026-06-15' });
		}
		realPeriod = await addBook({ title: 'Real period', ownerId: erin });
		await writePersonal(erin, realPeriod, { statusId: read, startReadingDate: '2026-06-01', completedDate: '2026-06-15' });

		const linked = await addBook({ title: 'Linked audiobook', ownerId: null });
		await db.update(books).set({ absItemId: 'abs-9', asin: 'B0TESTASIN' }).where(eq(books.id, linked));
		ownCopy = await addBook({ title: 'Own copy', ownerId: erin });
		await db.update(books).set({ asin: 'b0testasin' }).where(eq(books.id, ownCopy));
		await writePersonal(erin, ownCopy, { statusId: read, startReadingDate: '2026-05-01', completedDate: '2026-05-05' });
	});

	it('leaves out books whose finish date was stamped in bulk', async () => {
		const days = await getEstimatedReadingDays(erin, 2026, { skipAbsLinked: false });
		expect(days.get('2026-06-15')?.map((b) => b.bookId)).toEqual([realPeriod]);
	});

	it("leaves out the reader's own copy of an Audiobookshelf book when listening counts", async () => {
		expect((await getEstimatedReadingDays(erin, 2026, { skipAbsLinked: true })).has('2026-05-03')).toBe(false);
		expect((await getEstimatedReadingDays(erin, 2026, { skipAbsLinked: false })).get('2026-05-03')?.[0].bookId).toBe(ownCopy);
	});
});

describe('getHeatmapDataForSource with reading dates', () => {
	let carol: number;
	let paper: number;
	let ebook: number;
	let dave: number;

	beforeAll(async () => {
		await seedDefaults();
		const read = await statusIdByKey('READ');
		carol = await createUser('periods-carol');
		paper = await addBook({ title: 'Carol paper book', ownerId: carol });
		ebook = await addBook({ title: 'Carol ebook', ownerId: carol });
		await db.update(books).set({ pageCount: 200 }).where(eq(books.id, paper));
		await writePersonal(carol, paper, { statusId: read, startReadingDate: '2026-03-01', completedDate: '2026-03-10' });
		await db.insert(readingSessions).values({
			bookId: ebook,
			userId: carol,
			startedAt: '2026-03-05T12:00:00.000Z',
			endedAt: '2026-03-05T12:45:00.000Z',
			durationMinutes: 45
		});

		dave = await createUser('periods-dave');
		const epub = await addBook({ title: 'Dave epub', ownerId: dave });
		await db.update(books).set({ pageCount: 300 }).where(eq(books.id, epub));
		await writePersonal(dave, epub, { statusId: read, startReadingDate: '2026-03-01', completedDate: '2026-03-06' });
		for (const day of ['01', '03', '05']) {
			await db.insert(readingSessions).values({
				bookId: epub,
				userId: dave,
				startedAt: `2026-03-${day}T12:00:00.000Z`,
				endedAt: `2026-03-${day}T13:00:00.000Z`,
				durationMinutes: 60
			});
		}
	});

	it('fills the reading period with estimated days', async () => {
		const data = await getHeatmapDataForSource(2026, 'books', carol);
		const march = data.days.filter((d) => d.date >= '2026-03-01' && d.date <= '2026-03-10');
		expect(march).toHaveLength(10);
		const day = data.days.find((d) => d.date === '2026-03-02');
		expect(day).toMatchObject({ readingMinutes: 30, totalMinutes: 30, estimatedMinutes: 30, sessionCount: 0 });
		expect(day?.estimatedBooks?.[0].bookId).toBe(paper);
		expect(data.totalSessions).toBe(1);
		expect(data.estimatedDays).toBe(10);
	});

	it("adds the estimate to another book's measured minutes", async () => {
		const data = await getHeatmapDataForSource(2026, 'books', carol);
		expect(data.days.find((d) => d.date === '2026-03-05')).toMatchObject({ readingMinutes: 75, totalMinutes: 75, sessionCount: 1 });
	});

	it('gives no estimate to a book read in the reader during its period', async () => {
		const data = await getHeatmapDataForSource(2026, 'books', dave);
		expect(data.days.map((d) => d.date)).toEqual(['2026-03-01', '2026-03-03', '2026-03-05']);
		expect(data.estimatedDays).toBe(0);
		expect(data.totalMinutes).toBe(180);
	});

	it('adds no estimate to the listening view', async () => {
		const data = await getHeatmapDataForSource(2026, 'listening', carol);
		expect(data.days).toEqual([]);
		expect(data.estimatedDays ?? 0).toBe(0);
	});
});
