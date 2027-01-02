/**
 * Reading periods (2.79.0): the viewer's own start / finish dates turned into estimated reading
 * days for the Stats heatmap, so books read on paper or elsewhere show up without reader sessions.
 * A finish-only book gets its start estimated from its pages and the reader's usual pace.
 * Nothing is stored: the heatmap computes this on every load.
 */
import { db, books, userBooks, statuses, readingSessions } from '#lib/server/db/index.ts';
import { and, eq, isNotNull, or } from 'drizzle-orm';
import { addDays, dateInAppTz, isDateOnlyString } from '#lib/server/utils/appTime.ts';
import { normalizeAsin, normalizeIsbn } from './absMatch';

/** Pages a day when the reader has no fully dated book to learn their pace from */
export const FALLBACK_PACE = 30;
/** Estimated reading time of one page */
export const MINUTES_PER_PAGE = 1.5;
/** Estimated time a day for a book without a page count */
export const UNKNOWN_PAGES_MINUTES = 20;
/** Length assumed for a book without a page count when its start must be estimated */
export const UNKNOWN_PAGES_LENGTH = 300;
/** A book still being read stops counting after twice its expected time, and never before this */
export const OPEN_PERIOD_MIN_DAYS = 30;
/** This many books finished on one day with no start of their own were marked Done in bulk */
export const BULK_FINISH_MIN = 4;

export interface PeriodRow {
	bookId: number;
	title: string;
	pageCount: number | null;
	absItemId: string | null;
	statusKey: string | null;
	startReadingDate: string | null;
	completedDate: string | null;
	dnfDate: string | null;
	dnfPage: number | null;
	dnfPercent: number | null;
}

export interface ReadingPeriod {
	bookId: number;
	title: string;
	start: string;
	end: string;
	pages: number | null;
}

export interface EstimatedBook {
	bookId: number;
	title: string;
	pagesPerDay: number | null;
	minutes: number;
}

// A calendar date stored as a UTC-midnight timestamp (legacy rows), as in utils/date.ts
const UTC_MIDNIGHT = /^(\d{4}-\d{2}-\d{2})[T ]00:00:00(?:\.0+)?\s*(?:Z|[+-]00:?00)$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}[T ]/;

/** The YYYY-MM-DD when that day exists on the calendar (no 2026-13-01, no 2026-02-30) */
function realDay(day: string): string | null {
	const [y, m, d] = day.split('-').map(Number);
	const utc = new Date(Date.UTC(y, m - 1, d));
	return utc.getUTCFullYear() === y && utc.getUTCMonth() === m - 1 && utc.getUTCDate() === d ? day : null;
}

/**
 * The day a stored date names, or null when it has no real day (year-only, month-only, empty,
 * impossible). Calendar dates stay as written; other timestamps give their app-timezone day.
 */
export function toDay(value: string | null): string | null {
	if (!value) return null;
	if (isDateOnlyString(value)) return realDay(value);
	const midnight = value.match(UTC_MIDNIGHT);
	if (midnight) return realDay(midnight[1]);
	if (!TIMESTAMP.test(value)) return null;
	const ms = Date.parse(value.replace(' ', 'T').replace(/\s+(?=[+-]\d)/, ''));
	return Number.isNaN(ms) ? null : dateInAppTz(ms);
}

/** Days from start to end, both included */
function daysInclusive(start: string, end: string): number {
	return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1;
}

const positive = (n: number | null): number | null => (n !== null && n > 0 ? n : null);

/** Median pages a day over the books with a start, a finish and a page count */
export function readingPace(rows: PeriodRow[]): number {
	const paces: number[] = [];
	for (const row of rows) {
		const start = toDay(row.startReadingDate);
		const end = toDay(row.completedDate);
		const pages = positive(row.pageCount);
		if (!start || !end || !pages || end < start) continue;
		paces.push(pages / daysInclusive(start, end));
	}
	if (paces.length === 0) return FALLBACK_PACE;
	paces.sort((a, b) => a - b);
	const mid = Math.floor(paces.length / 2);
	return paces.length % 2 ? paces[mid] : (paces[mid - 1] + paces[mid]) / 2;
}

/** Pages an abandoned book got through: the DNF page, else its share of the book, else the book */
function dnfPages(row: PeriodRow): number | null {
	const pages = positive(row.pageCount);
	if (positive(row.dnfPage)) return row.dnfPage;
	if (pages && positive(row.dnfPercent)) return Math.max(1, Math.round((pages * (row.dnfPercent as number)) / 100));
	return pages;
}

/**
 * The days a book was being read, or null when its dates don't say. Finished → start to finish
 * (start estimated from pages / pace when missing); being read → start to today; abandoned →
 * start to the DNF date. Never past today.
 */
export function readingPeriod(row: PeriodRow, pace: number, today: string): ReadingPeriod | null {
	let start = toDay(row.startReadingDate);
	const finish = toDay(row.completedDate);
	let pages = positive(row.pageCount);
	let end: string | null = null;

	if (finish) end = finish;
	else if (start && row.statusKey === 'CURRENT') {
		// A stale start (a re-read keeps the first one) must not fill every day since
		const expected = Math.ceil((pages ?? UNKNOWN_PAGES_LENGTH) / pace);
		const cap = addDays(start, Math.max(OPEN_PERIOD_MIN_DAYS, 2 * expected) - 1);
		end = cap < today ? cap : today;
	}
	else if (start && row.statusKey === 'DNF') {
		end = toDay(row.dnfDate);
		pages = dnfPages(row);
	}
	if (!end) return null;

	if (!start) {
		const days = Math.max(1, Math.ceil((pages ?? UNKNOWN_PAGES_LENGTH) / pace));
		start = addDays(end, -(days - 1));
	}
	if (start > today) return null;
	if (end < start) start = end;
	if (end > today) end = today;

	return { bookId: row.bookId, title: row.title, start, end, pages };
}

