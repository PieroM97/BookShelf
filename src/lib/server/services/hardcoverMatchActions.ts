/**
 * The Hardcover "To match" list and what the user decides there (spec: "To match").
 *
 * Every action works on the caller's own link rows only and writes nothing to Hardcover: choosing
 * links the pair (with no last-seen state, so the next run treats it as a first link), marks a
 * book as not on Hardcover / skipped (never asked again), or queues "Add as a new book" for the
 * next run, which creates it the same way as a book it creates by itself.
 */

import { and, asc, eq, inArray, ne, or } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { authors, bookAuthors, books, hardcoverLinks, userBooks, users, HARDCOVER_ADD_NEW, type HardcoverLink, type HardcoverLinkState } from '#lib/server/db/schema.ts';
import { HardcoverTokenRejected } from './hardcoverApi';
import { createHardcoverLibrary, type HardcoverLibraryApi, type HcBookDetails } from './hardcoverLibrary';
import { getHardcoverConnection, openHardcoverToken } from './hardcoverConnectionService';
import { isRunActive } from './hardcoverRunState';
import { reachableBookCond } from './libraryShareService';
import { hasPermission, Permission } from './permissionService';
import { writePersonal } from './personalState';
import { createLogger } from './loggerService';

const log = createLogger('hardcover-match');

export const MATCH_ACTIONS = ['link_hc', 'not_on_hc', 'link_bs', 'add_new', 'skip', 'make_linked_copy', 'relink'] as const;
export type MatchAction = (typeof MATCH_ACTIONS)[number];

export interface MatchInput {
	linkId: number;
	action: MatchAction;
	hcBookId?: number;
	bookId?: number;
	/** a hardcover.app/books/<slug> link */
	hcUrl?: string;
}

export type MatchResult = { ok: true } | { ok: false; status: number; code: string; message: string };

export interface MatchDeps {
	lib?: (token: string) => HardcoverLibraryApi;
}

/** Which decision fits which row */
const ACTIONS_BY_STATE: Partial<Record<HardcoverLinkState, readonly MatchAction[]>> = {
	unmatched_bs: ['link_hc', 'not_on_hc'],
	other_copy: ['link_hc', 'not_on_hc', 'make_linked_copy'],
	unmatched_hc: ['link_bs', 'add_new', 'skip'],
	removed_bs: ['relink'],
	removed_hc: ['relink']
};
const LISTED_STATES = Object.keys(ACTIONS_BY_STATE) as HardcoverLinkState[];

/** A pair the user just made: no last-seen state, so the next run treats it as a first link */
const FRESH_PAIR = {
	matchedBy: 'user',
	lastBsStatus: null,
	lastBsRating: null,
	lastHcStatusId: null,
	lastHcOwned: 0,
	lastHcRating: null,
	lastSyncedAt: null,
	note: null,
	candidates: null,
	searchKey: null
} as const;

const HC_BOOK_URL = /^https?:\/\/(?:www\.)?hardcover\.app\/books\/([A-Za-z0-9][A-Za-z0-9-]*)(?:[/?#]|$)/;

const OK: MatchResult = { ok: true };
const fail = (status: number, code: string, message: string): MatchResult => ({ ok: false, status, code, message });
const isId = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;

function parseIds(json: string | null): number[] {
	if (!json) return [];
	try {
		const v: unknown = JSON.parse(json);
		return Array.isArray(v) ? v.filter(isId) : [];
	} catch {
		return [];
	}
}

async function roleOf(userId: number): Promise<string | null> {
	const [u] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId)).limit(1);
	return u?.role ?? null;
}

/** The book, if this user can reach it; whether it is in their library already */
async function reach(userId: number, bookId: number): Promise<{ inLibrary: boolean } | null> {
	const role = await roleOf(userId);
	const [book] = await db.select({ id: books.id }).from(books).where(and(eq(books.id, bookId), reachableBookCond({ id: userId, role }))).limit(1);
	if (!book) return null;
	const [mine] = await db.select({ id: userBooks.id }).from(userBooks).where(and(eq(userBooks.userId, userId), eq(userBooks.bookId, bookId))).limit(1);
	return { inLibrary: !!mine };
}

