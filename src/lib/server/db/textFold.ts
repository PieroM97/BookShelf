/**
 * Accent- and case-insensitive text matching.
 *
 * SQLite's LIKE ignores case for ASCII letters only, so "les miserables" missed "Les Misérables"
 * and "emile" missed "Émile". fold_text() is registered on the connection (db/index.ts); searches
 * compare fold_text(column) with a pattern folded the same way here.
 */
import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type BetterSqlite3 from 'better-sqlite3';

// Letters that Unicode decomposition leaves whole
const LETTERS: Record<string, string> = { œ: 'oe', æ: 'ae', ß: 'ss', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' };
const LETTERS_RE = /[œæßøłđðþı]/g;
const MARKS_RE = /\p{M}/gu;
const SINGLE_QUOTES_RE = /[‘’‚‛′ʼ]/g;
const DOUBLE_QUOTES_RE = /[“”„‟″]/g;
const ASCII_RE = /^[\x00-\x7F]*$/;

/** Lower case without accents: "L’Œuvre d’Émile" → "l'oeuvre d'emile" */
export function foldText(text: string): string {
	const lower = text.toLowerCase();
	if (ASCII_RE.test(lower)) return lower;
	return lower
		.normalize('NFKD')
		.replace(MARKS_RE, '')
		.replace(LETTERS_RE, (c) => LETTERS[c])
		.replace(SINGLE_QUOTES_RE, "'")
		.replace(DOUBLE_QUOTES_RE, '"');
}

/** Adds fold_text(value) to a connection; NULL stays NULL */
export function registerTextFold(conn: BetterSqlite3.Database): void {
	conn.function('fold_text', { deterministic: true }, (value: unknown) =>
		value === null || value === undefined ? null : foldText(String(value))
	);
}

/** The column contains the term, ignoring case and accents (% and _ in the term still act as LIKE wildcards) */
export function containsText(column: SQLWrapper, term: string): SQL {
	return sql`fold_text(${column}) LIKE ${'%' + foldText(term) + '%'}`;
}

/** The column does not contain the term, ignoring case and accents; a NULL column matches neither */
export function notContainsText(column: SQLWrapper, term: string): SQL {
	return sql`fold_text(${column}) NOT LIKE ${'%' + foldText(term) + '%'}`;
}
