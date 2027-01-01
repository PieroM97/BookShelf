/**
 * books.releaseDate for range comparisons. Released may be a year or a year-month (a work's first
 * publication is often known only that far); as text, '1862' sorts before '1862-01-01', so a
 * lower bound on the same year would drop it. Here a partial date counts from its first day,
 * as padReleaseDate does in code.
 */
import { sql, type SQL } from 'drizzle-orm';
import { books } from '#lib/server/db/schema.ts';

export const releaseDateFromFirstDay: SQL<string | null> = sql<string | null>`(CASE length(${books.releaseDate})
	WHEN 4 THEN ${books.releaseDate} || '-01-01'
	WHEN 7 THEN ${books.releaseDate} || '-01'
	ELSE ${books.releaseDate} END)`;
