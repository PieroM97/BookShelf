/**
 * "Not in your library yet" on the book page: Hardcover books like this one that the viewer cannot
 * reach, and adding one to the viewer's library.
 *
 * One saved row per book (hardcover_similar), shared by every viewer: ok and not_found stay fresh
 * 30 days, failed is retried after a day and keeps the last good list. Viewers filter the saved list
 * at read time with member reach (the rule "You might also like" uses), so a suggestion never shows a
 * book they can already open. Two viewers opening the same book share one fetch; the client spaces
 * Hardcover requests across the server. The Hardcover provider off or without a token: no list.
 * When the way books are found on Hardcover improves, the saved rows without suggestions are dropped
 * once (HARDCOVER_MATCHER_SETTING), so those books are looked up again instead of waiting 30 days.
 */

import { db, books, hardcoverSimilar, settings } from '#lib/server/db/index.ts';
import { eq, isNull, or, sql } from 'drizzle-orm';
import type { HardcoverSuggestion } from '#lib/types/index.ts';
import { personNameKey } from '#lib/utils/nameNormalization.ts';
import { getMetadataProviderSettings } from './settingsService';
import { reachableBookCond } from './libraryShareService';
import { createBook, primaryJunctionOrder } from './bookService';
import { findOrCreateAuthorSync } from './authorService';
import { findOrCreateSeriesByTitle } from './seriesService';
import { applyStatusChange } from './statusService';
import { getRecommendationStatusId } from './recommendationService';
import { downloadCoverImage } from './coverService';
import { notifyBookAdded } from './notificationService';
import { languageMap } from './metadataProviders/types';
import { createLogger } from './loggerService';
import { createHardcoverClient, hcTitleKey, type HcClient } from './hardcoverSimilarClient';
import { rankCandidates, type SavedSuggestion } from './hardcoverSimilarRank';

const log = createLogger('hardcoverSimilar');

const DAY_MS = 86_400_000;
const FRESH_MS = 30 * DAY_MS;
const RETRY_FAILED_MS = DAY_MS;
const SAVED_MAX = 30;
const SHOWN_MAX = 8;

/**
 * Marker row in settings: the rows without suggestions saved before it were found with an earlier
 * matching (v2: editions by title, authors across transliterations). Change the key's version to
 * look those books up again after the next improvement.
 */
export const HARDCOVER_MATCHER_SETTING = 'migration.hardcover_similar_matcher_v2_at';

type Outcome = 'ok' | 'not_found' | 'failed';
type Row = typeof hardcoverSimilar.$inferSelect;

type SimilarGlobal = typeof globalThis & {
	__hardcoverSimilar?: { fetches: Map<number, Promise<void>>; adds: Map<string, Promise<{ created: boolean; book: { id: number; title: string } }>> };
};
function state() {
	const g = globalThis as SimilarGlobal;
	return (g.__hardcoverSimilar ??= { fetches: new Map(), adds: new Map() });
}

/** 'Italian', 'it' or 'ita' → 'it'; unknown → null */
function languageCode(language: string | null): string | null {
	if (!language) return null;
	const l = language.trim().toLowerCase();
	const name = (languageMap[l] ?? language.trim()).toLowerCase();
	const code = Object.entries(languageMap).find(([k, v]) => k.length === 2 && v.toLowerCase() === name)?.[0];
	return code ?? null;
}

function parseSaved(json: string | null): SavedSuggestion[] {
	if (!json) return [];
	try {
		const parsed: unknown = JSON.parse(json);
		return Array.isArray(parsed) ? (parsed as SavedSuggestion[]) : [];
	} catch {
		return [];
	}
}

/** Every ISBN a saved suggestion is known by (rows saved before `isbns` existed: its two shown ISBNs) */
function isbnsOf(s: SavedSuggestion): string[] {
	return (s.isbns ?? [s.isbn13, s.isbn10]).filter((v): v is string => !!v);
}

function isFresh(row: Row, now: number): boolean {
	const age = now - Date.parse(row.fetchedAt);
	if (!Number.isFinite(age)) return false;
	return row.outcome === 'failed' ? age < RETRY_FAILED_MS : age < FRESH_MS;
}

