/**
 * Hardcover library sync: the queries and mutations it needs, typed and behind one interface
 * (HardcoverLibraryApi) so the run can be tested against an in-memory fake.
 *
 * Shapes checked against the real API on 2027-01-01 (spec, "First step results"). Only the user's
 * own library is read; ownership is the user's list named "Owned" (edition_owned adds to it).
 */

import { hcPost, HardcoverQueryError, HardcoverUnavailable, type HcCallOptions } from './hardcoverApi';
import { authorsOf, EDITIONS_QUERY, editionsWhere, pickWork, type HcLookup, type RawContribution, type RawEditionHit } from './hardcoverLookup';
import type { HcSide, HcStatusId } from './hardcoverSyncRules';

/** A mutation Hardcover answered with an error (or nothing): about this book, not the connection */
export class HardcoverWriteRefused extends HardcoverQueryError {
	constructor(message: string) {
		super(message);
		this.name = 'HardcoverWriteRefused';
	}
}

const PAGE = 100;
const IDS_PER_REQUEST = 100;

export interface HcIdentifiers {
	isbn13: string[];
	isbn10: string[];
	asin: string[];
}

export interface HcLibraryEntry {
	hcBookId: number;
	editionId: number | null;
	/** null: owned with no user_book */
	userBookId: number | null;
	side: HcSide;
	/** a read (dates) exists on the user_book */
	hasRead: boolean;
	title: string;
	altTitles: string[];
	authors: string[];
	identifiers: HcIdentifiers;
}

export interface HcBookDetails {
	hcBookId: number;
	editionId: number | null;
	title: string;
	altTitles: string[];
	authors: string[];
	description: string | null;
	year: number | null;
	isbn13: string | null;
	isbn10: string | null;
	asin: string | null;
	coverUrl: string | null;
	series: { name: string; position: number | null } | null;
	slug: string;
	/** The book's page count, else its default physical edition's */
	pages: number | null;
}

export interface HcEditionHit {
	editionId: number;
	hcBookId: number;
	isbn13: string | null;
	isbn10: string | null;
	asin: string | null;
}

export interface HcSearchHit {
	hcBookId: number;
	title: string;
	altTitles: string[];
	authors: string[];
}

type WritableStatus = 1 | 2 | 3 | 4 | 5;

export interface HardcoverLibraryApi {
	me(): Promise<{ id: number; username: string }>;
	/** Read scopes the token lacks (read:me, read:library, read:lists, read:catalog); [] when none */
	checkScopes(): Promise<string[]>;
	library(hcUserId: number): Promise<HcLibraryEntry[]>;
	editionsByIdentifiers(ids: HcIdentifiers): Promise<HcEditionHit[]>;
	/**
	 * The work an edition with this title and one of these authors is filed under (most read wins, a
	 * stray filing skipped: hardcoverLookup.pickWork), as the one hit; else a search for "<title>
	 * <first author>", 5 hits.
	 */
	search(title: string, authors: string[]): Promise<HcSearchHit[]>;
	books(ids: number[]): Promise<HcBookDetails[]>;
	bookIdBySlug(slug: string): Promise<number | null>;
	insertUserBook(o: { hcBookId: number; editionId: number | null; statusId: WritableStatus; rating: number | null; imported: boolean; firstStartedReadingDate?: string | null; lastReadDate?: string | null }): Promise<{ userBookId: number; updatedAt: string | null }>;
	updateUserBook(userBookId: number, o: { statusId?: WritableStatus; rating?: number | null }): Promise<{ updatedAt: string | null }>;
	insertRead(userBookId: number, r: { startedAt: string | null; finishedAt: string | null; editionId: number | null }): Promise<void>;
	markOwned(editionId: number): Promise<void>;
	/** ListActivity ids of these books created at or after sinceIso (the first sync's own) */
	ownedActivitiesSince(bookIds: number[], sinceIso: string): Promise<number[]>;
	deleteActivities(ids: number[]): Promise<void>;
	readonly dailyRemaining: number | null;
}

