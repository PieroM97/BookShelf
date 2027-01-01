import { describe, it, expect, vi, afterEach } from 'vitest';
import {
	cleanWorkTitle,
	wikidataTime,
	languageCode,
	findFirstPublished
} from '#lib/server/services/firstPublishedService.ts';

// ---- Fake Wikidata / Open Library ----

type Json = Record<string, unknown>;

interface FakeWeb {
	/** wbsearchentities hits per `${language}:${search}` */
	search?: Record<string, { id: string; text: string }[]>;
	/** wbgetentities entities by id (claims, labels, aliases) */
	entities?: Record<string, Json>;
	/** Open Library docs per title */
	openLibrary?: Record<string, Json[]>;
	/** Make every request fail */
	down?: boolean;
	/** Wikidata answers HTTP 429 */
	wikidataThrottled?: boolean;
	/** Wikidata answers HTTP 200 with an API error body */
	wikidataApiError?: boolean;
}

function stubWeb(web: FakeWeb) {
	const calls: URL[] = [];
	const fetchMock = vi.fn(async (input: string | URL) => {
		const url = new URL(String(input));
		calls.push(url);
		if (web.down) throw new TypeError('fetch failed');
		if (web.wikidataThrottled && url.hostname === 'www.wikidata.org') {
			return new Response('You are making too many requests to the API.', { status: 429 });
		}
		if (web.wikidataApiError && url.hostname === 'www.wikidata.org') {
			const error = { error: { code: 'internal_api_error_DBConnectionError', info: 'Cannot access the database.' } };
			return new Response(JSON.stringify(error), { status: 200, headers: { 'Content-Type': 'application/json' } });
		}
		const p = url.searchParams;
		let body: Json;
		if (url.hostname === 'www.wikidata.org' && p.get('action') === 'wbsearchentities') {
			const hits = web.search?.[`${p.get('language')}:${p.get('search')}`] ?? [];
			body = { search: hits.map((h) => ({ id: h.id, match: { type: 'label', language: p.get('language'), text: h.text } })) };
		} else if (url.hostname === 'www.wikidata.org' && p.get('action') === 'wbgetentities') {
			const ids = (p.get('ids') ?? '').split('|');
			body = { entities: Object.fromEntries(ids.map((id) => [id, web.entities?.[id] ?? { id, missing: '' }])) };
		} else if (url.hostname === 'openlibrary.org') {
			body = { docs: web.openLibrary?.[p.get('title') ?? ''] ?? [] };
		} else {
			return new Response('not found', { status: 404 });
		}
		return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
	});
	vi.stubGlobal('fetch', fetchMock);
	return calls;
}

afterEach(() => {
	vi.unstubAllGlobals();
});

const item = (id: string) => ({ mainsnak: { datavalue: { value: { id } } } });
const time = (t: string, precision: number) => ({ mainsnak: { datavalue: { value: { time: t, precision } } } });
const person = (...names: string[]) => ({
	labels: Object.fromEntries(names.slice(0, 1).map((n) => ['en', { language: 'en', value: n }])),
	aliases: { fr: names.slice(1).map((n) => ({ language: 'fr', value: n })) }
});

const LES_MIS_WEB: FakeWeb = {
	search: {
		'en:Les Miserables': [
			{ id: 'Q180736', text: 'Les Misérables' },
			{ id: 'Q28234', text: 'Les Misérables' }
		],
		'it:I miserabili': [
			{ id: 'Q180736', text: 'I miserabili' },
			{ id: 'Q28234', text: 'I miserabili' }
		]
	},
	entities: {
		Q180736: { claims: { P31: [item('Q7725634')], P50: [item('Q535')], P577: [time('+1862-00-00T00:00:00Z', 9)] } },
		Q28234: { claims: { P31: [item('Q11424')], P577: [time('+2012-12-05T00:00:00Z', 11)] } },
		Q535: person('Victor Hugo', 'Victor-Marie Hugo')
	}
};

