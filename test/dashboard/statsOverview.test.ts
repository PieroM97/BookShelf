import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, books } from '#lib/server/db/index.ts';
import { getStatsOverview } from '#lib/server/services/dashboardService.ts';
import { writePersonal } from '#lib/server/services/personalState.ts';
import { currentYearInAppTz } from '#lib/server/utils/appTime.ts';
import { seedDefaults, createUser, addBook, statusIdByKey, type StatusKey } from '../helpers/fixtures';

let reader: number;
const year = currentYearInAppTz();

/** A book in the reader's library, with its page count and the reader's own state */
async function book(opts: {
	pages: number | null;
	status: StatusKey | null;
	completed?: string;
	dnf?: string;
	rating?: number;
}) {
	const id = await addBook({ title: `Book ${Math.random()}`, ownerId: reader });
	await db.update(books).set({ pageCount: opts.pages }).where(eq(books.id, id));
	await writePersonal(reader, id, {
		statusId: opts.status ? await statusIdByKey(opts.status) : null,
		completedDate: opts.completed ?? null,
		dnfDate: opts.dnf ?? null,
		rating: opts.rating ?? null
	});
	return id;
}

const stats = () => getStatsOverview({ id: reader, role: 'member' });

beforeAll(async () => {
	await seedDefaults();
	reader = await createUser('stats-reader');
});

beforeEach(async () => {
	await db.delete(books);
});

describe('getStatsOverview periods', () => {
	it('counts books finished this year apart from all time', async () => {
		await book({ pages: 300, status: 'READ', completed: `${year}-01-01`, rating: 4 });
		await book({ pages: 500, status: 'READ', completed: `${year - 1}-06-15`, rating: 2 });

		const s = await stats();

		expect(s.year).toBe(year);
		expect(s.thisYear).toMatchObject({ booksRead: 1, pagesRead: 300, avgPagesPerBook: 300, avgRating: 4 });
		expect(s.allTime).toMatchObject({ booksRead: 2, pagesRead: 800, avgPagesPerBook: 400, avgRating: 3 });
	});

	it('keeps a book finished in a known year only in that year', async () => {
		await book({ pages: 200, status: 'READ', completed: String(year) });

		const s = await stats();

		expect(s.thisYear.booksRead).toBe(1);
		expect(s.thisYear.pagesRead).toBe(200);
	});

	it('averages pages over the books that have a page count', async () => {
		await book({ pages: 300, status: 'READ', completed: `${year}-02-01` });
		await book({ pages: null, status: 'READ', completed: `${year}-02-02` });

		const s = await stats();

		expect(s.allTime.booksRead).toBe(2);
		expect(s.allTime.avgPagesPerBook).toBe(300);
		expect(s.thisYear.avgPagesPerBook).toBe(300);
	});

	it('does not count a book that is not Done, even with a finish date', async () => {
		await book({ pages: 520, status: null, completed: `${year}-01-01`, rating: 5 });

		const s = await stats();

		expect(s.allTime).toMatchObject({ booksRead: 0, pagesRead: 0, avgPagesPerBook: 0 });
	});

	it('splits the DNF rate by the year a book was abandoned', async () => {
		await book({ pages: 100, status: 'READ', completed: `${year}-03-01` });
		await book({ pages: 100, status: 'DNF', dnf: `${year}-03-02` });
		await book({ pages: 100, status: 'DNF', dnf: `${year - 2}-03-02` });

		const s = await stats();

		expect(s.thisYear).toMatchObject({ dnfCount: 1, dnfRate: 50 });
		expect(s.allTime).toMatchObject({ dnfCount: 2, dnfRate: 67 });
	});
});
