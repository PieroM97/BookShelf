/**
 * Hardcover library sync: which BookShelf book is which Hardcover book.
 *
 * Identifiers first (ISBN-13, ISBN-10 turned into its ISBN-13, ASIN), then title and author: a title
 * or an alternative title equal once case, accents and punctuation are ignored, and an author equal
 * by personNameKey. Anything short of one clear candidate is doubtful and waits in To match: a wrong
 * link would copy a status or a rating onto the wrong book in both apps.
 */

import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db';
import { authors, bookAuthors, books, statuses, userBooks } from '../db/schema';
import { personNameKey } from '#lib/utils/nameNormalization.ts';
import { reachableBookCond } from './libraryShareService';
import { normalizeAsin, normalizeIsbn } from './absMatch';
import { hcTitleKey } from './hardcoverSimilarClient';
import type { BsStatus } from './hardcoverSyncRules';
import type { HcLibraryEntry } from './hardcoverLibrary';

export interface BsBookRef {
	bookId: number;
	title: string;
	authors: string[];
	isbn13: string | null;
	isbn10: string | null;
	asin: string | null;
	/** the book is in the user's library (a user_books row) */
	inLibrary: boolean;
	status: BsStatus;
	rating: number | null;
	addedAt: string | null;
}

export type HcMatch =
	| { kind: 'link'; ref: BsBookRef; by: 'isbn' | 'asin' | 'title' | 'reach' }
	| { kind: 'doubtful'; candidates: number[] }
	| { kind: 'none' };

export function titleAuthorMatch(bs: { title: string; authors: string[] }, hc: { title: string; altTitles: string[]; authors: string[] }): 'confident' | 'doubtful' | 'none' {
	const bsKey = hcTitleKey(bs.title);
	if (!bsKey) return 'none';
	const hcKeys = [hc.title, ...hc.altTitles].map(hcTitleKey).filter(Boolean);
	if (hcKeys.length === 0) return 'none';

	const bsAuthors = new Set(bs.authors.map(personNameKey).filter(Boolean));
	const authorMatch = hc.authors.some((a) => bsAuthors.has(personNameKey(a)));
	const titleEqual = hcKeys.includes(bsKey);

	if (titleEqual && authorMatch) return 'confident';
	if (titleEqual) return 'doubtful';
	if (authorMatch && hcKeys.some((k) => k.startsWith(bsKey) || bsKey.startsWith(k))) return 'doubtful';
	return 'none';
}

/** Normalized identifier keys; an ISBN-10 gives the key of its ISBN-13, so both sides of one edition meet */
export function identifierKeys(b: { isbn13: string | null; isbn10: string | null; asin: string | null }): string[] {
	const keys: string[] = [];
	for (const raw of [b.isbn13, b.isbn10]) {
		const isbn = normalizeIsbn(raw);
		if (isbn && !keys.includes(`isbn:${isbn}`)) keys.push(`isbn:${isbn}`);
	}
	const asin = normalizeAsin(b.asin);
	if (asin) keys.push(`asin:${asin}`);
	return keys;
}

const STATUS_RANK: Record<string, number> = { READ: 0, DNF: 1, ON_HOLD: 2, CURRENT: 3, NEXT: 4, WISHLIST: 5, UNREAD: 6 };
const rankOf = (s: BsStatus) => (s === null ? 6 : (STATUS_RANK[s] ?? 6));

/** Several BookShelf copies of one Hardcover book: the rated one, then the most advanced status, then the oldest */
export function pickLinkedCopy(copies: BsBookRef[]): { linked: BsBookRef; others: BsBookRef[] } {
	const sorted = [...copies].sort((a, b) => {
		const rated = Number(b.rating !== null) - Number(a.rating !== null);
		if (rated !== 0) return rated;
		const rank = rankOf(a.status) - rankOf(b.status);
		if (rank !== 0) return rank;
		const added = (a.addedAt ?? '￿').localeCompare(b.addedAt ?? '￿');
		if (added !== 0) return added;
		return a.bookId - b.bookId;
	});
	return { linked: sorted[0], others: sorted.slice(1) };
}

