/**
 * Hardcover catalog client for "Not in your library yet" (similar books from outside the library).
 *
 * Catalog data only (books, editions, search, taggable_counts): Hardcover's terms forbid using other
 * users' data (lists, vibes, libraries, reviews), and aggregate data must be credited to Hardcover.
 * The token stays on the server. Requests are spaced 1.1 s apart across the whole server (free plan:
 * 60 a minute, burst 10); a 429 waits the seconds Hardcover states and is retried once. Every other
 * failure is a HardcoverUnavailable, which callers turn into "no strip".
 */

import { APP_CONFIG } from '#lib/config/app.ts';
import { personNameKey } from '#lib/utils/nameNormalization.ts';

const API_URL = 'https://api.hardcover.app/v1/graphql';
const MIN_GAP_MS = 1100;
const TIMEOUT_MS = 20_000;
const SPOILER_CUT = 0.3;
const TOP_PER_CATEGORY = 3;
const MAX_PAIRS = 3;
const CANDIDATES_PER_QUERY = 40;
/** A 429 asking for a longer wait is a failure (saved, retried a day later), never a request left hanging */
const MAX_RETRY_WAIT_S = 10;

export type HcTagCategory = 'genre' | 'mood';
export interface HcTag { tagId: number; tag: string; category: HcTagCategory; count: number }
export interface HcBookRef {
	id: number;
	slug: string;
	title: string;
	altTitles: string[];
	authors: string[];
	year: number | null;
	description: string | null;
	coverUrl: string | null;
	isbn13: string | null;
	isbn10: string | null;
}
export interface HcCandidate extends HcBookRef {
	usersCount: number;
	rating: number | null;
	tags: HcTag[];
	series: { id: number; name: string; position: number | null; firstVolume: HcBookRef | null } | null;
	localEdition: { title: string; isbn13: string | null; isbn10: string | null } | null;
}
export interface HcSource { id: number; title: string; altTitles: string[]; authors: string[]; seriesIds: number[]; tags: HcTag[] }
export class HardcoverUnavailable extends Error {}
export interface HcClient {
	/** null = no confident match */
	findBook(q: { isbn13: string | null; isbn10: string | null; title: string; authors: string[] }): Promise<number | null>;
	source(bookId: number): Promise<HcSource>;
	candidates(source: HcSource, language: string | null): Promise<HcCandidate[]>;
	/** top-level fields spent so far by this client */
	readonly spent: number;
}
export interface HcClientOptions {
	sleep?: (ms: number) => Promise<void>;
}

