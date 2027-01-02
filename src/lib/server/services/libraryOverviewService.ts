/**
 * The home page's overviews of the viewer's library (the books in their user_books): where the
 * authors come from (map) and when the books were first published (timeline).
 */
import { eq } from 'drizzle-orm';
import { db, books, authors, bookAuthors, userBooks } from '#lib/server/db/index.ts';
import { getBooksCardData } from './bookService';
import type { StripBook } from '#lib/types/index.ts';

/** Roles that do not make someone an author of the book for the map (AUTHOR_ROLES ids, lower case) */
const NOT_AUTHOR_ROLES = new Set(['translator', 'illustrator', 'editor', 'foreword by', 'afterword by']);
const TITLES_PER_YEAR = 3;
/** Books in the row under the map; the rest are on the country's page */
export const COUNTRY_ROW_LIMIT = 10;

export interface AuthorCountries {
	/** Most books first, then by code */
	countries: { code: string; count: number }[];
	/** Books none of whose authors has a country */
	withoutCountry: number;
	/** Authors of these books without a country that the background lookup has never tried */
	pendingAuthors: number;
}

export interface PublicationYears {
	/** Oldest first; titles: up to three, alphabetical */
	years: { year: number; count: number; titles: string[] }[];
	withoutYear: number;
}

/** The year of the work's first publication (Released), else the edition's year */
export function bookYear(releaseDate: string | null, publishYear: number | null): number | null {
	const released = releaseDate ? /^(\d{4})/.exec(releaseDate) : null;
	if (released) return parseInt(released[1], 10);
	return publishYear && publishYear > 0 ? publishYear : null;
}

interface AuthorOfBook {
	bookId: number;
	authorId: number;
	name: string;
	countryCode: string | null;
	countryLookupStatus: string | null;
}

const authorOfBookColumns = {
	authorId: authors.id,
	name: authors.name,
	countryCode: authors.countryCode,
	countryLookupStatus: authors.countryLookupStatus
};

/**
 * The viewer's books and, for each, the authors the map counts: its links (translators and the
 * like aside); the legacy single author only for a book without links
 */
async function libraryAuthors(userId: number): Promise<{
	libraryBooks: { bookId: number; title: string }[];
	authorsByBook: Map<number, AuthorOfBook[]>;
}> {
	const inLibrary = eq(userBooks.userId, userId);
	const [libraryBooks, links, legacy] = await Promise.all([
		db.select({ bookId: userBooks.bookId, title: books.title }).from(userBooks).innerJoin(books, eq(books.id, userBooks.bookId)).where(inLibrary),
		db
			.select({ bookId: bookAuthors.bookId, role: bookAuthors.role, ...authorOfBookColumns })
			.from(userBooks)
			.innerJoin(bookAuthors, eq(bookAuthors.bookId, userBooks.bookId))
			.innerJoin(authors, eq(authors.id, bookAuthors.authorId))
			.where(inLibrary),
		db
			.select({ bookId: books.id, ...authorOfBookColumns })
			.from(userBooks)
			.innerJoin(books, eq(books.id, userBooks.bookId))
			.innerJoin(authors, eq(authors.id, books.authorId))
			.where(inLibrary)
	]);

	const authorsByBook = new Map<number, AuthorOfBook[]>();
	const linkedBooks = new Set(links.map((l) => l.bookId));
	for (const link of links) {
		if (NOT_AUTHOR_ROLES.has((link.role ?? 'author').trim().toLowerCase())) continue;
		const list = authorsByBook.get(link.bookId);
		if (list) list.push(link);
		else authorsByBook.set(link.bookId, [link]);
	}
	for (const row of legacy) {
		if (!linkedBooks.has(row.bookId)) authorsByBook.set(row.bookId, [row]);
	}
	return { libraryBooks, authorsByBook };
}

export async function getAuthorCountries(userId: number): Promise<AuthorCountries> {
	const { libraryBooks, authorsByBook } = await libraryAuthors(userId);

	const counts = new Map<string, number>();
	const pending = new Set<number>();
	let withoutCountry = 0;
	for (const { bookId } of libraryBooks) {
		const bookAuthorsList = authorsByBook.get(bookId) ?? [];
		const codes = new Set(bookAuthorsList.map((a) => a.countryCode).filter((c): c is string => !!c));
		if (codes.size === 0) withoutCountry++;
		for (const code of codes) counts.set(code, (counts.get(code) ?? 0) + 1);
		for (const a of bookAuthorsList) {
			// Failed lookups are retried, but offline they fail for ever: only never-tried ones are "being looked up"
			if (!a.countryCode && a.countryLookupStatus === null) pending.add(a.authorId);
		}
	}

	const countries = [...counts]
		.map(([code, count]) => ({ code, count }))
		.sort((x, y) => y.count - x.count || x.code.localeCompare(y.code));
	return { countries, withoutCountry, pendingAuthors: pending.size };
}