async function readRow(bookId: number): Promise<Row | undefined> {
	const [row] = await db.select().from(hardcoverSimilar).where(eq(hardcoverSimilar.bookId, bookId)).limit(1);
	return row;
}

async function saveRow(bookId: number, values: { hardcoverBookId: number | null; outcome: Outcome; suggestions: string | null }): Promise<void> {
	const fetchedAt = new Date().toISOString();
	await db
		.insert(hardcoverSimilar)
		.values({ bookId, ...values, fetchedAt })
		.onConflictDoUpdate({ target: hardcoverSimilar.bookId, set: { ...values, fetchedAt } });
}

async function bookFacts(bookId: number) {
	const [book] = await db
		.select({ title: books.title, isbn13: books.isbn13, isbn10: books.isbn10, language: books.language })
		.from(books)
		.where(eq(books.id, bookId))
		.limit(1);
	if (!book) return null;
	const authorRows = await db.all<{ name: string }>(
		sql`SELECT a.name FROM bookauthors ba JOIN authors a ON a.id = ba.authorId WHERE ba.bookId = ${bookId} ORDER BY ${primaryJunctionOrder('ba')}`
	);
	return { ...book, authors: authorRows.map((a) => a.name) };
}

async function fetchAndSave(bookId: number, client: HcClient): Promise<void> {
	const facts = await bookFacts(bookId);
	if (!facts) return;
	const previous = await readRow(bookId);
	try {
		const hcId = await client.findBook({ isbn13: facts.isbn13, isbn10: facts.isbn10, title: facts.title, authors: facts.authors });
		if (hcId === null) {
			await saveRow(bookId, { hardcoverBookId: null, outcome: 'not_found', suggestions: null });
			return;
		}
		const lang = languageCode(facts.language);
		const src = await client.source(hcId);
		const candidates = await client.candidates(src, lang);
		const ranked = rankCandidates(src, candidates, lang, SAVED_MAX);
		await saveRow(bookId, { hardcoverBookId: hcId, outcome: 'ok', suggestions: JSON.stringify(ranked) });
	} catch (e) {
		log.warn('Hardcover suggestions failed', { bookId, error: e instanceof Error ? e.message : String(e) });
		await saveRow(bookId, {
			hardcoverBookId: previous?.hardcoverBookId ?? null,
			outcome: 'failed',
			suggestions: previous?.suggestions ?? null
		});
	}
}

/** One fetch per book at a time: concurrent callers wait for the same one */
function refresh(bookId: number, client: HcClient): Promise<void> {
	const fetches = state().fetches;
	const running = fetches.get(bookId);
	if (running) return running;
	const work = fetchAndSave(bookId, client).finally(() => fetches.delete(bookId));
	fetches.set(bookId, work);
	return work;
}

/** What the viewer can already reach, to hide from the saved list */
async function viewerReach(viewerId: number, list: SavedSuggestion[]) {
	const reach = reachableBookCond({ id: viewerId, role: 'member' }, 'b');
	const isbns = [...new Set(list.flatMap(isbnsOf))];
	const isbnHits = new Set<string>();
	if (isbns.length > 0) {
		const inList = sql.join(isbns.map((i) => sql`${i}`), sql`, `);
		const rows = await db.all<{ isbn13: string | null; isbn10: string | null }>(
			sql`SELECT b.isbn13, b.isbn10 FROM books b WHERE ${reach} AND (b.isbn13 IN (${inList}) OR b.isbn10 IN (${inList}))`
		);
		for (const r of rows) {
			if (r.isbn13) isbnHits.add(r.isbn13);
			if (r.isbn10) isbnHits.add(r.isbn10);
		}
	}
	const titled = await db.all<{ title: string; authors: string | null }>(
		sql`SELECT b.title, (SELECT GROUP_CONCAT(a.name, char(31)) FROM bookauthors ba JOIN authors a ON a.id = ba.authorId WHERE ba.bookId = b.id) AS authors
			FROM books b WHERE ${reach}`
	);
	const byTitle = new Map<string, Set<string>[]>();
	for (const r of titled) {
		const key = hcTitleKey(r.title);
		if (!key) continue;
		const authorKeys = new Set((r.authors ?? '').split('\u001f').filter(Boolean).map(personNameKey));
		byTitle.set(key, [...(byTitle.get(key) ?? []), authorKeys]);
	}
	const seriesRows = await db.all<{ title: string }>(
		sql`SELECT DISTINCT s.title FROM series s JOIN bookseries bs ON bs.seriesId = s.id JOIN books b ON b.id = bs.bookId WHERE ${reach}`
	);
	const seriesKeys = new Set(seriesRows.map((r) => hcTitleKey(r.title)).filter(Boolean));
	return { isbnHits, byTitle, seriesKeys };
}