/** Title matching key: case, accents, apostrophes, punctuation and spaces ignored; '' never matches */
export function hcTitleKey(title: string | null | undefined): string {
	if (!title) return '';
	return title.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

// ----- raw response shapes (only the fields asked for) -----
interface RawContribution { contribution?: string | null; author?: { name?: string | null } | null }
interface RawRef {
	id: number;
	slug?: string | null;
	title?: string | null;
	alternative_titles?: string[] | null;
	release_year?: number | null;
	description?: string | null;
	cached_image?: { url?: string | null } | null;
	contributions?: RawContribution[] | null;
	default_physical_edition?: { isbn_13?: string | null; isbn_10?: string | null } | null;
}
interface RawCachedTag { tag?: string; count?: number; spoilerRatio?: number | null }
interface RawCandidate extends RawRef {
	rating?: number | null;
	users_count?: number | null;
	cached_tags?: Record<string, RawCachedTag[] | undefined> | null;
	featured_book_series?: {
		position?: number | null;
		series?: { id: number; name?: string | null; book_series?: { book?: RawRef | null }[] | null } | null;
	} | null;
	editions?: { title?: string | null; isbn_13?: string | null; isbn_10?: string | null }[] | null;
}
interface RawSearchDoc { id: string | number; title?: string; alternative_titles?: string[]; author_names?: string[]; users_count?: number }

const REF_FIELDS = `id slug title alternative_titles release_year description cached_image
	contributions { contribution author { name } }
	default_physical_edition { isbn_13 isbn_10 }`;
const CANDIDATE_FIELDS = `${REF_FIELDS} rating users_count cached_tags
	featured_book_series { position series { id name
		book_series(where: {position: {_eq: 1}, compilation: {_eq: false}}, order_by: {book: {users_count: desc}}, limit: 1) { book { ${REF_FIELDS} } }
	} }
	editions(where: {language: {code2: {_eq: $lang}}}, limit: 1) { title isbn_13 isbn_10 }`;

type PaceGlobal = typeof globalThis & { __hardcoverPace?: { last: number; chain: Promise<void> } };

/** Request starts spaced MIN_GAP_MS apart across the server (survives dev HMR via globalThis) */
function pace(sleep: (ms: number) => Promise<void>): Promise<void> {
	const g = globalThis as PaceGlobal;
	const st = (g.__hardcoverPace ??= { last: 0, chain: Promise.resolve() });
	const turn = st.chain.then(async () => {
		const wait = st.last + MIN_GAP_MS - Date.now();
		if (wait > 0) await sleep(wait);
		st.last = Date.now();
	});
	st.chain = turn.catch(() => undefined);
	return turn;
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function authorsOf(contributions: RawContribution[] | null | undefined): string[] {
	const names: string[] = [];
	for (const c of contributions ?? []) {
		if (c.contribution != null && c.contribution !== 'Author') continue;
		const name = c.author?.name?.trim();
		if (name && !names.includes(name)) names.push(name);
	}
	return names;
}

function toRef(raw: RawRef): HcBookRef {
	return {
		id: raw.id,
		slug: raw.slug ?? String(raw.id),
		title: raw.title ?? '',
		altTitles: raw.alternative_titles ?? [],
		authors: authorsOf(raw.contributions),
		year: raw.release_year ?? null,
		description: raw.description ?? null,
		coverUrl: raw.cached_image?.url ?? null,
		isbn13: raw.default_physical_edition?.isbn_13 ?? null,
		isbn10: raw.default_physical_edition?.isbn_10 ?? null
	};
}

function cachedTags(raw: RawCandidate['cached_tags']): HcTag[] {
	const out: HcTag[] = [];
	for (const [key, category] of [['Genre', 'genre'], ['Mood', 'mood']] as const) {
		for (const t of raw?.[key] ?? []) {
			if (!t.tag || (t.spoilerRatio ?? 0) > SPOILER_CUT) continue;
			out.push({ tagId: 0, tag: t.tag, category, count: t.count ?? 0 });
		}
	}
	return out.sort((a, b) => b.count - a.count);
}

function toCandidate(raw: RawCandidate): HcCandidate {
	const fs = raw.featured_book_series;
	const first = fs?.series?.book_series?.[0]?.book;
	const local = raw.editions?.[0];
	return {
		...toRef(raw),
		usersCount: raw.users_count ?? 0,
		rating: raw.rating ?? null,
		tags: cachedTags(raw.cached_tags),
		series: fs?.series
			? { id: fs.series.id, name: fs.series.name ?? '', position: fs.position ?? null, firstVolume: first ? toRef(first) : null }
			: null,
		localEdition: local?.title ? { title: local.title, isbn13: local.isbn_13 ?? null, isbn10: local.isbn_10 ?? null } : null
	};
}

const cleanIsbn = (isbn: string | null) => (isbn ? isbn.replace(/[^0-9Xx]/g, '').toUpperCase() : '');

/** Tag pairs for the candidate queries: genre pairs among the top genres, topped up with genre + mood */
function tagSets(tags: HcTag[]): number[][] {
	const top = (category: HcTagCategory) =>
		tags.filter((t) => t.category === category).sort((a, b) => b.count - a.count).slice(0, TOP_PER_CATEGORY).map((t) => t.tagId);
	const genres = top('genre');
	const moods = top('mood');
	const pairs: number[][] = [];
	for (let i = 0; i < genres.length; i++) for (let j = i + 1; j < genres.length; j++) pairs.push([genres[i], genres[j]]);
	for (const g of genres.slice(0, 2)) if (pairs.length < MAX_PAIRS && moods[0] !== undefined) pairs.push([g, moods[0]]);
	if (pairs.length > 0) return pairs.slice(0, MAX_PAIRS);
	const single = genres[0] ?? moods[0];
	return single === undefined ? [] : [[single]];
}

export function createHardcoverClient(token: string, fetchImpl: typeof fetch = fetch, opts: HcClientOptions = {}): HcClient {
	const sleep = opts.sleep ?? realSleep;
	const bearer = token.trim().replace(/^Bearer\s+/i, '');
	let spent = 0;

	async function gql<T>(query: string, variables: Record<string, unknown>, fields: number): Promise<T> {
		spent += fields;
		for (let attempt = 0; ; attempt++) {
			await pace(sleep);
			let res: Response;
			let text: string;
			try {
				res = await fetchImpl(API_URL, {
					method: 'POST',
					headers: {
						'content-type': 'application/json',
						accept: 'application/json',
						authorization: `Bearer ${bearer}`,
						'user-agent': `BookShelf/${APP_CONFIG.version} (self-hosted; similar books)`
					},
					body: JSON.stringify({ query, variables }),
					signal: AbortSignal.timeout(TIMEOUT_MS)
				});
				text = await res.text();
			} catch (e) {
				throw new HardcoverUnavailable(`Hardcover request failed: ${e instanceof Error ? e.name : 'error'}`);
			}
			if (res.status === 429) {
				const secs = Number(/in (\d+) second/i.exec(text)?.[1] ?? 5);
				if (attempt > 0 || secs > MAX_RETRY_WAIT_S) throw new HardcoverUnavailable(`Hardcover rate limit (retry in ${secs} s)`);
				await sleep((secs + 1) * 1000);
				continue;
			}
			if (!res.ok) throw new HardcoverUnavailable(`Hardcover answered HTTP ${res.status}`);
			let json: { data?: T; errors?: unknown; error?: unknown };
			try {
				json = JSON.parse(text);
			} catch {
				throw new HardcoverUnavailable('Hardcover sent an unreadable answer');
			}
			if (json.errors || json.error || !json.data) throw new HardcoverUnavailable('Hardcover refused the query');
			return json.data;
		}
	}

	async function byIsbn(column: 'isbn_13' | 'isbn_10', isbn: string): Promise<number | null> {
		const d = await gql<{ editions: { book_id: number | null }[] }>(
			`query($isbn: String!) { editions(where: {${column}: {_eq: $isbn}, book_id: {_is_null: false}}, limit: 1) { book_id } }`,
			{ isbn },
			1
		);
		return d.editions[0]?.book_id ?? null;
	}

	return {
		get spent() {
			return spent;
		},

		async findBook({ isbn13, isbn10, title, authors }) {
			const i13 = cleanIsbn(isbn13);
			if (i13.length === 13) {
				const id = await byIsbn('isbn_13', i13);
				if (id !== null) return id;
			}
			const i10 = cleanIsbn(isbn10);
			if (i10.length === 10) {
				const id = await byIsbn('isbn_10', i10);
				if (id !== null) return id;
			}
			const titleKey = hcTitleKey(title);
			// A title alone ("Poems", "Home") would take whichever book is most read: no author, no search
			if (!titleKey || authors.length === 0) return null;
			const d = await gql<{ search: { results?: { hits?: { document: RawSearchDoc }[] } | null } }>(
				`query($q: String!) { search(query: $q, query_type: "Book", per_page: 5) { results } }`,
				{ q: [title, authors[0]].filter(Boolean).join(' ') },
				1
			);
			const ours = new Set(authors.map(personNameKey));
			const matches = (d.search.results?.hits ?? [])
				.map((h) => h.document)
				.filter((doc) => [doc.title, ...(doc.alternative_titles ?? [])].some((t) => hcTitleKey(t) === titleKey))
				.filter((doc) => (doc.author_names ?? []).some((a) => ours.has(personNameKey(a))))
				.sort((a, b) => (b.users_count ?? 0) - (a.users_count ?? 0));
			return matches[0] ? Number(matches[0].id) : null;
		},

		async source(bookId) {
			const d = await gql<{
				taggable_counts: { count: number; spoiler_ratio: number | null; tag: { id: number; tag: string; tag_category: { slug: string } | null } | null }[];
				books_by_pk: { title: string | null; alternative_titles: string[] | null; book_series: { series_id: number }[] | null; contributions: RawContribution[] | null } | null;
			}>(
				`query($id: bigint!, $bid: Int!) {
					taggable_counts(where: {taggable_type: {_eq: "Book"}, taggable_id: {_eq: $id}, tag: {tag_category: {slug: {_in: ["genre", "mood"]}}}}, order_by: {count: desc}, limit: 20) {
						count spoiler_ratio tag { id tag tag_category { slug } }
					}
					books_by_pk(id: $bid) { title alternative_titles book_series { series_id } contributions { contribution author { name } } }
				}`,
				{ id: bookId, bid: bookId },
				2
			);
			const tags: HcTag[] = [];
			for (const t of d.taggable_counts) {
				const category = t.tag?.tag_category?.slug;
				if (!t.tag || (category !== 'genre' && category !== 'mood') || (t.spoiler_ratio ?? 0) > SPOILER_CUT) continue;
				tags.push({ tagId: t.tag.id, tag: t.tag.tag, category, count: t.count });
			}
			const book = d.books_by_pk;
			return {
				id: bookId,
				title: book?.title ?? '',
				altTitles: book?.alternative_titles ?? [],
				authors: authorsOf(book?.contributions),
				seriesIds: (book?.book_series ?? []).map((s) => s.series_id),
				tags: tags.sort((a, b) => b.count - a.count)
			};
		},

		async candidates(src, language) {
			const sets = tagSets(src.tags);
			if (sets.length === 0) return [];
			const variables: Record<string, unknown> = { id: src.id, lang: language ?? '' };
			const decls = ['$id: Int!', '$lang: String!'];
			const fields = sets.map((set, i) => {
				const conds = set.map((tagId, k) => {
					const name = `${k === 0 ? 'a' : 'b'}${i}`;
					variables[name] = tagId;
					decls.push(`$${name}: Int!`);
					return `{taggable_counts: {tag_id: {_eq: $${name}}}}`;
				});
				return `c${i}: books(where: {_and: [${conds.join(', ')}], id: {_neq: $id}}, order_by: {users_count: desc}, limit: ${CANDIDATES_PER_QUERY}) { ${CANDIDATE_FIELDS} }`;
			});
			const d = await gql<Record<string, RawCandidate[] | null>>(`query(${decls.join(', ')}) { ${fields.join('\n')} }`, variables, sets.length);
			const byId = new Map<number, HcCandidate>();
			for (let i = 0; i < sets.length; i++) {
				for (const raw of d[`c${i}`] ?? []) if (!byId.has(raw.id)) byId.set(raw.id, toCandidate(raw));
			}
			return [...byId.values()];
		}
	};
}