function touch(linkId: number, values: Partial<typeof hardcoverLinks.$inferInsert>): void {
	db.update(hardcoverLinks).set({ ...values, updatedAt: new Date().toISOString() }).where(eq(hardcoverLinks.id, linkId)).run();
}

/**
 * Links the row to (bookId, hcBookId). Any other row of the user for either side goes, unless it
 * is a link already: then the pair is refused, the user picks another or makes this copy the
 * linked one.
 */
function linkPair(link: HardcoverLink, bookId: number, hcBookId: number): MatchResult {
	const others = db
		.select()
		.from(hardcoverLinks)
		.where(and(eq(hardcoverLinks.userId, link.userId), ne(hardcoverLinks.id, link.id), or(eq(hardcoverLinks.bookId, bookId), eq(hardcoverLinks.hcBookId, hcBookId))))
		.all();
	const taken = others.find((o) => o.state === 'linked');
	if (taken) {
		return taken.hcBookId === hcBookId
			? fail(409, 'hc_book_linked', 'That Hardcover book is already linked to another copy')
			: fail(409, 'book_linked', 'That book is already linked to another Hardcover book');
	}
	const sameHc = link.hcBookId === hcBookId ? link : others.find((o) => o.hcBookId === hcBookId);
	const now = new Date().toISOString();
	db.transaction((tx) => {
		for (const o of others) tx.delete(hardcoverLinks).where(eq(hardcoverLinks.id, o.id)).run();
		tx.update(hardcoverLinks)
			.set({ ...FRESH_PAIR, state: 'linked', bookId, hcBookId, hcEditionId: sameHc?.hcEditionId ?? null, hcUserBookId: sameHc?.hcUserBookId ?? null, updatedAt: now })
			.where(eq(hardcoverLinks.id, link.id))
			.run();
	});
	return OK;
}

async function hcBookIdFromUrl(userId: number, url: string, deps: MatchDeps): Promise<number | MatchResult> {
	const m = HC_BOOK_URL.exec(url.trim());
	if (!m) return fail(400, 'invalid_url', 'Paste a hardcover.app/books/… link');
	const conn = await getHardcoverConnection(userId);
	if (!conn) return fail(404, 'not_connected', 'Hardcover is not connected');
	let token: string;
	try {
		token = openHardcoverToken(conn);
	} catch {
		return fail(409, 'reconnect', 'Reconnect Hardcover to look up that link');
	}
	// Interactive: no daily reserve, the user is waiting for the answer
	const lib = deps.lib ? deps.lib(token) : createHardcoverLibrary(token, { reserve: 0 });
	try {
		const id = await lib.bookIdBySlug(m[1]);
		return id ?? fail(404, 'hc_book_not_found', 'Hardcover has no book at that link');
	} catch (err) {
		if (err instanceof HardcoverTokenRejected) return fail(409, 'reconnect', 'Reconnect Hardcover to look up that link');
		log.info('Hardcover book link lookup failed', { userId, error: err instanceof Error ? err.name : 'unknown' });
		return fail(502, 'unavailable', 'Hardcover could not be reached. Try again later.');
	}
}

