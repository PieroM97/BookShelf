/**
 * First publication of a book's work (not of the owned edition): Wikidata first, Open Library
 * as the fallback. Fills the book's Released date; "Year" keeps the edition's year.
 *
 * A Wikidata item counts only when its label or alias is the title and one of its authors
 * (P50) is one of the book's authors, so films, albums and other works with the same name never
 * match. Edition items (P629 "edition of", or instance of Q3331189) are skipped: their date is an
 * edition's, not the work's.
 */
import { fetchLookupJson, matchKey, describeLookupError, type LookupResult } from './lookupResult';

const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
const OPEN_LIBRARY_SEARCH = 'https://openlibrary.org/search.json';
const EDITION_CLASS = 'Q3331189';
const SEARCH_LIMIT = 10;

const LANGUAGE_CODES: Record<string, string> = {
	english: 'en',
	italian: 'it',
	french: 'fr',
	german: 'de',
	spanish: 'es',
	portuguese: 'pt',
	dutch: 'nl',
	japanese: 'ja'
};

interface WikidataSearchResponse {
	search?: { id: string; match?: { text?: string } }[];
}

interface WikidataStatement {
	mainsnak?: { datavalue?: { value?: unknown } };
}

interface WikidataEntity {
	missing?: string;
	claims?: Record<string, WikidataStatement[]>;
	labels?: Record<string, { value: string }>;
	aliases?: Record<string, { value: string }[]>;
}

interface WikidataEntitiesResponse {
	entities?: Record<string, WikidataEntity>;
}

interface OpenLibrarySearchResponse {
	docs?: { title?: string; author_name?: string[]; first_publish_year?: number }[];
}

/** Wikidata / API language code for the book's stored language name; English when unknown */
export function languageCode(language: string | null): string {
	return (language && LANGUAGE_CODES[language.trim().toLowerCase()]) || 'en';
}

/** The work's title: no bracketed notes ("(Classics Collection)") and no subtitle after ": " or " - " */
export function cleanWorkTitle(title: string): string {
	const withoutNotes = title.replace(/\s*[([][^)\]]*[)\]]/g, ' ');
	const subtitle = /\s*:\s+|\s+[-–—]\s+/.exec(withoutNotes);
	const core = (subtitle ? withoutNotes.slice(0, subtitle.index) : withoutNotes).replace(/\s+/g, ' ').trim();
	return core || title.trim();
}

/**
 * A Wikidata time value as a Released date, at the precision Wikidata gives:
 * 9 → YYYY, 10 → YYYY-MM, 11 or finer → YYYY-MM-DD. Coarser than a year, or before year 1 → null.
 */
export function wikidataTime(time: string, precision: number): string | null {
	const m = /^\+0*(\d{1,4})-(\d{2})-(\d{2})T/.exec(time);
	if (!m || precision < 9) return null;
	const year = m[1].padStart(4, '0');
	if (year === '0000') return null;
	if (precision === 9 || m[2] === '00') return year;
	if (precision === 10 || m[3] === '00') return `${year}-${m[2]}`;
	return `${year}-${m[2]}-${m[3]}`;
}

function itemIds(entity: WikidataEntity, property: string): string[] {
	return (entity.claims?.[property] ?? []).flatMap((s) => {
		const value = s.mainsnak?.datavalue?.value;
		return value && typeof value === 'object' && 'id' in value && typeof value.id === 'string' ? [value.id] : [];
	});
}

function isEdition(entity: WikidataEntity): boolean {
	return itemIds(entity, 'P629').length > 0 || itemIds(entity, 'P31').includes(EDITION_CLASS);
}

/** Earliest P577 (publication date) that converts to a Released date */
function earliestPublication(entity: WikidataEntity): string | null {
	const dates = (entity.claims?.P577 ?? []).flatMap((s) => {
		const value = s.mainsnak?.datavalue?.value;
		if (!value || typeof value !== 'object' || !('time' in value) || !('precision' in value)) return [];
		const { time, precision } = value;
		if (typeof time !== 'string' || typeof precision !== 'number') return [];
		const date = wikidataTime(time, precision);
		return date ? [date] : [];
	});
	// Same-shaped ISO prefixes sort chronologically as text
	return dates.length ? dates.sort()[0] : null;
}

