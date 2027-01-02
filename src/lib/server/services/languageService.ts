/**
 * Books by language. The stored values are grouped by normalizeLanguage, so 'it', 'ita' and
 * 'Italian' are one language on the Languages page and in the Books filter. The review list
 * proposes a language for books whose ebook file or ISBN says another one.
 */
import { db, books, userBooks } from '#lib/server/db/index.ts';
import { and, eq, inArray, isNotNull, ne, or, sql } from 'drizzle-orm';
import { isKnownLanguage, isbnAs13, languageFromIsbn, normalizeLanguage, NO_LANGUAGE } from '#lib/utils/languages.ts';
import { catalogEditableBookIds, type Viewer } from './libraryShareService';
import { readEbookLanguage } from './ebookLanguageService';

export interface LanguageCount {
	/** The stored name ('Italian'), or null for books with no language */
	language: string | null;
	bookCount: number;
}

/** The viewer's library, as the Books page shows it: their own shelf, or the public books with no viewer */
function libraryCond(userId: number | undefined) {
	return userId
		? inArray(books.id, db.select({ id: userBooks.bookId }).from(userBooks).where(eq(userBooks.userId, userId)))
		: eq(books.libraryType, 'public');
}

/** Each language of the viewer's library with its book count: most books first, then by name; no language last */
export async function getLanguageCounts(userId: number | undefined): Promise<LanguageCount[]> {
	const rows = await db
		.select({ value: books.language, count: sql<number>`count(*)` })
		.from(books)
		.where(libraryCond(userId))
		.groupBy(books.language);

	const counts = new Map<string | null, number>();
	for (const { value, count } of rows) {
		const language = normalizeLanguage(value);
		counts.set(language, (counts.get(language) ?? 0) + Number(count));
	}
	return [...counts]
		.map(([language, bookCount]) => ({ language, bookCount }))
		.sort((a, b) => {
			if ((a.language === null) !== (b.language === null)) return a.language === null ? 1 : -1;
			return b.bookCount - a.bookCount || (a.language ?? '').localeCompare(b.language ?? '');
		});
}

/**
 * The stored values the Books filter matches for a language ('Italian' → ['Italian', 'it', 'ita']).
 * NO_LANGUAGE matches null and blank values, so its list holds null and every blank value found.
 */
export async function storedLanguageValues(language: string): Promise<(string | null)[]> {
	const wanted = language === NO_LANGUAGE ? null : normalizeLanguage(language);
	const rows = await db.selectDistinct({ value: books.language }).from(books);
	return rows.map((r) => r.value).filter((value) => normalizeLanguage(value) === wanted);
}

export interface LanguageProposal {
	bookId: number;
	title: string;
	/** The stored language as the app names it; null when the book has none */
	current: string | null;
	/** The language to set: the file's when it states one, else the ISBN's */
	proposed: string;
	/** What the ebook file states, when it states a language the app knows */
	fileLanguage: string | null;
	/** The ISBN the guess comes from (the book's, else the file's) and its group's language */
	isbn: string | null;
	isbnLanguage: string | null;
}

/**
 * Books of the viewer's library they may edit whose stored language matches neither what their
 * ebook file states nor their ISBN's group. A book whose language matches either is left alone:
 * the person may have picked it, and the two sources can disagree (a wrong dc:language, an
 * English edition from an Italian publisher).
 */
export async function getLanguageProposals(viewer: Viewer): Promise<LanguageProposal[]> {
	if (!viewer) return [];
	const rows = await db
		.select({ id: books.id, title: books.title, language: books.language, isbn13: books.isbn13, isbn10: books.isbn10, ebookPath: books.ebookPath, ebookFormat: books.ebookFormat })
		.from(books)
		.where(and(libraryCond(viewer.id), or(and(isNotNull(books.ebookPath), ne(books.ebookPath, '')), isNotNull(books.isbn13), isNotNull(books.isbn10))))
		.orderBy(sql`${books.title} COLLATE NOCASE`);
	const editable = new Set(await catalogEditableBookIds(viewer, rows.map((r) => r.id)));

	const proposals: LanguageProposal[] = [];
	for (const book of rows) {
		if (!editable.has(book.id)) continue;
		const file = book.ebookPath ? await readEbookLanguage(book.ebookPath, book.ebookFormat) : null;
		const isbn = isbnAs13(book.isbn13) ?? isbnAs13(book.isbn10) ?? file?.isbn ?? null;
		const isbnLanguage = languageFromIsbn(isbn);
		const fileLanguage = file?.language ?? null;
		const proposed = fileLanguage ?? isbnLanguage;
		const current = normalizeLanguage(book.language);
		if (!proposed || (current !== null && (current === fileLanguage || current === isbnLanguage))) continue;
		proposals.push({ bookId: book.id, title: book.title, current, proposed, fileLanguage, isbn: isbnLanguage ? isbn : null, isbnLanguage });
	}
	return proposals;
}

/**
 * Sets the languages the person confirmed, on the books they may edit. Only languages the app
 * knows are written. Returns how many books changed.
 */
export async function applyLanguageChanges(viewer: Viewer, changes: { bookId: number; language: string }[]): Promise<number> {
	const wanted = new Map<number, string>();
	for (const { bookId, language } of changes) {
		const name = normalizeLanguage(language);
		if (Number.isInteger(bookId) && isKnownLanguage(name)) wanted.set(bookId, name);
	}
	const editable = await catalogEditableBookIds(viewer, [...wanted.keys()]);
	const now = new Date().toISOString();
	let changed = 0;
	for (const bookId of editable) {
		const result = await db.update(books).set({ language: wanted.get(bookId)!, updatedAt: now }).where(eq(books.id, bookId));
		changed += result.changes;
	}
	return changed;
}
