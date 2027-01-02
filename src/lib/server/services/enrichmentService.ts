/**
 * Background enrichment: authors without a photo get their Wikipedia photo, books with an empty
 * Released get the work's first publication (Wikidata / Open Library), authors without a country
 * get their citizenship (Wikipedia → Wikidata) for the home map.
 *
 * Each tick takes a small batch of rows never tried, or whose last try failed more than a day
 * ago; a status per row keeps found / no_match rows from being asked again. Values are only ever
 * written into empty fields, re-checked in the UPDATE itself, so nothing typed by a user is
 * overwritten. Covers every way rows arrive (manual add, imports, Audiobookshelf, bookdrop) and
 * the library that was there before. Adding a book never waits on it.
 */
import { and, asc, desc, eq, inArray, isNull, lt, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { db, authors, books, bookAuthors } from '#lib/server/db/index.ts';
import { findAuthorPhoto } from '#lib/server/services/authorPhotoService.ts';
import { findFirstPublished } from '#lib/server/services/firstPublishedService.ts';
import { findAuthorCountry } from '#lib/server/services/authorCountryService.ts';
import { downloadPhoto } from '#lib/server/services/photoStore.ts';
import type { LookupResult } from '#lib/server/services/lookupResult.ts';
import { createLogger } from './loggerService';

const log = createLogger('enrichment');

export const AUTHORS_PER_RUN = 10;
export const BOOKS_PER_RUN = 5;
export const COUNTRIES_PER_RUN = 10;
export const TICK_MS = 60_000;
export const FAILED_RETRY_MS = 24 * 60 * 60 * 1000;
/** Between two rows of a run: Wikidata throttles bursts */
const ROW_PAUSE_MS = 2_000;
const NUDGE_DELAY_MS = 5_000;

type LookupStatus = LookupResult<unknown>['status'];

export interface EnrichmentRunCounts {
	authors: number;
	books: number;
	countries: number;
}

export interface EnrichmentRunOptions {
	now?: Date;
	pauseMs?: number;
}

// ============================================
// In-process state (survives dev HMR via globalThis)
// ============================================

interface EnrichmentState {
	started: boolean;
	active: Promise<EnrichmentRunCounts> | null;
	nudge: ReturnType<typeof setTimeout> | null;
}

const STATE_KEY = Symbol.for('bookshelf.enrichment');
const SCHEDULER_KEY = Symbol.for('bookshelf.enrichmentScheduler');
type EnrichmentGlobal = typeof globalThis & {
	[STATE_KEY]?: EnrichmentState;
	[SCHEDULER_KEY]?: ReturnType<typeof setInterval>;
};

function state(): EnrichmentState {
	const g = globalThis as EnrichmentGlobal;
	g[STATE_KEY] ??= { started: false, active: null, nudge: null };
	return g[STATE_KEY];
}

const sleep = (ms: number) => (ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : Promise.resolve());

function describe(err: unknown): string {
	return err instanceof Error ? err.message : String(err);
}

const emptyText = (column: typeof authors.photoUrl | typeof authors.countryCode | typeof books.releaseDate) =>
	or(isNull(column), eq(column, ''));

// ============================================
// Authors
// ============================================

async function setAuthorStatus(id: number, status: LookupStatus, at: string): Promise<void> {
	await db.update(authors).set({ photoLookupStatus: status, photoLookupAt: at }).where(eq(authors.id, id));
}

/** One author; returns the lookup status so the run can stop on a failing source */
async function enrichAuthor(author: { id: number; name: string }, at: string): Promise<LookupStatus> {
	let result: LookupResult<{ imageUrl: string; wikipediaUrl: string }>;
	try {
		result = await findAuthorPhoto(author.name);
	} catch (err) {
		result = { status: 'failed', error: describe(err) };
	}
	if (result.status !== 'found') {
		if (result.status === 'failed') log.warn('Wikipedia photo lookup failed', { authorId: author.id, error: result.error });
		await setAuthorStatus(author.id, result.status, at);
		return result.status;
	}

	// A photo set while the lookup ran wins; do not even download
	const [current] = await db.select({ photoUrl: authors.photoUrl }).from(authors).where(eq(authors.id, author.id));
	if (!current || current.photoUrl) {
		if (current) await setAuthorStatus(author.id, 'found', at);
		return 'found';
	}

	let photoPath: string;
	try {
		photoPath = await downloadPhoto(result.value.imageUrl, 'author', author.id);
	} catch (err) {
		log.warn('Wikipedia photo download failed', { authorId: author.id, error: describe(err) });
		await setAuthorStatus(author.id, 'failed', at);
		return 'failed';
	}

	await db
		.update(authors)
		.set({ photoUrl: photoPath, updatedAt: at })
		.where(and(eq(authors.id, author.id), emptyText(authors.photoUrl)));
	await setAuthorStatus(author.id, 'found', at);
	await db
		.update(authors)
		.set({ wikipediaUrl: result.value.wikipediaUrl })
		.where(and(eq(authors.id, author.id), or(isNull(authors.wikipediaUrl), eq(authors.wikipediaUrl, ''))));
	return 'found';
}

async function authorCandidates(now: Date) {
	const retryBefore = new Date(now.getTime() - FAILED_RETRY_MS).toISOString();
	return db
		.select({ id: authors.id, name: authors.name })
		.from(authors)
		.where(
			and(
				emptyText(authors.photoUrl),
				or(isNull(authors.photoLookupStatus), and(eq(authors.photoLookupStatus, 'failed'), lt(authors.photoLookupAt, retryBefore)))
			)
		)
		.orderBy(asc(authors.id))
		.limit(AUTHORS_PER_RUN);
}

// ============================================
// Books
// ============================================

async function setBookStatus(id: number, status: LookupStatus, at: string): Promise<void> {
	await db.update(books).set({ firstPublishedStatus: status, firstPublishedAt: at }).where(eq(books.id, id));
}

async function enrichBook(book: BookLookupInput, at: string): Promise<LookupStatus> {
	let result: LookupResult<string>;
	try {
		result = await findFirstPublished(book.title, book.authorNames, book.language);
	} catch (err) {
		result = { status: 'failed', error: describe(err) };
	}
	if (result.status === 'failed') log.warn('First publication lookup failed', { bookId: book.id, error: result.error });
	await setBookStatus(book.id, result.status, at);
	if (result.status === 'found') {
		await db
			.update(books)
			.set({ releaseDate: result.value, updatedAt: at })
			.where(and(eq(books.id, book.id), emptyText(books.releaseDate)));
	}
	return result.status;
}

const legacyAuthor = alias(authors, 'legacy_author');

const bookLookupColumns = { id: books.id, title: books.title, language: books.language, legacyAuthorName: legacyAuthor.name };

interface BookLookupInput {
	id: number;
	title: string;
	language: string | null;
	authorNames: string[];
}

/** Title, language and author names (primary first; the legacy single author when there are none) */
async function withAuthorNames(rows: { id: number; title: string; language: string | null; legacyAuthorName: string | null }[]): Promise<BookLookupInput[]> {
	if (rows.length === 0) return [];

	const links = await db
		.select({ bookId: bookAuthors.bookId, name: authors.name })
		.from(bookAuthors)
		.innerJoin(authors, eq(bookAuthors.authorId, authors.id))
		.where(inArray(bookAuthors.bookId, rows.map((r) => r.id)))
		.orderBy(desc(bookAuthors.isPrimary), asc(bookAuthors.displayOrder), asc(bookAuthors.id));

	return rows.map((r) => {
		const names = links.filter((l) => l.bookId === r.id).map((l) => l.name);
		if (names.length === 0 && r.legacyAuthorName) names.push(r.legacyAuthorName);
		return { id: r.id, title: r.title, language: r.language, authorNames: names };
	});
}

async function bookCandidates(now: Date): Promise<BookLookupInput[]> {
	const retryBefore = new Date(now.getTime() - FAILED_RETRY_MS).toISOString();
	const rows = await db
		.select(bookLookupColumns)
		.from(books)
		.leftJoin(legacyAuthor, eq(books.authorId, legacyAuthor.id))
		.where(
			and(
				emptyText(books.releaseDate),
				or(isNull(books.firstPublishedStatus), and(eq(books.firstPublishedStatus, 'failed'), lt(books.firstPublishedAt, retryBefore)))
			)
		)
		.orderBy(asc(books.id))
		.limit(BOOKS_PER_RUN);
	return withAuthorNames(rows);
}

// ============================================
// Author countries
// ============================================

async function setCountryStatus(id: number, status: LookupStatus, at: string): Promise<void> {
	await db.update(authors).set({ countryLookupStatus: status, countryLookupAt: at }).where(eq(authors.id, id));
}

async function enrichAuthorCountry(author: { id: number; name: string }, at: string): Promise<LookupStatus> {
	let result: LookupResult<string>;
	try {
		result = await findAuthorCountry(author.name);
	} catch (err) {
		result = { status: 'failed', error: describe(err) };
	}
	if (result.status === 'failed') log.warn('Author country lookup failed', { authorId: author.id, error: result.error });
	await setCountryStatus(author.id, result.status, at);
	if (result.status === 'found') {
		// A country typed while the lookup ran wins
		await db
			.update(authors)
			.set({ countryCode: result.value })
			.where(and(eq(authors.id, author.id), emptyText(authors.countryCode)));
	}
	return result.status;
}

async function countryCandidates(now: Date) {
	const retryBefore = new Date(now.getTime() - FAILED_RETRY_MS).toISOString();
	return db
		.select({ id: authors.id, name: authors.name })
		.from(authors)
		.where(
			and(
				emptyText(authors.countryCode),
				or(isNull(authors.countryLookupStatus), and(eq(authors.countryLookupStatus, 'failed'), lt(authors.countryLookupAt, retryBefore)))
			)
		)
		.orderBy(asc(authors.id))
		.limit(COUNTRIES_PER_RUN);
}

// ============================================
// Runs
// ============================================

/**
 * One batch: up to AUTHORS_PER_RUN author photos, BOOKS_PER_RUN books and COUNTRIES_PER_RUN
 * author countries, one request at a time. A failing source (down, throttled) is not asked again
 * until the next run. Never throws.
 */
export async function runEnrichmentBatch(options: EnrichmentRunOptions = {}): Promise<EnrichmentRunCounts> {
	const now = options.now ?? new Date();
	const pauseMs = options.pauseMs ?? ROW_PAUSE_MS;
	const at = now.toISOString();
	let authorCount = 0;
	let bookCount = 0;
	let countryCount = 0;

	try {
		for (const author of await authorCandidates(now)) {
			if (authorCount > 0) await sleep(pauseMs);
			authorCount++;
			if ((await enrichAuthor(author, at)) === 'failed') break;
		}
	} catch (err) {
		log.error('Author photo enrichment stopped', { error: describe(err) });
	}

	try {
		for (const book of await bookCandidates(now)) {
			if (bookCount > 0) await sleep(pauseMs);
			bookCount++;
			if ((await enrichBook(book, at)) === 'failed') break;
		}
	} catch (err) {
		log.error('First publication enrichment stopped', { error: describe(err) });
	}

	try {
		for (const author of await countryCandidates(now)) {
			if (countryCount > 0 || authorCount > 0 || bookCount > 0) await sleep(pauseMs);
			countryCount++;
			if ((await enrichAuthorCountry(author, at)) === 'failed') break;
		}
	} catch (err) {
		log.error('Author country enrichment stopped', { error: describe(err) });
	}

	if (authorCount || bookCount || countryCount) {
		log.info('Enrichment run finished', { authors: authorCount, books: bookCount, countries: countryCount });
	}
	return { authors: authorCount, books: bookCount, countries: countryCount };
}

// ============================================
// Manual retries (author page and book edit page buttons)
// ============================================

export type AuthorPhotoNow =
	| { status: 'found'; photoUrl: string; wikipediaUrl: string | null }
	| { status: 'no_match' | 'failed' | 'has_photo' | 'not_found' };

/** Looks up and saves an author's Wikipedia photo now, whatever an earlier automatic try found */
export async function fetchAuthorPhotoNow(authorId: number): Promise<AuthorPhotoNow> {
	const [author] = await db.select({ id: authors.id, name: authors.name, photoUrl: authors.photoUrl }).from(authors).where(eq(authors.id, authorId));
	if (!author) return { status: 'not_found' };
	if (author.photoUrl) return { status: 'has_photo' };

	const status = await enrichAuthor(author, new Date().toISOString());
	if (status !== 'found') return { status };
	const [saved] = await db.select({ photoUrl: authors.photoUrl, wikipediaUrl: authors.wikipediaUrl }).from(authors).where(eq(authors.id, authorId));
	return saved?.photoUrl ? { status: 'found', photoUrl: saved.photoUrl, wikipediaUrl: saved.wikipediaUrl } : { status: 'failed' };
}

/** The first publication of a book's work, for the edit form; nothing is saved */
export async function firstPublishedForBook(bookId: number): Promise<LookupResult<string> | { status: 'not_found' }> {
	const rows = await db.select(bookLookupColumns).from(books).leftJoin(legacyAuthor, eq(books.authorId, legacyAuthor.id)).where(eq(books.id, bookId));
	const [book] = await withAuthorNames(rows);
	if (!book) return { status: 'not_found' };
	try {
		return await findFirstPublished(book.title, book.authorNames, book.language);
	} catch (err) {
		return { status: 'failed', error: describe(err) };
	}
}

function startRun(): void {
	const s = state();
	if (s.active) return;
	s.active = runEnrichmentBatch().finally(() => {
		s.active = null;
	});
}

/** Resolves when the run in flight (if any) has finished */
export async function waitForEnrichment(): Promise<void> {
	await state().active;
}

/**
 * Ask for a run soon (after an author or book is created). Does nothing until the scheduler has
 * started, so scripts and tests that create rows make no network requests.
 */
export function nudgeEnrichment(): void {
	const s = state();
	if (!s.started || s.nudge || s.active) return;
	s.nudge = setTimeout(() => {
		s.nudge = null;
		startRun();
	}, NUDGE_DELAY_MS);
	s.nudge.unref?.();
}

export function startEnrichmentScheduler(): void {
	const g = globalThis as EnrichmentGlobal;
	if (g[SCHEDULER_KEY]) return;
	state().started = true;
	const interval = setInterval(startRun, TICK_MS);
	interval.unref?.();
	g[SCHEDULER_KEY] = interval;
	nudgeEnrichment();
}