/** The BookShelf book a Hardcover library entry is; refs = the user's library plus what they can reach */
export function matchHcEntry(entry: HcLibraryEntry, refs: BsBookRef[], linkedBookIds: Set<number>): HcMatch {
	const hcKeys = new Set<string>();
	const { isbn13, isbn10, asin } = entry.identifiers;
	for (const v of isbn13) identifierKeys({ isbn13: v, isbn10: null, asin: null }).forEach((k) => hcKeys.add(k));
	for (const v of isbn10) identifierKeys({ isbn13: null, isbn10: v, asin: null }).forEach((k) => hcKeys.add(k));
	for (const v of asin) identifierKeys({ isbn13: null, isbn10: null, asin: v }).forEach((k) => hcKeys.add(k));

	let by: 'isbn' | 'asin' | 'title' = 'isbn';
	let candidates: BsBookRef[] = [];
	if (hcKeys.size > 0) {
		const hits = refs.filter((r) => identifierKeys(r).some((k) => hcKeys.has(k)));
		if (hits.length > 0) {
			candidates = hits;
			by = hits.some((r) => identifierKeys(r).some((k) => k.startsWith('isbn:') && hcKeys.has(k))) ? 'isbn' : 'asin';
		}
	}
	if (candidates.length === 0) {
		candidates = refs.filter((r) => titleAuthorMatch(r, entry) === 'confident');
		by = 'title';
	}
	if (candidates.length === 0) return { kind: 'none' };

	// A copy already in the library wins over one the user only reaches
	const inLibrary = candidates.filter((r) => r.inLibrary);
	const pool = inLibrary.length > 0 ? inLibrary : candidates;
	if (pool.length > 1 || linkedBookIds.has(pool[0].bookId)) {
		return { kind: 'doubtful', candidates: pool.map((r) => r.bookId) };
	}
	const ref = pool[0];
	return { kind: 'link', ref, by: ref.inLibrary ? by : 'reach' };
}

type RefRow = { bookId: number; title: string; isbn13: string | null; isbn10: string | null; asin: string | null; statusKey: string | null; rating: number | null; addedAt: string | null; inLibrary: number };

async function withAuthors(rows: RefRow[]): Promise<BsBookRef[]> {
	const byBook = new Map<number, string[]>();
	const ids = rows.map((r) => r.bookId);
	for (let i = 0; i < ids.length; i += 500) {
		const chunk = ids.slice(i, i + 500);
		const found = await db
			.select({ bookId: bookAuthors.bookId, name: authors.name, role: bookAuthors.role })
			.from(bookAuthors)
			.innerJoin(authors, eq(authors.id, bookAuthors.authorId))
			.where(inArray(bookAuthors.bookId, chunk))
			.orderBy(bookAuthors.bookId, bookAuthors.id);
		for (const a of found) {
			// Translators, editors and illustrators are not who a title is matched by
			if (a.role && a.role !== 'Author' && a.role !== 'Co-Author') continue;
			const list = byBook.get(a.bookId) ?? [];
			if (!list.includes(a.name)) list.push(a.name);
			byBook.set(a.bookId, list);
		}
	}
	return rows.map((r) => ({
		bookId: r.bookId,
		title: r.title,
		authors: byBook.get(r.bookId) ?? [],
		isbn13: r.isbn13,
		isbn10: r.isbn10,
		asin: r.asin,
		inLibrary: !!r.inLibrary,
		status: (r.statusKey as BsStatus) ?? null,
		rating: r.rating,
		addedAt: r.addedAt
	}));
}

/** The user's library: their user_books rows with book fields and status key */
export async function loadLibraryRefs(userId: number): Promise<BsBookRef[]> {
	const rows = await db
		.select({
			bookId: books.id,
			title: books.title,
			isbn13: books.isbn13,
			isbn10: books.isbn10,
			asin: books.asin,
			statusKey: statuses.key,
			rating: userBooks.rating,
			addedAt: userBooks.addedAt,
			inLibrary: sql<number>`1`
		})
		.from(userBooks)
		.innerJoin(books, eq(books.id, userBooks.bookId))
		.leftJoin(statuses, eq(statuses.id, userBooks.statusId))
		.where(eq(userBooks.userId, userId));
	return withAuthors(rows);
}

/**
 * Every book the user can reach (ownerless, public, their own, shared with them, in their library),
 * role-blind: an admin's sync matches what they would reach as a member, not the whole server.
 */
export async function loadReachableRefs(userId: number): Promise<BsBookRef[]> {
	const rows = await db
		.select({
			bookId: books.id,
			title: books.title,
			isbn13: books.isbn13,
			isbn10: books.isbn10,
			asin: books.asin,
			statusKey: statuses.key,
			rating: userBooks.rating,
			addedAt: userBooks.addedAt,
			inLibrary: sql<number>`CASE WHEN ${userBooks.id} IS NULL THEN 0 ELSE 1 END`
		})
		.from(books)
		.leftJoin(userBooks, and(eq(userBooks.bookId, books.id), eq(userBooks.userId, userId)))
		.leftJoin(statuses, eq(statuses.id, userBooks.statusId))
		.where(reachableBookCond({ id: userId, role: 'member' }, 'books'));
	return withAuthors(rows);
}