function reachedBy(s: SavedSuggestion, reach: Awaited<ReturnType<typeof viewerReach>>): boolean {
	if (isbnsOf(s).some((i) => reach.isbnHits.has(i))) return true;
	if (s.seriesName && reach.seriesKeys.has(hcTitleKey(s.seriesName))) return true;
	const theirs = new Set(s.authors.map(personNameKey));
	for (const t of [s.title, ...s.altTitles]) {
		for (const ours of reach.byTitle.get(hcTitleKey(t)) ?? []) {
			// Same title: the same book unless both sides name authors and none match
			if (ours.size === 0 || theirs.size === 0 || [...theirs].some((k) => ours.has(k))) return true;
		}
	}
	return false;
}

/** Once per matching version: drop the saved rows without suggestions, so those books are looked up again */
async function forgetEmptyListsOnce(): Promise<void> {
	const [mark] = await db.select({ key: settings.key }).from(settings).where(eq(settings.key, HARDCOVER_MATCHER_SETTING)).limit(1);
	if (mark) return;
	await db.delete(hardcoverSimilar).where(or(isNull(hardcoverSimilar.suggestions), eq(hardcoverSimilar.suggestions, '[]')));
	await db
		.insert(settings)
		.values({ key: HARDCOVER_MATCHER_SETTING, value: new Date().toISOString(), category: 'migration', isSystem: true })
		.onConflictDoNothing();
}

/** The saved Hardcover list for the book, fetched when missing or stale, minus what the viewer can reach (at most 8) */
export async function getHardcoverSuggestions(bookId: number, viewerId: number, opts: { client?: HcClient } = {}): Promise<HardcoverSuggestion[]> {
	const provider = await getMetadataProviderSettings();
	if (!provider.hardcover.enabled || !provider.hardcover.apiKey.trim()) return [];

	await forgetEmptyListsOnce();
	let row = await readRow(bookId);
	if (!row || !isFresh(row, Date.now())) {
		await refresh(bookId, opts.client ?? createHardcoverClient(provider.hardcover.apiKey));
		row = await readRow(bookId);
	}
	const saved = parseSaved(row?.suggestions ?? null);
	if (saved.length === 0) return [];

	const reach = await viewerReach(viewerId, saved);
	return saved
		.filter((s) => !reachedBy(s, reach))
		.slice(0, SHOWN_MAX)
		.map((s) => ({
			hardcoverId: s.id,
			title: s.title,
			authors: s.authors,
			coverUrl: s.coverUrl,
			year: s.year,
			url: `https://hardcover.app/books/${encodeURIComponent(s.slug)}`
		}));
}

export async function forgetHardcoverSuggestions(bookId: number): Promise<void> {
	await db.delete(hardcoverSimilar).where(eq(hardcoverSimilar.bookId, bookId));
}

