/**
 * completedDate in yearly and monthly figures. Completed is a calendar date (2019-03-30), a legacy
 * timestamp, or a year alone (2019) when the day a book was finished is not known.
 * - As text '2019' sorts before '2019-01-01', so bounds on the year itself ('2019' .. '2020')
 *   keep it in its year, where '2019-01-01' .. '2020-01-01' would drop it.
 * - SQLite reads '2019' as a Julian day number: strftime('%m'|'%Y', '2019') gives a month and a
 *   year 4708 BC. A year-only value has no month, so it is left out of every per-month figure.
 */
import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';

/** The completed date falls in `year`, whether it holds a day or only the year */
export function completedInYear(column: SQLWrapper, year: number): SQL {
	return sql`(${column} >= ${String(year)} AND ${column} < ${String(year + 1)})`;
}

/** The month ('01'..'12') of a completed date; NULL for a year-only value */
export function completedMonth(column: SQLWrapper): SQL<string | null> {
	return sql<string | null>`(CASE WHEN length(${column}) >= 10 THEN strftime('%m', ${column}) END)`;
}

/** The year of a completed date, whether it holds a day or only the year */
export function completedYear(column: SQLWrapper): SQL<number> {
	return sql<number>`cast(substr(${column}, 1, 4) as integer)`;
}
