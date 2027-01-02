/**
 * Which Hardcover work a BookShelf book is, shared by the library sync (hardcoverLibrary) and
 * "Not in your library yet" (hardcoverSimilarClient).
 *
 * One editions request with the book's ISBNs and its title: Hardcover files most Italian editions
 * under the original work ('I miserabili' under Les Misérables), so an edition with our title finds
 * the work a title search misses. Titles are matched exactly in a few spellings (Hardcover refuses
 * _like and _ilike); authors by surname, transliterated either way ('Lev Tolstoj' = 'Leo Tolstoy').
 */

import { personNameKey } from '#lib/utils/nameNormalization.ts';

export interface RawContribution { contribution?: string | null; author?: { name?: string | null } | null }

/** An edition the editions request answers with, and its work */
export interface RawEditionHit {
	book_id: number | null;
	title?: string | null;
	isbn_13?: string | null;
	isbn_10?: string | null;
	book?: { title?: string | null; alternative_titles?: string[] | null; users_count?: number | null; contributions?: RawContribution[] | null } | null;
}

/** What a book is looked up by */
export interface HcLookup {
	isbn13: string | null;
	isbn10: string | null;
	title: string;
	authors: string[];
}

/** The work found: its own titles, plus the title of the edition that found it */
export interface HcWork {
	id: number;
	title: string;
	altTitles: string[];
	authors: string[];
}

/** Editions with the book's ISBN or title, on the works with the most readers first */
export const EDITIONS_QUERY = `query($where: editions_bool_exp!) {
	editions(where: $where, order_by: {book: {users_count: desc}}, limit: 20) {
		book_id title isbn_13 isbn_10 book { title alternative_titles users_count contributions { contribution author { name } } }
	}
}`;

/** A work holding less than this share of the editions with our title has a stray copy filed under it */
export const STRAY_SHARE = 0.2;

/** Skeletons shorter than this ('Eco', 'Mann', 'Hugo') need the names to match as they are */
const SURNAME_MIN = 3;