// ----- raw shapes (only the fields asked for) -----
interface RawBookRef { title?: string | null; alternative_titles?: string[] | null; contributions?: RawContribution[] | null }
interface RawEdition { isbn_13?: string | null; isbn_10?: string | null; asin?: string | null; pages?: number | null }
interface RawUserBook {
	id: number;
	book_id: number;
	edition_id: number | null;
	status_id: number;
	rating: number | string | null;
	updated_at: string | null;
	first_started_reading_date: string | null;
	last_read_date: string | null;
	user_book_reads?: { started_at: string | null; finished_at: string | null }[] | null;
	book?: RawBookRef | null;
	edition?: RawEdition | null;
}
interface RawListBook { book_id: number; edition_id: number | null; book?: RawBookRef | null; edition?: RawEdition | null }
interface RawBook extends RawBookRef {
	id: number;
	slug?: string | null;
	description?: string | null;
	release_year?: number | null;
	pages?: number | null;
	cached_image?: { url?: string | null } | null;
	default_physical_edition_id?: number | null;
	default_ebook_edition_id?: number | null;
	default_audio_edition_id?: number | null;
	default_physical_edition?: RawEdition | null;
	featured_book_series?: { position?: number | null; series?: { name?: string | null } | null } | null;
}

const BOOK_REF = 'title alternative_titles contributions { contribution author { name } }';
const EDITION_IDS = 'isbn_13 isbn_10 asin';

const LIBRARY_QUERY = `query Library($u: Int!, $limit: Int!, $offset: Int!) {
	user_books(where: {user_id: {_eq: $u}}, order_by: {id: asc}, limit: $limit, offset: $offset) {
		id book_id edition_id status_id rating updated_at first_started_reading_date last_read_date
		user_book_reads(order_by: {id: desc}, limit: 1) { started_at finished_at }
		book { ${BOOK_REF} }
		edition { ${EDITION_IDS} }
	}
}`;
const OWNED_QUERY = `query Owned($u: Int!, $limit: Int!, $offset: Int!) {
	lists(where: {user_id: {_eq: $u}, name: {_eq: "Owned"}}, limit: 1) {
		id
		list_books(order_by: {id: asc}, limit: $limit, offset: $offset) { book_id edition_id book { ${BOOK_REF} } edition { ${EDITION_IDS} } }
	}
}`;

/** A page count above zero; anything else null */
function pageCountOf(value: number | null | undefined): number | null {
	return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null;
}

/** A Hardcover date or timestamp as YYYY-MM-DD; anything else null */
function day(value: string | null | undefined): string | null {
	if (!value) return null;
	const m = /^(\d{4}-\d{2}-\d{2})/.exec(value);
	return m ? m[1] : null;
}

function rating(value: number | string | null | undefined): number | null {
	if (value === null || value === undefined || value === '') return null;
	const n = Number(value);
	return Number.isFinite(n) ? n : null;
}

function identifiersOf(...editions: (RawEdition | null | undefined)[]): HcIdentifiers {
	const ids: HcIdentifiers = { isbn13: [], isbn10: [], asin: [] };
	const add = (list: string[], v: string | null | undefined) => {
		if (v && !list.includes(v)) list.push(v);
	};
	for (const e of editions) {
		add(ids.isbn13, e?.isbn_13);
		add(ids.isbn10, e?.isbn_10);
		add(ids.asin, e?.asin);
	}
	return ids;
}

const STATUS_IDS = new Set([1, 2, 3, 4, 5, 6]);