describe('cleanWorkTitle', () => {
	it('drops collection notes in brackets and subtitles', () => {
		expect(cleanWorkTitle('Les Miserables (Classics Collection)')).toBe('Les Miserables');
		expect(cleanWorkTitle('Dune [Illustrated]')).toBe('Dune');
		expect(cleanWorkTitle('Sapiens: A Brief History of Humankind')).toBe('Sapiens');
		expect(cleanWorkTitle('The Hobbit - 75th Anniversary Edition')).toBe('The Hobbit');
		expect(cleanWorkTitle('Spider-Man')).toBe('Spider-Man');
	});
});

describe('wikidataTime', () => {
	it('keeps only the precision Wikidata gives', () => {
		expect(wikidataTime('+1862-00-00T00:00:00Z', 9)).toBe('1862');
		expect(wikidataTime('+1862-04-00T00:00:00Z', 10)).toBe('1862-04');
		expect(wikidataTime('+1862-04-03T00:00:00Z', 11)).toBe('1862-04-03');
	});

	it('gives nothing for decades, centuries or dates before year 1', () => {
		expect(wikidataTime('+1860-00-00T00:00:00Z', 8)).toBeNull();
		expect(wikidataTime('+1800-00-00T00:00:00Z', 7)).toBeNull();
		expect(wikidataTime('-0800-00-00T00:00:00Z', 9)).toBeNull();
	});
});

describe('languageCode', () => {
	it('maps the stored language name, defaulting to English', () => {
		expect(languageCode('Italian')).toBe('it');
		expect(languageCode('English')).toBe('en');
		expect(languageCode('Klingon')).toBe('en');
		expect(languageCode(null)).toBe('en');
	});
});