/** Title matching key: case, accents, apostrophes, punctuation and spaces ignored; '' never matches */
export function hcTitleKey(title: string | null | undefined): string {
	if (!title) return '';
	return title.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

/** The authors among contributions (translators, illustrators and the like left out), once each */
export function authorsOf(contributions: RawContribution[] | null | undefined): string[] {
	const names: string[] = [];
	for (const c of contributions ?? []) {
		if (c.contribution != null && c.contribution !== 'Author') continue;
		const name = c.author?.name?.trim();
		if (name && !names.includes(name)) names.push(name);
	}
	return names;
}

export const cleanIsbn = (isbn: string | null | undefined) => (isbn ? isbn.replace(/[^0-9Xx]/g, '').toUpperCase() : '');

/**
 * The title as written, in sentence case and in title case, each with either apostrophe: edition
 * titles are matched exactly (Hardcover refuses _ilike), and the same book is filed as
 * 'I miserabili' and 'I Miserabili', "L'amica geniale" and 'L’amica geniale'.
 */
export function titleVariants(title: string): string[] {
	const base = title.trim().replace(/\s+/g, ' ');
	const lower = base.toLowerCase();
	const sentence = lower.charAt(0).toUpperCase() + lower.slice(1);
	const titled = lower.replace(/(^|[\s'’(«"-])(\p{L})/gu, (_m, before: string, letter: string) => before + letter.toUpperCase());
	const out = new Set<string>();
	for (const t of [base, sentence, titled]) {
		out.add(t);
		out.add(t.replace(/'/g, '’'));
		out.add(t.replace(/’/g, "'"));
	}
	return [...out];
}

/** A name's words without accents or apostrophes, lowercase */
function nameWords(name: string): string[] {
	return name
		.normalize('NFKD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/ß/g, 's')
		.replace(/['’‘`´]/g, '')
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean);
}

/** A word's consonants, doubles once: 'Tolstoj' and 'Tolstoy' → 'tlst', 'Dostoevskij' and 'Dostoyevsky' → 'dstvsk' */
const skeleton = (word: string) => word.replace(/[aeiouyjhwøæœ]/g, '').replace(/(.)\1+/g, '$1');

/** The surname's skeleton: the last word, or the last word before the comma in 'Tolstoj, Lev' */
function surnameSkeleton(name: string): string {
	const words = nameWords(name.includes(',') ? name.slice(0, name.indexOf(',')) : name);
	return skeleton(words[words.length - 1] ?? '');
}

/**
 * One author written two ways: the same person key ('Eco, Umberto' = 'Umberto Eco'), or one name's
 * surname among the other's words, transliterated either way ('Lev Tolstoj' = 'Leo Tolstoy',
 * 'Miguel de Cervantes' = 'Miguel de Cervantes Saavedra'). A shared first name is never enough.
 */
export function sameAuthor(a: string, b: string): boolean {
	const key = personNameKey(a);
	if (key && key === personNameKey(b)) return true;
	const inOther = (name: string, other: string) => {
		const s = surnameSkeleton(name);
		return s.length >= SURNAME_MIN && nameWords(other).some((w) => skeleton(w) === s);
	};
	return inOther(a, b) || inOther(b, a);
}

/** One of our authors among theirs */
export function sharesAuthor(ours: string[], theirs: string[] | null | undefined): boolean {
	return (theirs ?? []).some((name) => ours.some((mine) => sameAuthor(mine, name)));
}

/** A title alone ("Poems", "Home") would take whichever book is most read: titles only with an author */
export function lookupByTitle(q: HcLookup): boolean {
	return !!hcTitleKey(q.title) && q.authors.length > 0;
}

/** The editions request's filter; null when there is nothing to ask (no ISBN, no title with an author) */
export function editionsWhere(q: HcLookup): Record<string, unknown> | null {
	const i13 = cleanIsbn(q.isbn13);
	const i10 = cleanIsbn(q.isbn10);
	const or: Record<string, unknown>[] = [];
	if (i13.length === 13) or.push({ isbn_13: { _eq: i13 } });
	if (i10.length === 10) or.push({ isbn_10: { _eq: i10 } });
	if (lookupByTitle(q)) or.push({ title: { _in: titleVariants(q.title) } });
	return or.length > 0 ? { _or: or, book_id: { _is_null: false } } : null;
}

/**
 * The work the editions point to: one holding an edition with our ISBN, or with our title and one
 * of our authors. The most-read such work wins, so an Italian title finds the work its Italian
 * editions are filed under rather than a lone copy; a work holding under a fifth of the editions
 * with our title is skipped as a stray filing (one 'L'Assommoir' is filed under Germinal).
 */
export function pickWork(editions: RawEditionHit[], q: HcLookup): HcWork | null {
	const i13 = cleanIsbn(q.isbn13);
	const i10 = cleanIsbn(q.isbn10);
	const titleKey = hcTitleKey(q.title);
	const byTitle = lookupByTitle(q);
	const works = new Map<number, { work: HcWork; users: number; titled: number; byIsbn: boolean }>();
	let titled = 0;
	for (const e of editions) {
		if (e.book_id == null) continue;
		const authors = authorsOf(e.book?.contributions);
		const isbnHit = (i13.length === 13 && cleanIsbn(e.isbn_13) === i13) || (i10.length === 10 && cleanIsbn(e.isbn_10) === i10);
		const titleHit = byTitle && hcTitleKey(e.title) === titleKey && sharesAuthor(q.authors, authors);
		if (!isbnHit && !titleHit) continue;
		const w = works.get(e.book_id) ?? {
			work: { id: e.book_id, title: e.book?.title ?? '', altTitles: [...(e.book?.alternative_titles ?? [])], authors },
			users: e.book?.users_count ?? 0,
			titled: 0,
			byIsbn: false
		};
		if (titleHit) {
			w.titled++;
			titled++;
			if (e.title && ![w.work.title, ...w.work.altTitles].some((t) => hcTitleKey(t) === titleKey)) w.work.altTitles.push(e.title);
		}
		if (isbnHit) w.byIsbn = true;
		works.set(e.book_id, w);
	}
	let best: { work: HcWork; users: number } | null = null;
	for (const w of works.values()) {
		if (!w.byIsbn && w.titled < titled * STRAY_SHARE) continue;
		if (!best || w.users > best.users) best = w;
	}
	return best?.work ?? null;
}