function namesOf(entity: WikidataEntity | undefined): string[] {
	if (!entity) return [];
	return [
		...Object.values(entity.labels ?? {}).map((l) => l.value),
		...Object.values(entity.aliases ?? {}).flatMap((list) => list.map((a) => a.value))
	];
}

async function getEntities(ids: string[], props: string): Promise<Record<string, WikidataEntity>> {
	const params = new URLSearchParams({ action: 'wbgetentities', ids: ids.join('|'), props, format: 'json' });
	const response = await fetchLookupJson<WikidataEntitiesResponse>(`${WIKIDATA_API}?${params}`);
	return response.entities ?? {};
}

async function fromWikidata(title: string, authorKeys: Set<string>, language: string): Promise<string | null> {
	const titleKey = matchKey(title);
	const ids: string[] = [];
	for (const lang of new Set([language, 'en'])) {
		const params = new URLSearchParams({
			action: 'wbsearchentities',
			search: title,
			language: lang,
			uselang: lang,
			type: 'item',
			limit: String(SEARCH_LIMIT),
			format: 'json'
		});
		const response = await fetchLookupJson<WikidataSearchResponse>(`${WIKIDATA_API}?${params}`);
		for (const hit of response.search ?? []) {
			// Search is by prefix: "Dune Messiah" must not take "Dune"
			if (hit.match?.text && matchKey(hit.match.text) === titleKey && !ids.includes(hit.id)) ids.push(hit.id);
		}
	}
	if (ids.length === 0) return null;

	const entities = await getEntities(ids, 'claims');
	const works = ids.map((id) => entities[id]).filter((e): e is WikidataEntity => !!e && e.missing === undefined && !isEdition(e));
	const authorIds = [...new Set(works.flatMap((w) => itemIds(w, 'P50')))];
	if (authorIds.length === 0) return null;

	const people = await getEntities(authorIds, 'labels|aliases');
	const byOneOfTheAuthors = (work: WikidataEntity) =>
		itemIds(work, 'P50').some((pid) => namesOf(people[pid]).some((name) => authorKeys.has(matchKey(name))));

	for (const work of works.filter(byOneOfTheAuthors)) {
		const date = earliestPublication(work);
		if (date) return date;
	}
	return null;
}

async function fromOpenLibrary(title: string, firstAuthor: string, authorKeys: Set<string>): Promise<string | null> {
	const titleKey = matchKey(title);
	const params = new URLSearchParams({ title, author: firstAuthor, fields: 'title,first_publish_year,author_name', limit: '5' });
	const response = await fetchLookupJson<OpenLibrarySearchResponse>(`${OPEN_LIBRARY_SEARCH}?${params}`);
	const doc = (response.docs ?? []).find(
		(d) =>
			!!d.title &&
			matchKey(d.title) === titleKey &&
			(d.author_name ?? []).some((name) => authorKeys.has(matchKey(name))) &&
			typeof d.first_publish_year === 'number' &&
			d.first_publish_year > 0
	);
	return doc?.first_publish_year ? String(doc.first_publish_year).padStart(4, '0') : null;
}

/**
 * First publication date of the work behind a book: YYYY, YYYY-MM or YYYY-MM-DD.
 * A book without authors is never matched on its title alone.
 */
export async function findFirstPublished(title: string, authorNames: string[], language: string | null): Promise<LookupResult<string>> {
	const workTitle = cleanWorkTitle(title);
	const names = authorNames.map((n) => n.trim()).filter(Boolean);
	const authorKeys = new Set(names.map(matchKey).filter(Boolean));
	if (!workTitle || authorKeys.size === 0) return { status: 'no_match' };

	// Open Library only when Wikidata answered and knows nothing: for a translated title it
	// often lists the translation's first year ("I miserabili" → 2020), so it must not stand in
	// for a Wikidata that was down or throttled
	try {
		const date = await fromWikidata(workTitle, authorKeys, languageCode(language));
		if (date) return { status: 'found', value: date };
	} catch (err) {
		return { status: 'failed', error: describeLookupError(err) };
	}
	try {
		const year = await fromOpenLibrary(workTitle, names[0], authorKeys);
		return year ? { status: 'found', value: year } : { status: 'no_match' };
	} catch (err) {
		return { status: 'failed', error: describeLookupError(err) };
	}
}