export async function resolveHardcoverMatch(userId: number, input: MatchInput, deps: MatchDeps = {}): Promise<MatchResult> {
	// A run holds the user's links in memory and saves them as it goes
	if (isRunActive(userId)) return fail(409, 'running', 'A Hardcover sync is running. Try again when it ends.');
	const [link] = await db.select().from(hardcoverLinks).where(and(eq(hardcoverLinks.id, input.linkId), eq(hardcoverLinks.userId, userId))).limit(1);
	if (!link) return fail(404, 'not_found', 'Not found');
	if (!ACTIONS_BY_STATE[link.state]?.includes(input.action)) return fail(400, 'invalid_action', 'That choice does not fit this book');

	switch (input.action) {
		case 'not_on_hc':
			touch(link.id, { state: 'ignored_bs', matchedBy: null });
			return OK;

		case 'skip':
			touch(link.id, { state: 'ignored_hc', matchedBy: null });
			return OK;

		case 'add_new':
			if (!hasPermission({ role: await roleOf(userId) }, Permission.ADD_BOOKS)) return fail(403, 'forbidden', 'You cannot add books');
			touch(link.id, { matchedBy: HARDCOVER_ADD_NEW });
			return OK;

		case 'link_hc': {
			let hcBookId = input.hcBookId;
			if (input.hcUrl !== undefined) {
				const found = await hcBookIdFromUrl(userId, input.hcUrl, deps);
				if (typeof found !== 'number') return found;
				hcBookId = found;
			}
			if (!isId(hcBookId)) return fail(400, 'invalid_book', 'Pick a Hardcover book');
			return linkPair(link, link.bookId!, hcBookId);
		}

		case 'link_bs': {
			const bookId = input.bookId;
			if (!isId(bookId)) return fail(400, 'invalid_book', 'Pick a BookShelf book');
			const r = await reach(userId, bookId);
			if (!r) return fail(404, 'book_not_found', 'Book not found');
			const res = linkPair(link, bookId, link.hcBookId!);
			// The book joins the library, as a match from outside it does during a run
			if (res.ok && !r.inLibrary) await writePersonal(userId, bookId, {});
			return res;
		}

		case 'make_linked_copy': {
			const [hcBookId] = parseIds(link.candidates);
			if (!hcBookId) return fail(409, 'no_candidate', 'This copy has no Hardcover book to take over');
			const [current] = await db.select().from(hardcoverLinks).where(and(eq(hardcoverLinks.userId, userId), eq(hardcoverLinks.hcBookId, hcBookId))).limit(1);
			const now = new Date().toISOString();
			db.transaction((tx) => {
				if (current && current.state === 'linked' && current.bookId !== null) {
					// The copy linked so far becomes the other copy; both start afresh
					tx.update(hardcoverLinks)
						.set({ ...FRESH_PAIR, matchedBy: null, state: 'other_copy', hcBookId: null, hcEditionId: null, hcUserBookId: null, candidates: JSON.stringify([hcBookId]), updatedAt: now })
						.where(eq(hardcoverLinks.id, current.id))
						.run();
				} else if (current) {
					tx.delete(hardcoverLinks).where(eq(hardcoverLinks.id, current.id)).run();
				}
				tx.update(hardcoverLinks)
					.set({ ...FRESH_PAIR, state: 'linked', hcBookId, hcEditionId: current?.hcEditionId ?? null, hcUserBookId: current?.hcUserBookId ?? null, updatedAt: now })
					.where(eq(hardcoverLinks.id, link.id))
					.run();
			});
			return OK;
		}

		case 'relink': {
			if (link.bookId === null || link.hcBookId === null) return fail(409, 'book_gone', 'The BookShelf book no longer exists');
			const r = await reach(userId, link.bookId);
			if (!r) return fail(404, 'book_not_found', 'Book not found');
			touch(link.id, { ...FRESH_PAIR, state: 'linked' });
			if (!r.inLibrary) await writePersonal(userId, link.bookId, {});
			return OK;
		}
	}
}

// ============================================
// The list
// ============================================

export interface BsBookCard {
	id: number;
	title: string;
	authors: string[];
	coverImageUrl: string | null;
}

export interface HcBookCard {
	id: number;
	/** null when Hardcover could not be reached or does not know the book */
	title: string | null;
	authors: string[];
	slug: string | null;
	year: number | null;
	coverUrl: string | null;
}

export interface MatchItem {
	linkId: number;
	state: HardcoverLinkState;
	actions: readonly MatchAction[];
	book: BsBookCard | null;
	hc: HcBookCard | null;
	/** BookShelf book waiting: the Hardcover books it may be */
	hcCandidates: HcBookCard[];
	/** Hardcover book waiting: the BookShelf books it may be */
	bsCandidates: BsBookCard[];
	/** "Add as a new book" chosen: the next run creates it */
	queued: 'add_new' | null;
}

