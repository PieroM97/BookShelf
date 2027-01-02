/**
 * Hardcover library sync: one run for one user (spec 2027-01-01-hardcover-library-sync-design.md).
 *
 * Read the whole Hardcover library and the user's BookShelf library, refresh the links already
 * made, match what is new on either side, then decide and write each linked pair one at a time,
 * saving the pair as soon as it is written. A run that stops (daily quota, rate limit, network)
 * leaves every pair already done saved, and the next run carries on. A Preview does every read and
 * every decision and writes nothing: not to either library, not to the links.
 *
 * The sync never deletes a user_book, a BookShelf book or a user_books row.
 */

import { and, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { books, hardcoverConnections, hardcoverLinks, statuses, userBooks, users, HARDCOVER_ADD_NEW, type HardcoverConnection, type HardcoverLink, type HardcoverLinkState } from '#lib/server/db/schema.ts';
import { todayInAppTz } from '#lib/server/utils/appTime.ts';
import { personNameKey } from '#lib/utils/nameNormalization.ts';
import {
	HardcoverQueryError,
	HardcoverQuotaLow,
	HardcoverRateLimited,
	HardcoverScopeMissing,
	HardcoverTokenRejected,
	HardcoverUnavailable
} from './hardcoverApi';
import { createHardcoverLibrary, HardcoverWriteRefused, type HardcoverLibraryApi, type HcEditionHit, type HcLibraryEntry } from './hardcoverLibrary';
import { bsStatusFromHc, decidePair, isFullDate, type BsSide, type BsStatus, type HcSide, type HcStatusId, type LastSeen, type PairDecision } from './hardcoverSyncRules';
import { identifierKeys, loadLibraryRefs, loadReachableRefs, matchHcEntry, pickLinkedCopy, titleAuthorMatch, type BsBookRef } from './hardcoverMatch';
import { hcTitleKey } from './hardcoverSimilarClient';
import { createBookFromHardcover } from './hardcoverBookFactory';
import { getHardcoverConnection, openHardcoverToken, type RunSummary } from './hardcoverConnectionService';
import { isRunActive, markRunEnd, markRunProgress, markRunStart } from './hardcoverRunState';
import { applyStatusChange } from './statusService';
import { writePersonal } from './personalState';
import { hasPermission, Permission } from './permissionService';
import { notifyHardcoverConnectionProblem } from './notificationService';
import { normalizeAsin, normalizeIsbn } from './absMatch';
import { createLogger } from './loggerService';

const log = createLogger('hardcover-sync');

/** Task 1 result: Hardcover keeps a book in the Owned list with no user_book, so Unread books go there */
export const UNREAD_AS_OWNED = true;

const SAMPLE_LIMIT = 20;
const TO_MATCH_STATES: HardcoverLinkState[] = ['unmatched_bs', 'unmatched_hc', 'other_copy'];
/** Rows that keep a BookShelf book from being linked automatically to another Hardcover book */
const BLOCKING_BS_STATES: HardcoverLinkState[] = ['linked', 'other_copy', 'removed_bs', 'ignored_bs'];
const EMPTY_HC: HcSide = { statusId: null, owned: false, rating: null, startedAt: null, finishedAt: null, updatedAt: null };

export interface HardcoverSyncDeps {
	lib?: (token: string, opts?: { reserve?: number }) => HardcoverLibraryApi;
	unreadAsOwned?: boolean;
	/** For the link in a connection-problem notification */
	baseUrl?: string;
}

type Stop = { reason: 'quota' | 'network' | 'token' | 'scope' | 'empty_library' | 'errors'; code: 'token_rejected' | 'scope_missing' | 'network' | null };
/** Books in a row that fail on Hardcover before the run stops: a systematic error must not eat the daily quota */
const FAIL_STREAK_STOP = 5;
/** Linked books held on Hardcover from which an empty library read is refused as a read gone wrong */
const EMPTY_LIBRARY_GUARD = 5;

/** What ends the run; null = this one book failed, the run goes on */
function stopFor(err: unknown): Stop | null {
	if (err instanceof HardcoverQuotaLow || err instanceof HardcoverRateLimited) return { reason: 'quota', code: null };
	if (err instanceof HardcoverTokenRejected) return { reason: 'token', code: 'token_rejected' };
	if (err instanceof HardcoverScopeMissing) return { reason: 'scope', code: 'scope_missing' };
	if (err instanceof HardcoverQueryError) return null;
	if (err instanceof HardcoverUnavailable) return { reason: 'network', code: 'network' };
	return null;
}

class RunStopped extends Error {
	constructor(readonly stop: Stop) {
		super(`Hardcover sync stopped: ${stop.reason}`);
	}
}

function emptySummary(kind: 'sync' | 'preview'): RunSummary {
	return { kind, outcome: 'ok', addedToHc: 0, updatedOnHc: 0, addedToBs: 0, createdInBs: 0, updatedInBs: 0, toMatch: 0, leftAsIs: 0, errors: 0, stoppedFor: null, activitiesLeft: 0, samples: [] };
}

/**
 * The matching the search keys were saved with (v2: editions by title, authors across
 * transliterations). Raise it after the next improvement: every book left in To match is then
 * searched once more, on the next sync.
 */
const MATCHER_VERSION = 2;

/** Matching fingerprint of a BookShelf book: a book left in To match is searched again only when this changes */
function searchKeyOf(ref: BsBookRef): string {
	const title = hcTitleKey(ref.title);
	return JSON.stringify([`v${MATCHER_VERSION}`, identifierKeys(ref).sort(), title, ref.authors.map(personNameKey).sort()]);
}

const fullOrNull = (v: string | null | undefined): string | null => (isFullDate(v) ? v : null);

type LinkValues = Partial<Omit<HardcoverLink, 'id' | 'userId' | 'createdAt' | 'updatedAt'>> & { state: HardcoverLinkState };

/**
 * The user's link rows, in memory and (outside a Preview) in the table. A save first removes a
 * To match row that the new pair replaces, so the unique (user, book) and (user, Hardcover book)
 * indexes always hold.
 */
class LinkIndex {
	private rows: HardcoverLink[];
	private fakeId = -1;
	constructor(rows: HardcoverLink[], private userId: number, private preview: boolean) {
		this.rows = rows;
	}
	all(): HardcoverLink[] {
		return [...this.rows];
	}
	byBook(bookId: number): HardcoverLink | undefined {
		return this.rows.find((r) => r.bookId === bookId);
	}
	byHc(hcBookId: number): HardcoverLink | undefined {
		return this.rows.find((r) => r.hcBookId === hcBookId);
	}
	async save(values: LinkValues): Promise<HardcoverLink> {
		const now = new Date().toISOString();
		const mine = values.bookId != null ? this.byBook(values.bookId) : undefined;
		const theirs = values.hcBookId != null ? this.byHc(values.hcBookId) : undefined;
		const target = mine ?? theirs;
		const drop = mine && theirs && mine.id !== theirs.id ? theirs : undefined;
		const merged: HardcoverLink = {
			...(target ?? { id: this.fakeId--, userId: this.userId, bookId: null, hcBookId: null, hcEditionId: null, hcUserBookId: null, matchedBy: null, lastBsStatus: null, lastBsRating: null, lastHcStatusId: null, lastHcOwned: 0, lastHcRating: null, lastSyncedAt: null, note: null, candidates: null, searchKey: null, createdAt: now }),
			...values,
			updatedAt: now
		} as HardcoverLink;
		if (!this.preview) {
			const { id: _id, userId: _u, createdAt: _c, ...fields } = merged;
			db.transaction((tx) => {
				if (drop && drop.id > 0) tx.delete(hardcoverLinks).where(eq(hardcoverLinks.id, drop.id)).run();
				if (target && target.id > 0) {
					tx.update(hardcoverLinks).set(fields).where(eq(hardcoverLinks.id, target.id)).run();
				} else {
					const row = tx.insert(hardcoverLinks).values({ ...fields, userId: this.userId, createdAt: now }).returning({ id: hardcoverLinks.id }).get();
					merged.id = row.id;
				}
			});
		}
		this.rows = this.rows.filter((r) => r !== target && r !== drop);
		this.rows.push(merged);
		return merged;
	}
	toMatchCount(): number {
		return this.rows.filter((r) => TO_MATCH_STATES.includes(r.state) && r.matchedBy !== HARDCOVER_ADD_NEW).length;
	}
}

interface Pair {
	ref: BsBookRef;
	hcBookId: number;
	entry: HcLibraryEntry | null;
	editionId: number | null;
	matchedBy: string;
	last: LastSeen | null;
	note: string | null;
	/** the book was created from Hardcover in this run: its first status is Hardcover's as a new book */
	created: boolean;
}

function lastOf(row: HardcoverLink): LastSeen {
	return {
		bsStatus: (row.lastBsStatus as BsStatus) ?? null,
		bsRating: row.lastBsRating,
		hcStatusId: (row.lastHcStatusId as HcStatusId | null) ?? null,
		hcOwned: row.lastHcOwned === 1,
		hcRating: row.lastHcRating
	};
}

export async function runHardcoverSync(userId: number, opts: { preview: boolean }, deps: HardcoverSyncDeps = {}): Promise<RunSummary> {
	const kind = opts.preview ? 'preview' : 'sync';
	// Check and mark with no await in between: one run per user at a time
	if (isRunActive(userId)) return { ...emptySummary(kind), outcome: 'failed' };
	markRunStart(userId, 0);
	try {
		const conn = await getHardcoverConnection(userId);
		if (!conn) return { ...emptySummary(kind), outcome: 'failed' };
		return await runConnected(conn, opts.preview, deps);
	} finally {
		markRunEnd(userId);
	}
}

async function runConnected(conn: HardcoverConnection, preview: boolean, deps: HardcoverSyncDeps): Promise<RunSummary> {
	const userId = conn.userId;
	const summary = emptySummary(preview ? 'preview' : 'sync');
	const runStart = new Date().toISOString();

	let token: string;
	try {
		token = openHardcoverToken(conn);
	} catch (err) {
		log.warn('Hardcover token could not be opened', { userId, error: err instanceof Error ? err.name : 'unknown' });
		summary.outcome = 'failed';
		summary.stoppedFor = 'token';
		await finish(conn, summary, 'decrypt_failed', deps);
		return summary;
	}

	const lib = deps.lib ? deps.lib(token) : createHardcoverLibrary(token);
	const run = new Run(conn, lib, preview, deps.unreadAsOwned ?? UNREAD_AS_OWNED, summary);
	let stop: Stop | null = null;
	try {
		await run.execute();
	} catch (err) {
		stop = err instanceof RunStopped ? err.stop : stopFor(err) ?? { reason: 'network', code: 'network' };
		if (!(err instanceof RunStopped) && stopFor(err) === null) log.error('Hardcover sync failed', { userId, error: err instanceof Error ? err.message : String(err) });
	}

	// The first sync's own "added to Owned" activities leave the followers' feeds. With no daily
	// reserve (2 requests per 100 books): a run stopped by the reserve is when it matters most
	if (!preview && !conn.initialSyncDoneAt && run.ownedThisRun.length > 0 && stop?.reason !== 'token' && stop?.reason !== 'scope') {
		const cleanup = deps.lib ? deps.lib(token, { reserve: 0 }) : createHardcoverLibrary(token, { reserve: 0 });
		try {
			const ids = await cleanup.ownedActivitiesSince(run.ownedThisRun, runStart);
			if (ids.length > 0) await cleanup.deleteActivities(ids);
		} catch (err) {
			summary.activitiesLeft = run.ownedThisRun.length;
			log.info('Hardcover activities of the first sync left in place', { userId, books: run.ownedThisRun.length, reason: err instanceof Error ? err.name : 'unknown' });
		}
	}

	summary.toMatch = run.links?.toMatchCount() ?? 0;
	let error: string | null = null;
	if (stop) {
		summary.outcome = stop.reason === 'token' || stop.reason === 'scope' ? 'failed' : 'partial';
		summary.stoppedFor = stop.reason === 'scope' ? 'token' : stop.reason;
		error = stop.code;
	}
	await finish(conn, summary, error, deps);
	log.info('Hardcover sync run finished', { userId, kind: summary.kind, outcome: summary.outcome, stoppedFor: summary.stoppedFor, addedToHc: summary.addedToHc, updatedOnHc: summary.updatedOnHc, addedToBs: summary.addedToBs, createdInBs: summary.createdInBs, updatedInBs: summary.updatedInBs, toMatch: summary.toMatch, errors: summary.errors });
	return summary;
}

/** Stores the run on the connection; a token problem is notified once per new error */
async function finish(conn: HardcoverConnection, summary: RunSummary, error: string | null, deps: HardcoverSyncDeps): Promise<void> {
	const now = new Date().toISOString();
	const notifiable = error === 'token_rejected' || error === 'scope_missing' || error === 'decrypt_failed';
	const notify = notifiable && conn.notifiedError !== error;
	await db.update(hardcoverConnections).set({
		lastRunAt: now,
		lastRunKind: summary.kind,
		lastRunOutcome: summary.outcome,
		lastRunSummary: JSON.stringify(summary),
		lastError: error,
		lastErrorAt: error ? now : null,
		notifiedError: notifiable ? error : summary.outcome === 'ok' ? null : conn.notifiedError,
		...(summary.kind === 'sync' && summary.outcome === 'ok' && !conn.initialSyncDoneAt ? { initialSyncDoneAt: now } : {}),
		updatedAt: now
	}).where(eq(hardcoverConnections.id, conn.id));
	if (notify) {
		await notifyHardcoverConnectionProblem(conn.userId, error as 'token_rejected' | 'scope_missing' | 'decrypt_failed', deps.baseUrl).catch((e) =>
			log.error('Failed to send the Hardcover connection notification', { error: e instanceof Error ? e.message : String(e) })
		);
	}
}

class Run {
	links: LinkIndex | null = null;
	ownedThisRun: number[] = [];
	private failStreak = 0;
	private userId: number;
	private statusIds = new Map<string, number>();
	private hasWishlist = false;
	private personal = new Map<number, { startReadingDate: string | null; completedDate: string | null; updatedAt: string | null }>();
	/** Titles for the samples: BookShelf first (the user's own wording), else Hardcover's */
	private bsTitles = new Map<number, string>();
	private hcTitles = new Map<number, string>();

	constructor(
		private conn: HardcoverConnection,
		private lib: HardcoverLibraryApi,
		private preview: boolean,
		private unreadAsOwned: boolean,
		private summary: RunSummary
	) {
		this.userId = conn.userId;
	}

	private sample(action: string, bookId: number | null, hcBookId: number | null) {
		if (this.summary.samples.length >= SAMPLE_LIMIT) return;
		const title = (bookId !== null ? this.bsTitles.get(bookId) : undefined) ?? (hcBookId !== null ? this.hcTitles.get(hcBookId) : undefined) ?? null;
		this.summary.samples.push({ action, bookId, hcBookId, title });
	}

	/** A Hardcover or BookShelf error on one book: counted, the run goes on; anything that ends the run is thrown on */
	private bookFailed(err: unknown, context: Record<string, unknown>) {
		const stop = stopFor(err);
		if (stop) throw new RunStopped(stop);
		this.summary.errors++;
		log.warn('Hardcover sync: one book failed', { userId: this.userId, ...context, error: err instanceof Error ? err.message : String(err) });
		if (++this.failStreak >= FAIL_STREAK_STOP) throw new RunStopped({ reason: 'errors', code: null });
	}

	async execute(): Promise<void> {
		const [user] = await db.select({ role: users.role }).from(users).where(eq(users.id, this.userId)).limit(1);
		const canAdd = hasPermission(user ?? null, Permission.ADD_BOOKS);
		for (const s of await db.select({ id: statuses.id, key: statuses.key }).from(statuses)) if (s.key) this.statusIds.set(s.key, s.id);
		this.hasWishlist = this.statusIds.has('WISHLIST');

		// ----- read both sides -----
		const entries = await this.lib.library(this.conn.hcUserId);
		const entryByHc = new Map(entries.map((e) => [e.hcBookId, e]));
		const libraryRefs = await loadLibraryRefs(this.userId);
		for (const e of entries) this.hcTitles.set(e.hcBookId, e.title);
		for (const r of libraryRefs) this.bsTitles.set(r.bookId, r.title);
		const libByBook = new Map(libraryRefs.map((r) => [r.bookId, r]));
		for (const p of await db.select({ bookId: userBooks.bookId, startReadingDate: userBooks.startReadingDate, completedDate: userBooks.completedDate, updatedAt: userBooks.updatedAt }).from(userBooks).where(eq(userBooks.userId, this.userId))) {
			this.personal.set(p.bookId, p);
		}
		const links = new LinkIndex(await db.select().from(hardcoverLinks).where(eq(hardcoverLinks.userId, this.userId)), this.userId, this.preview);
		this.links = links;

		// An empty Hardcover library while several linked books were there is a read gone wrong (a
		// permission change, the beta API): nothing changes, rather than every pair becoming
		// removed_hc. Below the threshold, emptying a small library on purpose still goes through
		const held = links.all().filter((r) => r.state === 'linked' && (r.lastHcStatusId !== null || r.lastHcOwned === 1)).length;
		if (entries.length === 0 && held >= EMPTY_LIBRARY_GUARD) {
			throw new RunStopped({ reason: 'empty_library', code: null });
		}

		// ----- links whose side went away -----
		for (const row of links.all().filter((r) => r.state === 'linked')) {
			if (row.bookId === null || !libByBook.has(row.bookId)) {
				await links.save({ ...row, state: 'removed_bs' });
				this.sample('removed_in_bookshelf', row.bookId, row.hcBookId);
			} else if (row.hcBookId === null || (!entryByHc.has(row.hcBookId) && (row.lastHcStatusId !== null || row.lastHcOwned === 1))) {
				// Gone from Hardcover after being there (a pair never sent, like an Unread book with
				// owned-marking off, is not "gone")
				await links.save({ ...row, state: 'removed_hc' });
				this.sample('removed_on_hardcover', row.bookId, row.hcBookId);
			}
		}

		const pairs: Pair[] = [];
		for (const row of links.all().filter((r) => r.state === 'linked' && r.bookId !== null && r.hcBookId !== null)) {
			const entry = entryByHc.get(row.hcBookId!) ?? null;
			// A pair never synced yet (linked by hand in To match, or its first write failed) is a first link
			pairs.push({ ref: libByBook.get(row.bookId!)!, hcBookId: row.hcBookId!, entry, editionId: entry?.editionId ?? row.hcEditionId, matchedBy: row.matchedBy ?? 'isbn', last: row.lastSyncedAt ? lastOf(row) : null, note: row.note, created: false });
		}

		// ----- BookShelf books not linked yet -----
		const newPairs = await this.matchBookShelfBooks(libraryRefs, entries, entryByHc, links);
		pairs.push(...newPairs);

		// ----- Hardcover books not linked yet -----
		pairs.push(...(await this.matchHardcoverBooks(entries, links, new Set(newPairs.map((p) => p.hcBookId)), new Set(pairs.map((p) => p.ref.bookId)), canAdd)));

		// ----- decide and write, one pair at a time -----
		markRunProgress(this.userId, 0, pairs.length);
		for (let i = 0; i < pairs.length; i++) {
			try {
				await this.syncPair(pairs[i]);
				this.failStreak = 0;
			} catch (err) {
				this.bookFailed(err, { bookId: pairs[i].ref.bookId, hcBookId: pairs[i].hcBookId });
			}
			markRunProgress(this.userId, i + 1);
		}

		if (!this.preview) await this.fillMissingPageCounts(pairs);
	}

	/**
	 * Books this sync created before it asked Hardcover for page counts have none, so the home page's
	 * pages read and average pages leave them out. An empty page count takes the linked Hardcover
	 * book's; one already there is never changed. A failure leaves it for the next run.
	 */
	private async fillMissingPageCounts(pairs: Pair[]): Promise<void> {
		// A book created in this run already has whatever Hardcover holds
		const created = pairs.filter((p) => p.matchedBy === 'created' && !p.created);
		if (created.length === 0) return;
		const empty = new Set(
			(await db.select({ id: books.id }).from(books).where(and(inArray(books.id, created.map((p) => p.ref.bookId)), isNull(books.pageCount)))).map((b) => b.id)
		);
		const wanted = created.filter((p) => empty.has(p.ref.bookId));
		if (wanted.length === 0) return;
		try {
			const pagesByHc = new Map((await this.lib.books(wanted.map((p) => p.hcBookId))).map((d) => [d.hcBookId, d.pages]));
			const now = new Date().toISOString();
			let filled = 0;
			for (const p of wanted) {
				const pages = pagesByHc.get(p.hcBookId);
				if (!pages) continue;
				await db.update(books).set({ pageCount: pages, updatedAt: now }).where(and(eq(books.id, p.ref.bookId), isNull(books.pageCount)));
				filled++;
			}
			if (filled > 0) log.info('Hardcover sync filled missing page counts', { userId: this.userId, books: filled });
		} catch (err) {
			log.warn('Hardcover sync could not fill page counts', { userId: this.userId, error: err instanceof Error ? err.message : String(err) });
		}
	}

	private async matchBookShelfBooks(refs: BsBookRef[], entries: HcLibraryEntry[], entryByHc: Map<number, HcLibraryEntry>, links: LinkIndex): Promise<Pair[]> {
		const todo = refs.filter((r) => {
			const row = links.byBook(r.bookId);
			return !row || (row.state === 'unmatched_bs' && row.searchKey !== searchKeyOf(r));
		});
		if (todo.length === 0) return [];

		// Identifiers, all in one go
		const isbn13 = new Set<string>();
		const isbn10 = new Set<string>();
		const asin = new Set<string>();
		for (const r of todo) {
			for (const raw of [r.isbn13, r.isbn10]) {
				const n = normalizeIsbn(raw);
				if (n) isbn13.add(n);
			}
			const ten = (r.isbn10 ?? '').replace(/[\s-]/g, '').toUpperCase();
			if (/^\d{9}[\dX]$/.test(ten)) isbn10.add(ten);
			const a = normalizeAsin(r.asin);
			if (a) asin.add(a);
		}
		const hits: HcEditionHit[] = isbn13.size + isbn10.size + asin.size > 0 ? await this.lib.editionsByIdentifiers({ isbn13: [...isbn13], isbn10: [...isbn10], asin: [...asin] }) : [];
		const hitsByKey = new Map<string, HcEditionHit[]>();
		for (const h of hits) for (const k of identifierKeys(h)) hitsByKey.set(k, [...(hitsByKey.get(k) ?? []), h]);

		const claims = new Map<number, { ref: BsBookRef; editionId: number | null; by: string }[]>();
		const claim = (ref: BsBookRef, hcBookId: number, editionId: number | null, by: string) => claims.set(hcBookId, [...(claims.get(hcBookId) ?? []), { ref, editionId, by }]);
		const unmatched = async (ref: BsBookRef, candidates: number[]) => {
			await links.save({ bookId: ref.bookId, hcBookId: null, state: 'unmatched_bs', candidates: JSON.stringify(candidates), searchKey: searchKeyOf(ref), matchedBy: null });
			this.sample('to_match', ref.bookId, null);
		};
		/** One Hardcover book among several: the one already in the user's Hardcover library, if exactly one is */
		const single = (ids: number[]) => (ids.length === 1 ? ids[0] : ids.filter((id) => entryByHc.has(id)).length === 1 ? ids.find((id) => entryByHc.has(id))! : null);

		for (const ref of todo) {
			const keyHits = identifierKeys(ref).flatMap((k) => hitsByKey.get(k) ?? []);
			const ids = [...new Set(keyHits.map((h) => h.hcBookId))];
			if (ids.length > 0) {
				const id = single(ids);
				if (id === null) await unmatched(ref, ids);
				else {
					const hit = keyHits.find((h) => h.hcBookId === id)!;
					claim(ref, id, entryByHc.get(id)?.editionId ?? hit.editionId, identifierKeys(ref).some((k) => k.startsWith('isbn:') && identifierKeys(hit).includes(k)) ? 'isbn' : 'asin');
				}
				continue;
			}
			// Title and author against the user's own Hardcover library first: no request
			const inLibrary = [...new Set(entries.filter((e) => titleAuthorMatch(ref, e) === 'confident').map((e) => e.hcBookId))];
			if (inLibrary.length === 1) {
				claim(ref, inLibrary[0], entryByHc.get(inLibrary[0])?.editionId ?? null, 'title');
				continue;
			}
			let found;
			try {
				found = await this.lib.search(ref.title, ref.authors);
				this.failStreak = 0;
			} catch (err) {
				this.bookFailed(err, { bookId: ref.bookId, step: 'search' });
				continue;
			}
			const confident = [...new Set(found.filter((h) => titleAuthorMatch(ref, h) === 'confident').map((h) => h.hcBookId))];
			const id = single(confident);
			if (id !== null) claim(ref, id, entryByHc.get(id)?.editionId ?? null, 'title');
			else await unmatched(ref, confident.length > 0 ? confident : found.slice(0, 5).map((h) => h.hcBookId));
		}

		const pairs: Pair[] = [];
		for (const [hcBookId, claimants] of claims) {
			const row = links.byHc(hcBookId);
			if (row && row.state !== 'unmatched_hc') {
				// Already linked to another copy, or removed / skipped by the user: never linked automatically
				for (const c of claimants) {
					if (row.state === 'linked') {
						await links.save({ bookId: c.ref.bookId, hcBookId: null, state: 'other_copy', candidates: JSON.stringify([hcBookId]), searchKey: searchKeyOf(c.ref), matchedBy: null });
						this.sample('other_copy', c.ref.bookId, hcBookId);
					} else await unmatched(c.ref, [hcBookId]);
				}
				continue;
			}
			const { linked, others } = pickLinkedCopy(claimants.map((c) => c.ref));
			const chosen = claimants.find((c) => c.ref === linked)!;
			pairs.push({ ref: linked, hcBookId, entry: entryByHc.get(hcBookId) ?? null, editionId: chosen.editionId, matchedBy: chosen.by, last: null, note: null, created: false });
			for (const o of others) {
				await links.save({ bookId: o.bookId, hcBookId: null, state: 'other_copy', candidates: JSON.stringify([hcBookId]), searchKey: searchKeyOf(o), matchedBy: null });
				this.sample('other_copy', o.bookId, hcBookId);
			}
		}
		return pairs;
	}

	private async matchHardcoverBooks(entries: HcLibraryEntry[], links: LinkIndex, claimedHc: Set<number>, pairedBooks: Set<number>, canAdd: boolean): Promise<Pair[]> {
		const todo = entries.filter((e) => {
			if (claimedHc.has(e.hcBookId) || e.side.statusId === 6) return false;
			const row = links.byHc(e.hcBookId);
			return !row || row.state === 'unmatched_hc';
		});
		if (todo.length === 0) return [];

		const reachable = await loadReachableRefs(this.userId);
		for (const r of reachable) if (!this.bsTitles.has(r.bookId)) this.bsTitles.set(r.bookId, r.title);
		const blocked = new Set<number>(pairedBooks);
		for (const r of links.all()) if (r.bookId !== null && BLOCKING_BS_STATES.includes(r.state)) blocked.add(r.bookId);

		const pairs: Pair[] = [];
		const toCreate: HcLibraryEntry[] = [];
		for (const entry of todo) {
			// "Add as a new book" chosen in To match: created with no second guess
			if (canAdd && links.byHc(entry.hcBookId)?.matchedBy === HARDCOVER_ADD_NEW) {
				toCreate.push(entry);
				continue;
			}
			const m = matchHcEntry(entry, reachable, blocked);
			if (m.kind === 'link') {
				blocked.add(m.ref.bookId);
				let ref = m.ref;
				if (m.by === 'reach') {
					if (!this.preview) {
						try {
							await writePersonal(this.userId, ref.bookId, {});
						} catch (err) {
							this.bookFailed(err, { bookId: ref.bookId, hcBookId: entry.hcBookId, step: 'add_to_library' });
							continue;
						}
					}
					ref = { ...ref, inLibrary: true, status: null, rating: null };
					this.summary.addedToBs++;
					this.sample('add_to_library', ref.bookId, entry.hcBookId);
				}
				pairs.push({ ref, hcBookId: entry.hcBookId, entry, editionId: entry.editionId, matchedBy: m.by, last: null, note: null, created: false });
			} else if (m.kind === 'doubtful' || !canAdd) {
				await links.save({ bookId: null, hcBookId: entry.hcBookId, hcEditionId: entry.editionId, hcUserBookId: entry.userBookId, state: 'unmatched_hc', candidates: JSON.stringify(m.kind === 'doubtful' ? m.candidates : []), matchedBy: null });
				this.sample('to_match', null, entry.hcBookId);
			} else {
				toCreate.push(entry);
			}
		}

		if (toCreate.length > 0) {
			const details = new Map((await this.lib.books(toCreate.map((e) => e.hcBookId))).map((d) => [d.hcBookId, d]));
			for (const entry of toCreate) {
				const d = details.get(entry.hcBookId);
				if (!d) {
					this.summary.errors++;
					continue;
				}
				this.summary.createdInBs++;
				this.sample('create_in_bookshelf', null, entry.hcBookId);
				if (this.preview) continue;
				try {
					const bookId = await createBookFromHardcover(this.userId, d);
					this.bsTitles.set(bookId, d.title);
					const ref: BsBookRef = { bookId, title: d.title, authors: d.authors, isbn13: d.isbn13, isbn10: d.isbn10, asin: d.asin, inLibrary: true, status: null, rating: null, addedAt: new Date().toISOString() };
					pairs.push({ ref, hcBookId: entry.hcBookId, entry, editionId: entry.editionId ?? d.editionId, matchedBy: 'created', last: null, note: null, created: true });
				} catch (err) {
					this.summary.createdInBs--;
					this.bookFailed(err, { hcBookId: entry.hcBookId, step: 'create' });
				}
			}
		}
		return pairs;
	}

	private async editionFor(pair: Pair): Promise<number | null> {
		if (pair.editionId !== null) return pair.editionId;
		const [d] = await this.lib.books([pair.hcBookId]);
		pair.editionId = d?.editionId ?? null;
		return pair.editionId;
	}

	private async syncPair(pair: Pair): Promise<void> {
		const p = this.personal.get(pair.ref.bookId);
		const bs: BsSide = {
			status: pair.ref.status,
			rating: pair.ref.rating,
			startDate: p?.startReadingDate ?? null,
			completedDate: p?.completedDate ?? null,
			updatedAt: p?.updatedAt ?? new Date(0).toISOString()
		};
		const hc: HcSide = pair.entry?.side ?? EMPTY_HC;
		const decision: PairDecision = decidePair({ bs, hc, last: pair.last, hasWishlist: this.hasWishlist, unreadAsOwned: this.unreadAsOwned, hcHasRead: pair.entry?.hasRead ?? false });

		if (pair.created) {
			// A new book takes Hardcover's state as a new book: Want to Read is Wishlist when the
			// instance has it, Owned only is Unread
			const first = bsStatusFromHc(hc, undefined, this.hasWishlist);
			if (first !== 'keep' && first !== 'ignore') {
				const started = first === 'CURRENT' || first === 'READ' || first === 'DNF' || first === 'ON_HOLD';
				decision.toBs.status = first;
				decision.toBs.dates = { startReadingDate: started ? fullOrNull(hc.startedAt) : null, completedDate: first === 'READ' ? fullOrNull(hc.finishedAt) : null };
				decision.nextLast.bsStatus = first;
			}
		}

		const toHc = decision.toHc;
		const toBs = decision.toBs;
		const writesHc = toHc.status !== undefined || 'rating' in toHc || toHc.read !== undefined;
		const writesBs = toBs.status !== undefined || toBs.dates !== undefined || 'rating' in toBs;
		const tally = { addedToHc: 0, updatedOnHc: 0, updatedInBs: 0, leftAsIs: 0 };
		const planned: [string, number | null, number | null][] = [];
		if (decision.notes.length > 0) tally.leftAsIs++;

		// A new pair is recorded before its first write: if a write fails, the next run retries it as
		// a first link (no last-seen state) instead of searching Hardcover for the book again
		const held = this.links!.byBook(pair.ref.bookId);
		if (pair.last === null && !(held?.state === 'linked' && held.hcBookId === pair.hcBookId)) {
			await this.links!.save({ bookId: pair.ref.bookId, hcBookId: pair.hcBookId, hcEditionId: pair.editionId, hcUserBookId: pair.entry?.userBookId ?? null, state: 'linked', matchedBy: pair.matchedBy, lastBsStatus: null, lastBsRating: null, lastHcStatusId: null, lastHcOwned: 0, lastHcRating: null, lastSyncedAt: null, note: null, candidates: null, searchKey: null });
		}

		// ----- Hardcover -----
		let userBookId = pair.entry?.userBookId ?? null;
		if (toHc.status?.kind === 'status') {
			const rating = 'rating' in toHc ? { rating: toHc.rating ?? null } : {};
			if (userBookId !== null) {
				tally.updatedOnHc++;
				planned.push(['update_on_hardcover', pair.ref.bookId, pair.hcBookId]);
				if (!this.preview) await this.lib.updateUserBook(userBookId, { statusId: toHc.status.statusId, ...rating });
			} else {
				tally.addedToHc++;
				planned.push(['add_to_hardcover', pair.ref.bookId, pair.hcBookId]);
				if (!this.preview) {
					const editionId = await this.editionFor(pair);
					const res = await this.lib.insertUserBook({ hcBookId: pair.hcBookId, editionId, statusId: toHc.status.statusId, rating: toHc.rating ?? null, imported: !this.conn.initialSyncDoneAt });
					userBookId = res.userBookId;
				}
			}
		} else if (toHc.status?.kind === 'owned') {
			tally.addedToHc++;
			planned.push(['mark_owned_on_hardcover', pair.ref.bookId, pair.hcBookId]);
			if (!this.preview) {
				const editionId = await this.editionFor(pair);
				if (editionId === null) throw new HardcoverWriteRefused('Hardcover has no edition to mark owned');
				await this.lib.markOwned(editionId);
				if (!this.conn.initialSyncDoneAt) this.ownedThisRun.push(pair.hcBookId);
			}
		}
		if ('rating' in toHc && toHc.status?.kind !== 'status') {
			tally.updatedOnHc++;
			planned.push(['rating_on_hardcover', pair.ref.bookId, pair.hcBookId]);
			if (!this.preview && userBookId !== null) await this.lib.updateUserBook(userBookId, { rating: toHc.rating ?? null });
		}
		if (toHc.read) {
			if (toHc.status === undefined) tally.updatedOnHc++;
			if (!this.preview && userBookId !== null) await this.lib.insertRead(userBookId, { startedAt: toHc.read.startedAt, finishedAt: toHc.read.finishedAt, editionId: pair.editionId });
		}

		// ----- BookShelf -----
		if (writesBs) {
			tally.updatedInBs++;
			planned.push([toBs.status !== undefined ? 'status_in_bookshelf' : 'rating_in_bookshelf', pair.ref.bookId, pair.hcBookId]);
		}
		if (!this.preview) {
			if (toBs.status !== undefined) {
				const statusId = toBs.status === null ? null : (this.statusIds.get(toBs.status) ?? null);
				const finishedToday = toBs.status === 'READ' && toBs.dates?.completedDate === todayInAppTz();
				await applyStatusChange([pair.ref.bookId], statusId, {
					source: 'hardcover_sync',
					userId: this.userId,
					// Explicit: the book's own dates stay, blanks are filled, never today's stamp
					dates: toBs.dates ?? { startReadingDate: bs.startDate, completedDate: bs.completedDate },
					notify: finishedToday
				});
			} else if (toBs.dates) {
				await writePersonal(this.userId, pair.ref.bookId, { startReadingDate: toBs.dates.startReadingDate, completedDate: toBs.dates.completedDate });
			}
			if ('rating' in toBs) await writePersonal(this.userId, pair.ref.bookId, { rating: toBs.rating ?? null });
		}

		// ----- the pair, saved as soon as it is written; counted only once all of it is done -----
		const next = decision.nextLast;
		await this.links!.save({
			bookId: pair.ref.bookId,
			hcBookId: pair.hcBookId,
			hcEditionId: pair.editionId,
			hcUserBookId: userBookId,
			state: 'linked',
			matchedBy: pair.matchedBy,
			lastBsStatus: next.bsStatus,
			lastBsRating: next.bsRating,
			lastHcStatusId: next.hcStatusId,
			lastHcOwned: next.hcOwned ? 1 : 0,
			lastHcRating: next.hcRating,
			lastSyncedAt: new Date().toISOString(),
			note: decision.notes[0] ?? (writesHc || writesBs ? null : pair.note),
			candidates: null,
			searchKey: null
		});
		this.summary.addedToHc += tally.addedToHc;
		this.summary.updatedOnHc += tally.updatedOnHc;
		this.summary.updatedInBs += tally.updatedInBs;
		this.summary.leftAsIs += tally.leftAsIs;
		for (const [action, bookId, hcBookId] of planned) this.sample(action, bookId, hcBookId);
	}
}

// ============================================
// Scheduler and "Sync now"
// ============================================

const HOUR_MS = 60 * 60 * 1000;
const TICK_MS = 60 * 1000;
/** Errors only a reconnect fixes (a token's scopes never change either): no scheduled run until then */
const RECONNECT_ERRORS = ['token_rejected', 'scope_missing', 'decrypt_failed'];

type SchedulerGlobal = typeof globalThis & { __hardcoverScheduler?: ReturnType<typeof setInterval>; __hardcoverTicking?: boolean };

const originUrl = (): string | undefined => (process.env.ORIGIN ?? '').replace(/\/+$/, '') || undefined;

/** Sync on, no reconnect needed, and the last sync run an hour old or more (a Preview is not a sync run) */
function isDue(row: { syncEnabled: number; lastRunAt: string | null; lastRunKind: string | null; lastError: string | null }, now: number): boolean {
	if (row.syncEnabled !== 1 || RECONNECT_ERRORS.includes(row.lastError ?? '')) return false;
	if (row.lastRunAt === null || row.lastRunKind === 'preview') return true;
	return now - Date.parse(row.lastRunAt) >= HOUR_MS;
}

/**
 * One scheduler pass: runs every due user, one after another. A pass still going when the next
 * minute comes makes that tick a no-op. Returns the users it ran.
 */
export async function hardcoverSchedulerTick(now: number = Date.now(), deps: HardcoverSyncDeps = {}): Promise<number[]> {
	const g = globalThis as SchedulerGlobal;
	if (g.__hardcoverTicking) return [];
	g.__hardcoverTicking = true;
	try {
		const cols = { userId: hardcoverConnections.userId, syncEnabled: hardcoverConnections.syncEnabled, lastRunAt: hardcoverConnections.lastRunAt, lastRunKind: hardcoverConnections.lastRunKind, lastError: hardcoverConnections.lastError };
		const due = (await db.select(cols).from(hardcoverConnections).where(eq(hardcoverConnections.syncEnabled, 1))).filter((r) => isDue(r, now));
		const started: number[] = [];
		for (const { userId } of due) {
			// Read again: the user may have turned Sync off, disconnected or synced meanwhile
			const fresh = db.select(cols).from(hardcoverConnections).where(eq(hardcoverConnections.userId, userId)).get();
			if (!fresh || !isDue(fresh, now) || isRunActive(userId)) continue;
			started.push(userId);
			try {
				await runHardcoverSync(userId, { preview: false }, { baseUrl: originUrl(), ...deps });
			} catch (err) {
				log.error('Scheduled Hardcover sync failed', { userId, error: err instanceof Error ? err.message : String(err) });
			}
		}
		return started;
	} finally {
		g.__hardcoverTicking = false;
	}
}

/** Start the background loop (idempotent): every minute, the users whose hourly sync is due */
export function startHardcoverSyncScheduler(): void {
	const g = globalThis as SchedulerGlobal;
	if (g.__hardcoverScheduler) return;
	const interval = setInterval(() => {
		void hardcoverSchedulerTick().catch((err) => log.error('Hardcover scheduler tick failed', { error: err instanceof Error ? err.message : String(err) }));
	}, TICK_MS);
	interval.unref?.();
	g.__hardcoverScheduler = interval;
}

/** "Sync now" / "Preview": starts a run in the background, or says why not */
export function requestHardcoverSync(userId: number, preview: boolean, deps: HardcoverSyncDeps = {}): 'started' | 'already_running' | 'not_connected' {
	if (isRunActive(userId)) return 'already_running';
	const conn = db.select({ id: hardcoverConnections.id }).from(hardcoverConnections).where(eq(hardcoverConnections.userId, userId)).get();
	if (!conn) return 'not_connected';
	// runHardcoverSync marks the run before its first await: a second request sees it at once
	void runHardcoverSync(userId, { preview }, { baseUrl: originUrl(), ...deps }).catch((err) =>
		log.error('Hardcover sync failed', { userId, error: err instanceof Error ? err.message : String(err) })
	);
	return 'started';
}
