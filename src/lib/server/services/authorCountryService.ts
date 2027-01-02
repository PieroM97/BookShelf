/**
 * An author's country, for the home map: the citizenship (P27) on the Wikidata item of the
 * author's English Wikipedia article, found with the photo lookup's confident match. A wrong
 * country is worse than none, so a name search on Wikidata itself is never used.
 *
 * Statements are read preferred rank first, then in Wikidata order; deprecated ones never. The
 * first citizenship whose country has the ISO 3166-1 alpha-2 code of a country today (P297)
 * wins. Historical states have none, or a withdrawn one (Soviet Union SU, Yugoslavia YU, East
 * Germany DD): their capital (P36) leads to a country of today (P17), Saint Petersburg → Russia;
 * the latest such citizenship is tried first.
 *
 * Only the one property needed is asked for (wbgetclaims): a country's full item is over a
 * megabyte. What a country, state or capital resolves to is kept for the life of the process,
 * since the same few are asked for author after author.
 */
import { fetchLookupJson, describeLookupError, type LookupResult } from './lookupResult';
import { findAuthorArticle } from './authorPhotoService';
import { isCurrentCountryCode } from '#lib/utils/countries.ts';

const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';

interface WikidataStatement {
	rank?: 'preferred' | 'normal' | 'deprecated';
	mainsnak?: { datavalue?: { value?: unknown } };
}

interface WikidataClaimsResponse {
	claims?: Record<string, WikidataStatement[]>;
}

// Per process: QID → current ISO code (null: none), state → capitals, capital → countries
const isoCache = new Map<string, string | null>();
const capitalsCache = new Map<string, string[]>();
const countriesCache = new Map<string, string[]>();

async function getStatements(entity: string, property: string): Promise<WikidataStatement[]> {
	const params = new URLSearchParams({ action: 'wbgetclaims', entity, property, format: 'json' });
	const response = await fetchLookupJson<WikidataClaimsResponse>(`${WIKIDATA_API}?${params}`);
	return response.claims?.[property] ?? [];
}

function itemId(s: WikidataStatement): string | null {
	const value = s.mainsnak?.datavalue?.value;
	return value && typeof value === 'object' && 'id' in value && typeof value.id === 'string' ? value.id : null;
}

/**
 * Item ids: preferred statements first, then normal ones (in Wikidata order, or latest first
 * with `latestFirst`), deprecated skipped
 */
function rankedItemIds(statements: WikidataStatement[], latestFirst = false): string[] {
	const normal = statements.filter((s) => s.rank !== 'preferred' && s.rank !== 'deprecated');
	const ordered = [...statements.filter((s) => s.rank === 'preferred'), ...(latestFirst ? normal.reverse() : normal)];
	return [...new Set(ordered.map(itemId).filter((id): id is string => id !== null))];
}

async function cached<T>(cache: Map<string, T>, key: string, load: () => Promise<T>): Promise<T> {
	const hit = cache.get(key);
	if (hit !== undefined) return hit;
	const value = await load();
	cache.set(key, value);
	return value;
}

/** The country's current ISO code; null for a historical state (none, or a withdrawn one) */
function currentIsoCode(countryId: string): Promise<string | null> {
	return cached(isoCache, countryId, async () => {
		for (const s of await getStatements(countryId, 'P297')) {
			if (s.rank === 'deprecated') continue;
			const value = s.mainsnak?.datavalue?.value;
			if (typeof value !== 'string') continue;
			const code = value.trim().toUpperCase();
			if (isCurrentCountryCode(code)) return code;
		}
		return null;
	});
}

async function firstIsoCode(countryIds: string[]): Promise<string | null> {
	for (const id of countryIds) {
		const code = await currentIsoCode(id);
		if (code) return code;
	}
	return null;
}

/** The author's country as an ISO 3166-1 alpha-2 code */
export async function findAuthorCountry(name: string): Promise<LookupResult<string>> {
	try {
		const article = await findAuthorArticle(name);
		if (!article?.wikibaseItem) return { status: 'no_match' };

		const citizenshipStatements = await getStatements(article.wikibaseItem, 'P27');
		const direct = await firstIsoCode(rankedItemIds(citizenshipStatements));
		if (direct) return { status: 'found', value: direct };

		// Historical states: their capital's country of today. Citizenships are listed roughly in
		// time order, and the latest state is the closest to today's (Austria-Hungary, then
		// Czechoslovakia: Prague, not Vienna)
		for (const state of rankedItemIds(citizenshipStatements, true)) {
			const capitals = await cached(capitalsCache, state, async () => rankedItemIds(await getStatements(state, 'P36')));
			for (const capital of capitals) {
				const countries = await cached(countriesCache, capital, async () => rankedItemIds(await getStatements(capital, 'P17')));
				const code = await firstIsoCode(countries);
				if (code) return { status: 'found', value: code };
			}
		}
		return { status: 'no_match' };
	} catch (err) {
		return { status: 'failed', error: describeLookupError(err) };
	}
}