async function bsCards(ids: number[]): Promise<Map<number, BsBookCard>> {
	const out = new Map<number, BsBookCard>();
	if (ids.length === 0) return out;
	for (const b of await db.select({ id: books.id, title: books.title, coverImageUrl: books.coverImageUrl }).from(books).where(inArray(books.id, ids))) {
		out.set(b.id, { id: b.id, title: b.title, authors: [], coverImageUrl: b.coverImageUrl });
	}
	const rows = await db
		.select({ bookId: bookAuthors.bookId, name: authors.name })
		.from(bookAuthors)
		.innerJoin(authors, eq(authors.id, bookAuthors.authorId))
		.where(inArray(bookAuthors.bookId, ids))
		.orderBy(asc(bookAuthors.displayOrder), asc(bookAuthors.id));
	for (const r of rows) out.get(r.bookId)?.authors.push(r.name);
	return out;
}

/** Hardcover titles for the cards, in one read; an empty map (and false) when Hardcover cannot answer */
async function hcDetails(userId: number, ids: number[], deps: MatchDeps): Promise<{ details: Map<number, HcBookDetails>; reachable: boolean }> {
	const details = new Map<number, HcBookDetails>();
	if (ids.length === 0) return { details, reachable: true };
	const conn = await getHardcoverConnection(userId);
	if (!conn) return { details, reachable: false };
	try {
		const token = openHardcoverToken(conn);
		const lib = deps.lib ? deps.lib(token) : createHardcoverLibrary(token, { reserve: 0 });
		for (const d of await lib.books(ids)) details.set(d.hcBookId, d);
		return { details, reachable: true };
	} catch (err) {
		log.info('Hardcover titles for To match not available', { userId, error: err instanceof Error ? err.name : 'unknown' });
		return { details, reachable: false };
	}
}

export async function listHardcoverMatches(userId: number, deps: MatchDeps = {}): Promise<{ items: MatchItem[]; hardcoverReachable: boolean }> {
	const rows = await db.select().from(hardcoverLinks).where(and(eq(hardcoverLinks.userId, userId), inArray(hardcoverLinks.state, LISTED_STATES))).orderBy(asc(hardcoverLinks.id));
	const hcSide = (r: HardcoverLink) => r.state === 'unmatched_hc';
	const bsIds = new Set<number>();
	const hcIds = new Set<number>();
	for (const r of rows) {
		if (r.bookId !== null) bsIds.add(r.bookId);
		if (r.hcBookId !== null) hcIds.add(r.hcBookId);
		for (const id of parseIds(r.candidates)) (hcSide(r) ? bsIds : hcIds).add(id);
	}
	const [bs, hc] = await Promise.all([bsCards([...bsIds]), hcDetails(userId, [...hcIds], deps)]);
	const hcCard = (id: number): HcBookCard => {
		const d = hc.details.get(id);
		return { id, title: d?.title ?? null, authors: d?.authors ?? [], slug: d?.slug ?? null, year: d?.year ?? null, coverUrl: d?.coverUrl ?? null };
	};
	const items = rows.map((r): MatchItem => {
		const candidates = parseIds(r.candidates);
		return {
			linkId: r.id,
			state: r.state,
			actions: ACTIONS_BY_STATE[r.state] ?? [],
			book: r.bookId !== null ? (bs.get(r.bookId) ?? null) : null,
			hc: r.hcBookId !== null ? hcCard(r.hcBookId) : null,
			hcCandidates: hcSide(r) ? [] : candidates.map(hcCard),
			bsCandidates: hcSide(r) ? candidates.map((id) => bs.get(id)).filter((c): c is BsBookCard => !!c) : [],
			queued: r.state === 'unmatched_hc' && r.matchedBy === HARDCOVER_ADD_NEW ? 'add_new' : null
		};
	});
	return { items, hardcoverReachable: hc.reachable };
}