function surname(name: string): string {
	return name.trim().split(/\s+/).at(-1) ?? '';
}

interface CountryBook {
	bookId: number;
	/** The book's author from the country: the one whose surname sorts first when there are several */
	authorName: string;
}

/**
 * The viewer's books the map counts for a country (ISO code, any case), by the surname of their
 * author from it, then title
 */
async function countryBooks(userId: number, code: string): Promise<CountryBook[]> {
	const country = code.trim().toUpperCase();
	const { libraryBooks, authorsByBook } = await libraryAuthors(userId);

	const found: { bookId: number; authorName: string; surname: string; title: string }[] = [];
	for (const { bookId, title } of libraryBooks) {
		const [first] = (authorsByBook.get(bookId) ?? [])
			.filter((a) => a.countryCode === country)
			.map((a) => ({ name: a.name, surname: surname(a.name) }))
			.sort((x, y) => x.surname.localeCompare(y.surname) || x.name.localeCompare(y.name));
		if (first) found.push({ bookId, authorName: first.name, surname: first.surname, title });
	}
	return found
		.sort((x, y) => x.surname.localeCompare(y.surname) || x.title.localeCompare(y.title) || x.bookId - y.bookId)
		.map(({ bookId, authorName }) => ({ bookId, authorName }));
}

/** The ids of the country's books, in the row's order */
export async function getBooksByAuthorCountry(userId: number, code: string): Promise<number[]> {
	return (await countryBooks(userId, code)).map((b) => b.bookId);
}

/** Cards for some of the country's books, named by their author from it (the card's own is the main author) */
async function cardsNamedByCountry(list: CountryBook[], userId: number) {
	const cards = await getBooksCardData(
		list.map((b) => b.bookId),
		userId
	);
	const names = new Map(list.map((b) => [b.bookId, b.authorName]));
	return cards.map((card) => ({ ...card, authorName: names.get(card.id) ?? card.authorName }));
}

/** Every book of the country as book cards, for the country's page */
export async function getCountryBookCards(userId: number, code: string) {
	return cardsNamedByCountry(await countryBooks(userId, code), userId);
}

/** The row under the map: the country's first books and how many there are */
export async function getAuthorCountryRow(
	userId: number,
	code: string,
	limit: number = COUNTRY_ROW_LIMIT
): Promise<{ total: number; books: StripBook[] }> {
	const list = await countryBooks(userId, code);
	const cards = await cardsNamedByCountry(list.slice(0, limit), userId);
	return {
		total: list.length,
		// Read books are not dimmed: every book here answers "what do I have from this country"
		books: cards.map((b) => ({
			id: b.id,
			title: b.title,
			coverImageUrl: b.coverImageUrl ?? b.originalCoverUrl ?? null,
			authorName: b.authorName,
			status: b.status,
			isDone: false
		}))
	};
}

export async function getPublicationYears(userId: number): Promise<PublicationYears> {
	const rows = await db
		.select({ title: books.title, releaseDate: books.releaseDate, publishYear: books.publishYear })
		.from(userBooks)
		.innerJoin(books, eq(books.id, userBooks.bookId))
		.where(eq(userBooks.userId, userId));

	const byYear = new Map<number, string[]>();
	let withoutYear = 0;
	for (const row of rows) {
		const year = bookYear(row.releaseDate, row.publishYear);
		if (year === null) {
			withoutYear++;
			continue;
		}
		const titles = byYear.get(year);
		if (titles) titles.push(row.title);
		else byYear.set(year, [row.title]);
	}

	const years = [...byYear]
		.sort(([a], [b]) => a - b)
		.map(([year, titles]) => ({
			year,
			count: titles.length,
			titles: titles.sort((a, b) => a.localeCompare(b)).slice(0, TITLES_PER_YEAR)
		}));
	return { years, withoutYear };
}