/**
 * Finish dates stamped on many books at once (marked Done in bulk): BULK_FINISH_MIN or more books
 * finished that day with no start of their own, or a start on the finish day. Those finishes say
 * when the books were marked, not when they were read.
 */
export function bulkStampedFinishes(rows: PeriodRow[]): Set<string> {
	const counts = new Map<string, number>();
	for (const row of rows) {
		const finish = toDay(row.completedDate);
		const start = toDay(row.startReadingDate);
		if (finish && (!start || start === finish)) counts.set(finish, (counts.get(finish) ?? 0) + 1);
	}
	return new Set([...counts].filter(([, n]) => n >= BULK_FINISH_MIN).map(([day]) => day));
}

/**
 * Each period's pages spread evenly over all its days, listed for the days that fall in the
 * year (and not after today). Keyed by YYYY-MM-DD.
 */
export function spreadPeriods(periods: ReadingPeriod[], year: number, today: string): Map<string, EstimatedBook[]> {
	const days = new Map<string, EstimatedBook[]>();
	const yearStart = `${year}-01-01`;
	const yearEnd = `${year}-12-31` < today ? `${year}-12-31` : today;

	for (const p of periods) {
		const perDay = p.pages ? p.pages / daysInclusive(p.start, p.end) : null;
		const entry: EstimatedBook = {
			bookId: p.bookId,
			title: p.title,
			pagesPerDay: perDay === null ? null : Math.max(1, Math.round(perDay)),
			minutes: perDay === null ? UNKNOWN_PAGES_MINUTES : Math.max(1, Math.round(perDay * MINUTES_PER_PAGE))
		};
		const from = p.start > yearStart ? p.start : yearStart;
		const to = p.end < yearEnd ? p.end : yearEnd;
		for (let day = from; day <= to; day = addDays(day, 1)) {
			const list = days.get(day);
			if (list) list.push({ ...entry });
			else days.set(day, [{ ...entry }]);
		}
	}
	return days;
}

/** Normalized ASINs and ISBNs of the books linked to Audiobookshelf */
async function absLinkedIdents(): Promise<Set<string>> {
	const linked = await db.select({ asin: books.asin, isbn13: books.isbn13, isbn10: books.isbn10 }).from(books).where(isNotNull(books.absItemId));
	const idents = new Set<string>();
	for (const b of linked) {
		for (const id of [normalizeAsin(b.asin), normalizeIsbn(b.isbn13), normalizeIsbn(b.isbn10)]) if (id) idents.add(id);
	}
	return idents;
}

/**
 * The viewer's estimated reading days for a year, from their own reading dates only. Left out:
 * books read in BookShelf's reader during their period (their sessions are measured), finish dates
 * stamped in bulk, and with skipAbsLinked books linked to Audiobookshelf or the reader's own copies
 * of them (the ABS sync writes listening dates there), whose listening is counted as measured.
 */
export async function getEstimatedReadingDays(
	userId: number,
	year: number,
	opts: { skipAbsLinked: boolean },
	today: string = dateInAppTz(Date.now())
): Promise<Map<string, EstimatedBook[]>> {
	const rows: Array<PeriodRow & { asin: string | null; isbn13: string | null; isbn10: string | null }> = await db
		.select({
			bookId: books.id,
			title: books.title,
			pageCount: books.pageCount,
			absItemId: books.absItemId,
			statusKey: statuses.key,
			startReadingDate: userBooks.startReadingDate,
			completedDate: userBooks.completedDate,
			dnfDate: userBooks.dnfDate,
			dnfPage: userBooks.dnfPage,
			dnfPercent: userBooks.dnfPercent,
			asin: books.asin,
			isbn13: books.isbn13,
			isbn10: books.isbn10
		})
		.from(userBooks)
		.innerJoin(books, eq(books.id, userBooks.bookId))
		.leftJoin(statuses, eq(statuses.id, userBooks.statusId))
		.where(and(eq(userBooks.userId, userId), or(isNotNull(userBooks.startReadingDate), isNotNull(userBooks.completedDate))));

	const sessionDays = new Map<number, string[]>();
	for (const s of await db.select({ bookId: readingSessions.bookId, startedAt: readingSessions.startedAt }).from(readingSessions).where(eq(readingSessions.userId, userId))) {
		const list = sessionDays.get(s.bookId) ?? [];
		list.push(dateInAppTz(s.startedAt));
		sessionDays.set(s.bookId, list);
	}
	const absIdents = opts.skipAbsLinked ? await absLinkedIdents() : new Set<string>();
	const bulk = bulkStampedFinishes(rows);
	const pace = readingPace(rows);
	const periods: ReadingPeriod[] = [];
	for (const row of rows) {
		if (opts.skipAbsLinked && row.absItemId) continue;
		if ([normalizeAsin(row.asin), normalizeIsbn(row.isbn13), normalizeIsbn(row.isbn10)].some((id) => id && absIdents.has(id))) continue;
		const finish = toDay(row.completedDate);
		const start = toDay(row.startReadingDate);
		if (finish && bulk.has(finish) && (!start || start === finish)) continue;
		const period = readingPeriod(row, pace, today);
		if (!period) continue;
		if (sessionDays.get(row.bookId)?.some((day) => day >= period.start && day <= period.end)) continue;
		periods.push(period);
	}
	return spreadPeriods(periods, year, today);
}
