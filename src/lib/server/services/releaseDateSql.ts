/**
 * books.releaseDate for range comparisons. Released may be a year or a year-month (a work's first
 * publication is often known only that far); as text, '1862' sorts before '1862-01-01', so a
 * lower bound on the same year would drop it. Here a partial date counts from its first day,
 * as padReleaseDate does in code.
 */
import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { books } from '#lib/server/db/schema.ts';

/** A partial date column (year, year-month or day) for range comparisons, counted from its first day */
export function partialDateFromFirstDay(column: SQLWrapper): SQL<string | null> {
	return sql<string | null>`(CASE length(${column})
	WHEN 4 THEN ${column} || '-01-01'
	WHEN 7 THEN ${column} || '-01'
	ELSE ${column} END)`;
}

export const releaseDateFromFirstDay: SQL<string | null> = partialDateFromFirstDay(books.releaseDate);