export function createHardcoverLibrary(token: string, opts: HcCallOptions = {}): HardcoverLibraryApi {
	let dailyRemaining: number | null = null;
	let meCache: { id: number; username: string } | null = null;

	async function call<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
		const res = await hcPost<T>(token, query, variables, opts);
		if (res.dailyRemaining !== null) dailyRemaining = res.dailyRemaining;
		return res.data;
	}

	function mutationResult<T extends { error?: string | null }>(value: T | null | undefined, what: string): T {
		if (!value) throw new HardcoverWriteRefused(`Hardcover returned nothing for ${what}`);
		if (value.error) throw new HardcoverWriteRefused(`Hardcover refused ${what}: ${value.error}`);
		return value;
	}

	async function pages<T>(fetchPage: (offset: number) => Promise<T[]>): Promise<T[]> {
		const all: T[] = [];
		for (let offset = 0; ; offset += PAGE) {
			const rows = await fetchPage(offset);
			all.push(...rows);
			if (rows.length < PAGE) return all;
		}
	}

	const api: HardcoverLibraryApi = {
		get dailyRemaining() {
			return dailyRemaining;
		},

		async me() {
			if (meCache) return meCache;
			const data = await call<{ me?: { id: number; username: string | null }[] | null }>('query Me { me { id username } }');
			const row = data.me?.[0];
			if (!row) throw new HardcoverUnavailable('Hardcover did not say who this token belongs to');
			meCache = { id: row.id, username: row.username ?? '' };
			return meCache;
		},

		async checkScopes() {
			try {
				await call('query Scopes { me { id } user_books(limit: 1) { id } lists(limit: 1) { id } user_book_statuses(limit: 1) { id } }');
				return [];
			} catch (e) {
				if (e instanceof Error && e.name === 'HardcoverScopeMissing') return (e as Error & { scopes: string[] }).scopes;
				throw e;
			}
		},

		async library(hcUserId) {
			const userBooks = await pages((offset) => call<{ user_books?: RawUserBook[] }>(LIBRARY_QUERY, { u: hcUserId, limit: PAGE, offset }).then((d) => d.user_books ?? []));
			const owned = await pages((offset) => call<{ lists?: { list_books?: RawListBook[] }[] }>(OWNED_QUERY, { u: hcUserId, limit: PAGE, offset }).then((d) => d.lists?.[0]?.list_books ?? []));
			const ownedByBook = new Map(owned.map((lb) => [lb.book_id, lb]));

			const entries: HcLibraryEntry[] = userBooks.map((ub) => {
				const read = ub.user_book_reads?.[0] ?? null;
				const statusId = (STATUS_IDS.has(ub.status_id) ? ub.status_id : 1) as HcStatusId;
				return {
					hcBookId: ub.book_id,
					editionId: ub.edition_id ?? ownedByBook.get(ub.book_id)?.edition_id ?? null,
					userBookId: ub.id,
					side: {
						statusId,
						owned: ownedByBook.has(ub.book_id),
						rating: rating(ub.rating),
						startedAt: day(read?.started_at) ?? day(ub.first_started_reading_date),
						finishedAt: day(read?.finished_at) ?? day(ub.last_read_date),
						updatedAt: ub.updated_at ?? null
					},
					hasRead: !!read,
					title: ub.book?.title ?? '',
					altTitles: ub.book?.alternative_titles ?? [],
					authors: authorsOf(ub.book?.contributions),
					identifiers: identifiersOf(ub.edition, ownedByBook.get(ub.book_id)?.edition)
				};
			});
			const held = new Set(userBooks.map((ub) => ub.book_id));
			for (const lb of owned) {
				if (held.has(lb.book_id)) continue;
				held.add(lb.book_id);
				entries.push({
					hcBookId: lb.book_id,
					editionId: lb.edition_id ?? null,
					userBookId: null,
					side: { statusId: null, owned: true, rating: null, startedAt: null, finishedAt: null, updatedAt: null },
					hasRead: false,
					title: lb.book?.title ?? '',
					altTitles: lb.book?.alternative_titles ?? [],
					authors: authorsOf(lb.book?.contributions),
					identifiers: identifiersOf(lb.edition)
				});
			}
			return entries;
		},

		async editionsByIdentifiers(ids) {
			const all = [
				...ids.isbn13.map((v) => ['isbn13', v] as const),
				...ids.isbn10.map((v) => ['isbn10', v] as const),
				...ids.asin.map((v) => ['asin', v] as const)
			];
			const hits: HcEditionHit[] = [];
			for (let i = 0; i < all.length; i += IDS_PER_REQUEST) {
				const chunk = all.slice(i, i + IDS_PER_REQUEST);
				const pick = (k: 'isbn13' | 'isbn10' | 'asin') => chunk.filter(([kind]) => kind === k).map(([, v]) => v);
				const data = await call<{ editions?: { id: number; book_id: number; isbn_13: string | null; isbn_10: string | null; asin: string | null }[] }>(
					`query Editions($isbn13: [String!], $isbn10: [String!], $asin: [String!]) {
						editions(where: {_or: [{isbn_13: {_in: $isbn13}}, {isbn_10: {_in: $isbn10}}, {asin: {_in: $asin}}]}) { id book_id isbn_13 isbn_10 asin }
					}`,
					{ isbn13: pick('isbn13'), isbn10: pick('isbn10'), asin: pick('asin') }
				);
				for (const e of data.editions ?? []) hits.push({ editionId: e.id, hcBookId: e.book_id, isbn13: e.isbn_13, isbn10: e.isbn_10, asin: e.asin });
			}
			return hits;
		},

		async search(title, authors) {
			// Italian editions are filed under the original work, which a search for the Italian title misses
			const lookup: HcLookup = { isbn13: null, isbn10: null, title, authors };
			const where = editionsWhere(lookup);
			if (where) {
				const found = await call<{ editions?: RawEditionHit[] }>(EDITIONS_QUERY, { where });
				const work = pickWork(found.editions ?? [], lookup);
				if (work) return [{ hcBookId: work.id, title: work.title, altTitles: work.altTitles, authors: work.authors }];
			}
			const q = [title, authors[0]].filter(Boolean).join(' ');
			const data = await call<{ search?: { results?: { hits?: { document: { id: string | number; title?: string; alternative_titles?: string[]; author_names?: string[] } }[] } } }>(
				'query Search($q: String!, $perPage: Int!) { search(query: $q, query_type: "Book", per_page: $perPage, page: 1) { results } }',
				{ q, perPage: 5 }
			);
			return (data.search?.results?.hits ?? [])
				.map((h) => ({ hcBookId: Number(h.document.id), title: h.document.title ?? '', altTitles: h.document.alternative_titles ?? [], authors: h.document.author_names ?? [] }))
				.filter((h) => Number.isInteger(h.hcBookId) && h.hcBookId > 0);
		},

		async books(ids) {
			const out: HcBookDetails[] = [];
			for (let i = 0; i < ids.length; i += IDS_PER_REQUEST) {
				const data = await call<{ books?: RawBook[] }>(
					`query Books($ids: [Int!]) {
						books(where: {id: {_in: $ids}}) {
							id slug ${BOOK_REF} description release_year pages cached_image
							default_physical_edition_id default_ebook_edition_id default_audio_edition_id
							default_physical_edition { ${EDITION_IDS} pages }
							featured_book_series { position series { name } }
						}
					}`,
					{ ids: ids.slice(i, i + IDS_PER_REQUEST) }
				);
				for (const b of data.books ?? []) {
					const seriesName = b.featured_book_series?.series?.name?.trim();
					out.push({
						hcBookId: b.id,
						editionId: b.default_physical_edition_id ?? b.default_ebook_edition_id ?? b.default_audio_edition_id ?? null,
						title: b.title ?? '',
						altTitles: b.alternative_titles ?? [],
						authors: authorsOf(b.contributions),
						description: b.description ?? null,
						year: b.release_year ?? null,
						isbn13: b.default_physical_edition?.isbn_13 ?? null,
						isbn10: b.default_physical_edition?.isbn_10 ?? null,
						asin: b.default_physical_edition?.asin ?? null,
						coverUrl: b.cached_image?.url ?? null,
						series: seriesName ? { name: seriesName, position: b.featured_book_series?.position ?? null } : null,
						slug: b.slug ?? '',
						pages: pageCountOf(b.pages) ?? pageCountOf(b.default_physical_edition?.pages)
					});
				}
			}
			return out;
		},

		async bookIdBySlug(slug) {
			const data = await call<{ books?: { id: number }[] }>('query Slug($slug: String!) { books(where: {slug: {_eq: $slug}}, limit: 1) { id } }', { slug });
			return data.books?.[0]?.id ?? null;
		},

		async insertUserBook(o) {
			const object: Record<string, unknown> = { book_id: o.hcBookId };
			if (o.editionId !== null) object.edition_id = o.editionId;
			object.status_id = o.statusId;
			if (o.rating !== null) object.rating = o.rating;
			object.imported = o.imported;
			if (o.firstStartedReadingDate) object.first_started_reading_date = o.firstStartedReadingDate;
			if (o.lastReadDate) object.last_read_date = o.lastReadDate;
			const data = await call<{ insert_user_book?: { id: number | null; error?: string | null; user_book?: { id: number; updated_at?: string | null } | null } }>(
				'mutation Insert($object: UserBookCreateInput!) { insert_user_book(object: $object) { id error user_book { id updated_at } } }',
				{ object }
			);
			const r = mutationResult(data.insert_user_book, 'adding the book');
			const userBookId = r.user_book?.id ?? r.id;
			if (!userBookId) throw new HardcoverWriteRefused('Hardcover did not return the new user_book');
			return { userBookId, updatedAt: r.user_book?.updated_at ?? null };
		},

		async updateUserBook(userBookId, o) {
			const object: Record<string, unknown> = {};
			if (o.statusId !== undefined) object.status_id = o.statusId;
			if ('rating' in o) object.rating = o.rating ?? null;
			const data = await call<{ update_user_book?: { id: number | null; error?: string | null; user_book?: { updated_at?: string | null } | null } }>(
				'mutation Update($id: Int!, $object: UserBookUpdateInput!) { update_user_book(id: $id, object: $object) { id error user_book { updated_at } } }',
				{ id: userBookId, object }
			);
			const r = mutationResult(data.update_user_book, 'updating the book');
			return { updatedAt: r.user_book?.updated_at ?? null };
		},

		async insertRead(userBookId, r) {
			const read: Record<string, unknown> = { started_at: r.startedAt, finished_at: r.finishedAt };
			if (r.editionId !== null) read.edition_id = r.editionId;
			const data = await call<{ insert_user_book_read?: { id: number | null; error?: string | null } }>(
				'mutation Read($id: Int!, $read: DatesReadInput!) { insert_user_book_read(user_book_id: $id, user_book_read: $read) { id error } }',
				{ id: userBookId, read }
			);
			mutationResult(data.insert_user_book_read, 'adding the reading dates');
		},

		async markOwned(editionId) {
			const data = await call<{ edition_owned?: { id: number | null } | null }>('mutation Owned($id: Int!) { edition_owned(id: $id) { id } }', { id: editionId });
			if (!data.edition_owned) throw new HardcoverWriteRefused('Hardcover did not mark the edition owned');
		},

		async ownedActivitiesSince(bookIds, sinceIso) {
			if (bookIds.length === 0) return [];
			const { id: u } = await api.me();
			const ids: number[] = [];
			for (let i = 0; i < bookIds.length; i += IDS_PER_REQUEST) {
				const data = await call<{ activities?: { id: number }[] }>(
					`query OwnedActivities($u: Int!, $books: [Int!], $since: timestamptz!) {
						activities(where: {user_id: {_eq: $u}, event: {_eq: "ListActivity"}, book_id: {_in: $books}, created_at: {_gte: $since}}) { id }
					}`,
					{ u, books: bookIds.slice(i, i + IDS_PER_REQUEST), since: sinceIso }
				);
				ids.push(...(data.activities ?? []).map((a) => a.id));
			}
			return ids;
		},

		async deleteActivities(ids) {
			for (let i = 0; i < ids.length; i += IDS_PER_REQUEST) {
				await call('mutation DeleteActivities($ids: [Int!]) { delete_activities(where: {id: {_in: $ids}}) { affected_rows } }', { ids: ids.slice(i, i + IDS_PER_REQUEST) });
			}
		}
	};
	return api;
}