/** A book the viewer can already reach that is this suggestion (same ISBN, or same title and author) */
async function reachableCopy(viewerId: number, s: SavedSuggestion): Promise<{ id: number; title: string } | null> {
	const reach = reachableBookCond({ id: viewerId, role: 'member' }, 'b');
	const isbns = isbnsOf(s);
	if (isbns.length > 0) {
		const inList = sql.join(isbns.map((i) => sql`${i}`), sql`, `);
		const [hit] = await db.all<{ id: number; title: string }>(
			sql`SELECT b.id, b.title FROM books b WHERE ${reach} AND (b.isbn13 IN (${inList}) OR b.isbn10 IN (${inList})) ORDER BY b.id LIMIT 1`
		);
		if (hit) return hit;
	}
	const keys = new Set([s.title, ...s.altTitles].map(hcTitleKey).filter(Boolean));
	const theirs = new Set(s.authors.map(personNameKey));
	const rows = await db.all<{ id: number; title: string; authors: string | null }>(
		sql`SELECT b.id, b.title, (SELECT GROUP_CONCAT(a.name, char(31)) FROM bookauthors ba JOIN authors a ON a.id = ba.authorId WHERE ba.bookId = b.id) AS authors
			FROM books b WHERE ${reach} ORDER BY b.id`
	);
	for (const r of rows) {
		if (!keys.has(hcTitleKey(r.title))) continue;
		const ours = new Set((r.authors ?? '').split('\u001f').filter(Boolean).map(personNameKey));
		if (ours.size === 0 || theirs.size === 0 || [...theirs].some((k) => ours.has(k))) return { id: r.id, title: r.title };
	}
	return null;
}

async function createFromSuggestion(viewerId: number, s: SavedSuggestion): Promise<{ id: number; title: string }> {
	const authorIds: number[] = [];
	for (const name of s.authors) {
		const id = findOrCreateAuthorSync(db, name);
		if (id !== null && !authorIds.includes(id)) authorIds.push(id);
	}
	const seriesLink = s.seriesName ? [{ id: await findOrCreateSeriesByTitle(s.seriesName), bookNum: s.seriesPosition ?? undefined }] : [];
	let coverImageUrl: string | null = null;
	if (s.coverUrl) {
		try {
			coverImageUrl = await downloadCoverImage(s.coverUrl);
		} catch (e) {
			log.warn('Hardcover cover download failed', { error: e instanceof Error ? e.message : String(e) });
		}
	}
	const book = await createBook({
		title: s.title,
		isbn13: s.isbn13,
		isbn10: s.isbn10,
		summary: s.description,
		publishYear: s.year,
		coverImageUrl,
		originalCoverUrl: s.coverUrl,
		authors: authorIds.map((id, i) => ({ id, role: 'Author', isPrimary: i === 0 })),
		series: seriesLink,
		ownerId: viewerId,
		libraryType: 'personal',
		statusId: null
	});
	// Wishlist when the instance has it, else Next (the recommendation add's rule)
	const statusId = await getRecommendationStatusId();
	if (statusId !== null) await applyStatusChange([book.id], statusId, { source: 'hardcover_suggestion', userId: viewerId });
	notifyBookAdded(viewerId, { id: book.id, title: book.title, author: s.authors[0] }).catch((e) =>
		log.error('Failed to send book added notification', { error: e instanceof Error ? e.message : String(e) })
	);
	return { id: book.id, title: book.title };
}

/**
 * Add a suggestion from the book's saved list to the viewer's library. Only saved data is used.
 * A copy the viewer can already reach is returned instead of a second book; concurrent taps share one create.
 */
export async function addHardcoverSuggestion(
	viewerId: number,
	bookId: number,
	hardcoverId: number
): Promise<{ ok: true; created: boolean; book: { id: number; title: string } } | { ok: false; status: 404; message: string }> {
	const row = await readRow(bookId);
	const item = parseSaved(row?.suggestions ?? null).find((s) => s.id === hardcoverId);
	if (!item) return { ok: false, status: 404, message: 'This book is not in the Hardcover suggestions for this book' };

	// Check and register with no await in between, so a second tap always finds the first one's work
	const adds = state().adds;
	const key = `${viewerId}:${hardcoverId}`;
	const inFlight = adds.get(key);
	if (inFlight) return { ok: true, created: false, book: (await inFlight).book };

	const work = (async () => {
		const existing = await reachableCopy(viewerId, item);
		if (existing) return { created: false, book: existing };
		return { created: true, book: await createFromSuggestion(viewerId, item) };
	})();
	adds.set(key, work);
	try {
		const result = await work;
		return { ok: true, ...result };
	} finally {
		adds.delete(key);
	}
}