describe('findFirstPublished', () => {
	it('finds the novel, not the film, for a collection edition title', async () => {
		stubWeb(LES_MIS_WEB);
		const result = await findFirstPublished('Les Miserables (Classics Collection)', ['Victor Hugo'], 'English');
		expect(result).toEqual({ status: 'found', value: '1862' });
	});

	it('searches in the book language first', async () => {
		const calls = stubWeb(LES_MIS_WEB);
		const result = await findFirstPublished('I miserabili', ['Victor Hugo'], 'Italian');
		expect(result).toEqual({ status: 'found', value: '1862' });
		const firstSearch = calls.find((u) => u.searchParams.get('action') === 'wbsearchentities');
		expect(firstSearch?.searchParams.get('language')).toBe('it');
	});

	it('matches the author by an alias and without accents', async () => {
		stubWeb(LES_MIS_WEB);
		const result = await findFirstPublished('Les Miserables', ['Victor-Marie Hugo'], 'English');
		expect(result).toEqual({ status: 'found', value: '1862' });
	});

	it('ignores a search hit whose matched text is a different title', async () => {
		stubWeb({
			search: { 'en:Dune Messiah': [{ id: 'Q190192', text: 'Dune' }] },
			entities: {
				Q190192: { claims: { P50: [item('Q7934')], P577: [time('+1965-08-01T00:00:00Z', 11)] } },
				Q7934: person('Frank Herbert')
			},
			openLibrary: { 'Dune Messiah': [{ title: 'Dune Messiah', author_name: ['Frank Herbert'], first_publish_year: 1969 }] }
		});
		const result = await findFirstPublished('Dune Messiah', ['Frank Herbert'], 'English');
		expect(result).toEqual({ status: 'found', value: '1969' });
	});

	it('skips an edition item listed before the work', async () => {
		stubWeb({
			search: {
				'en:Project Hail Mary': [
					{ id: 'Q107545582', text: 'Project Hail Mary' },
					{ id: 'Q106852836', text: 'Project Hail Mary' }
				]
			},
			entities: {
				Q107545582: {
					claims: { P31: [item('Q3331189')], P629: [item('Q106852836')], P50: [item('Q1'), item('Q2')], P577: [time('+2021-06-15T00:00:00Z', 11)] }
				},
				Q106852836: { claims: { P31: [item('Q7725634')], P50: [item('Q2')], P577: [time('+2021-05-04T00:00:00Z', 11)] } },
				Q1: person('Someone Else'),
				Q2: person('Andy Weir')
			}
		});
		const result = await findFirstPublished('Project Hail Mary', ['Andy Weir'], 'English');
		expect(result).toEqual({ status: 'found', value: '2021-05-04' });
	});

	it('takes the earliest publication date of the work', async () => {
		stubWeb({
			search: { 'en:The Hobbit': [{ id: 'Q74287', text: 'The Hobbit' }] },
			entities: {
				Q74287: {
					claims: {
						P50: [item('Q892')],
						P577: [time('+1951-00-00T00:00:00Z', 9), time('+1937-09-21T00:00:00Z', 11)]
					}
				},
				Q892: person('J. R. R. Tolkien')
			}
		});
		const result = await findFirstPublished('The Hobbit', ['J.R.R. Tolkien'], 'English');
		expect(result).toEqual({ status: 'found', value: '1937-09-21' });
	});

	it('uses Open Library when Wikidata has a title match by another author', async () => {
		stubWeb({
			search: { 'en:Emma': [{ id: 'Q1', text: 'Emma' }] },
			entities: { Q1: { claims: { P50: [item('Q9')], P577: [time('+2020-00-00T00:00:00Z', 9)] } }, Q9: person('Other Writer') },
			openLibrary: { Emma: [{ title: 'Emma', author_name: ['Jane Austen'], first_publish_year: 1815 }] }
		});
		expect(await findFirstPublished('Emma', ['Jane Austen'], 'English')).toEqual({ status: 'found', value: '1815' });
	});

	it('reports no match when neither source knows the book', async () => {
		stubWeb({ openLibrary: { 'Unknown Book': [{ title: 'Another Book', author_name: ['Nobody'], first_publish_year: 2000 }] } });
		expect(await findFirstPublished('Unknown Book', ['Nobody'], 'English')).toEqual({ status: 'no_match' });
	});

	it('reports a failure when the sources cannot be reached', async () => {
		stubWeb({ down: true });
		const result = await findFirstPublished('Les Miserables', ['Victor Hugo'], 'English');
		expect(result.status).toBe('failed');
	});

	it('does not fall back to Open Library when Wikidata could not answer', async () => {
		const calls = stubWeb({
			wikidataThrottled: true,
			openLibrary: { 'I miserabili': [{ title: 'I miserabili', author_name: ['Victor Hugo'], first_publish_year: 2020 }] }
		});
		const result = await findFirstPublished('I miserabili', ['Victor Hugo'], 'Italian');
		expect(result.status).toBe('failed');
		expect(calls.some((u) => u.hostname === 'openlibrary.org')).toBe(false);
	});

	it('treats an HTTP 200 API error from Wikidata as a failure, without asking Open Library', async () => {
		const calls = stubWeb({
			wikidataApiError: true,
			openLibrary: { 'I miserabili': [{ title: 'I miserabili', author_name: ['Victor Hugo'], first_publish_year: 2020 }] }
		});
		const result = await findFirstPublished('I miserabili', ['Victor Hugo'], 'Italian');
		expect(result.status).toBe('failed');
		expect(calls.some((u) => u.hostname === 'openlibrary.org')).toBe(false);
	});

	it('names the software, not the instance, in the User-Agent', async () => {
		const calls = stubWeb(LES_MIS_WEB);
		await findFirstPublished('Les Miserables', ['Victor Hugo'], 'English');
		const fetchMock = vi.mocked(fetch);
		const init = fetchMock.mock.calls[0][1] as RequestInit | undefined;
		expect(new Headers(init?.headers).get('User-Agent')).toBe('BookShelf (+https://github.com/iamernie/BookShelf)');
		expect(calls.every((u) => u.protocol === 'https:')).toBe(true);
	});
});
