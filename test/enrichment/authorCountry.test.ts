import { describe, it, expect, vi, afterEach } from 'vitest';
import { findAuthorCountry } from '#lib/server/services/authorCountryService.ts';

type Rank = 'preferred' | 'normal' | 'deprecated';
type ItemClaim = { id: string; rank?: Rank };
interface FakeEntity {
	P27?: ItemClaim[];
	P36?: ItemClaim[];
	P17?: ItemClaim[];
	P297?: string;
}
interface FakeArticle {
	extract: string;
	item?: string;
}

const itemStatements = (claims: ItemClaim[] = []) =>
	claims.map((c) => ({ rank: c.rank ?? 'normal', mainsnak: { datavalue: { value: { 'entity-type': 'item', id: c.id } } } }));

function statementsOf(e: FakeEntity, property: string): unknown[] {
	if (property === 'P297') return e.P297 ? [{ rank: 'normal', mainsnak: { datavalue: { value: e.P297 } } }] : [];
	if (property === 'P27' || property === 'P36' || property === 'P17') return itemStatements(e[property]);
	return [];
}

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

/** Fake English Wikipedia (articles by exact title) and Wikidata (entities by id) */
function stubSources(articles: Record<string, FakeArticle>, entities: Record<string, FakeEntity>, opts: { wikidataDown?: boolean } = {}) {
	const asked: string[] = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(async (input: string | URL) => {
			const url = new URL(String(input));
			if (url.hostname === 'en.wikipedia.org') {
				const title = url.searchParams.get('titles') ?? '';
				const article = articles[title];
				if (!article) return json({ query: { pages: { '-1': { title, missing: '' } } } });
				return json({
					query: {
						pages: {
							'7': {
								pageid: 7,
								title,
								extract: article.extract,
								fullurl: `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`,
								pageprops: article.item ? { wikibase_item: article.item } : {}
							}
						}
					}
				});
			}
			if (url.hostname === 'www.wikidata.org') {
				if (opts.wikidataDown) throw new TypeError('fetch failed');
				if (url.searchParams.get('action') !== 'wbgetclaims') throw new Error(`unexpected Wikidata call ${url}`);
				const entity = url.searchParams.get('entity') ?? '';
				const property = url.searchParams.get('property') ?? '';
				asked.push(`${entity}:${property}`);
				if (!entities[entity]) return json({ error: { code: 'no-such-entity', info: `Could not find an entity with the ID "${entity}".` } });
				const statements = statementsOf(entities[entity], property);
				return json({ claims: statements.length ? { [property]: statements } : {} });
			}
			throw new Error(`unexpected request ${url}`);
		})
	);
	return asked;
}

const HUGO: Record<string, FakeArticle> = { 'Victor Hugo': { extract: 'Victor Hugo was a French writer and politician.', item: 'Q535' } };

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('findAuthorCountry', () => {
	it('takes the ISO code of the citizenship', async () => {
		stubSources(HUGO, { Q535: { P27: [{ id: 'Q142' }] }, Q142: { P297: 'FR' } });
		expect(await findAuthorCountry('Victor Hugo')).toEqual({ status: 'found', value: 'FR' });
	});

	it('prefers a preferred-rank citizenship over an earlier normal one', async () => {
		stubSources(HUGO, {
			Q535: { P27: [{ id: 'Q30' }, { id: 'Q142', rank: 'preferred' }] },
			Q30: { P297: 'US' },
			Q142: { P297: 'FR' }
		});
		expect(await findAuthorCountry('Victor Hugo')).toEqual({ status: 'found', value: 'FR' });
	});

	it('ignores a deprecated citizenship', async () => {
		stubSources(HUGO, {
			Q535: { P27: [{ id: 'Q30', rank: 'deprecated' }, { id: 'Q142' }] },
			Q30: { P297: 'US' },
			Q142: { P297: 'FR' }
		});
		expect(await findAuthorCountry('Victor Hugo')).toEqual({ status: 'found', value: 'FR' });
	});

	it('resolves a historical state through its capital', async () => {
		stubSources(
			{ 'Leo Tolstoy': { extract: 'Count Lev Nikolayevich Tolstoy was a Russian writer.', item: 'Q7243' } },
			{
				Q7243: { P27: [{ id: 'Q34266' }] },
				Q34266: { P36: [{ id: 'Q656' }] },
				Q656: { P17: [{ id: 'Q34266' }, { id: 'Q159', rank: 'preferred' }] },
				Q159: { P297: 'RU' }
			}
		);
		expect(await findAuthorCountry('Leo Tolstoy')).toEqual({ status: 'found', value: 'RU' });
	});

	it('takes the latest historical citizenship when none has an ISO code', async () => {
		stubSources(
			{ 'Franz Kafka': { extract: 'Franz Kafka was a German-speaking Bohemian novelist.', item: 'Q905' } },
			{
				Q905: { P27: [{ id: 'Q28513' }, { id: 'Q33946' }] },
				Q28513: { P36: [{ id: 'Q1741' }] },
				Q33946: { P36: [{ id: 'Q1085' }] },
				Q1741: { P17: [{ id: 'Q40' }] },
				Q1085: { P17: [{ id: 'Q213' }] },
				Q40: { P297: 'AT' },
				Q213: { P297: 'CZ' }
			}
		);
		expect(await findAuthorCountry('Franz Kafka')).toEqual({ status: 'found', value: 'CZ' });
	});

	it('skips a withdrawn code for the next citizenship', async () => {
		stubSources(
			{ 'Chinghiz Aitmatov': { extract: 'Chinghiz Aitmatov was a Kyrgyz author.', item: 'Q191035' } },
			{
				Q191035: { P27: [{ id: 'Q15180' }, { id: 'Q813' }] },
				Q15180: { P297: 'SU', P36: [{ id: 'Q649' }] },
				Q813: { P297: 'KG' }
			}
		);
		expect(await findAuthorCountry('Chinghiz Aitmatov')).toEqual({ status: 'found', value: 'KG' });
	});

	it('resolves a state with a withdrawn code through its capital', async () => {
		stubSources(
			{ 'Mikhail Bulgakov': { extract: 'Mikhail Bulgakov was a Russian novelist.', item: 'Q835' } },
			{
				Q835: { P27: [{ id: 'Q15180' }] },
				Q15180: { P297: 'SU', P36: [{ id: 'Q649' }] },
				Q649: { P17: [{ id: 'Q159' }] },
				Q159: { P297: 'RU' }
			}
		);
		expect(await findAuthorCountry('Mikhail Bulgakov')).toEqual({ status: 'found', value: 'RU' });
	});

	it('asks Wikidata once for a country two authors share', async () => {
		const asked = stubSources(
			{
				'Author One': { extract: 'Author One is a novelist.', item: 'Q90001' },
				'Author Two': { extract: 'Author Two is a poet.', item: 'Q90002' }
			},
			{ Q90001: { P27: [{ id: 'Q90100' }] }, Q90002: { P27: [{ id: 'Q90100' }] }, Q90100: { P297: 'PT' } }
		);
		expect(await findAuthorCountry('Author One')).toEqual({ status: 'found', value: 'PT' });
		expect(await findAuthorCountry('Author Two')).toEqual({ status: 'found', value: 'PT' });
		expect(asked.filter((a) => a === 'Q90100:P297')).toHaveLength(1);
	});

	it('finds no country without a confident article', async () => {
		stubSources({}, {});
		expect(await findAuthorCountry('Nobody Atall')).toEqual({ status: 'no_match' });
	});

	it('finds no country when the article has no Wikidata item', async () => {
		stubSources({ 'Victor Hugo': { extract: 'Victor Hugo was a French writer.' } }, {});
		expect(await findAuthorCountry('Victor Hugo')).toEqual({ status: 'no_match' });
	});

	it('finds no country when the item has no citizenship', async () => {
		stubSources(HUGO, { Q535: {} });
		expect(await findAuthorCountry('Victor Hugo')).toEqual({ status: 'no_match' });
	});

	it('fails when Wikidata cannot be reached', async () => {
		stubSources(HUGO, {}, { wikidataDown: true });
		const result = await findAuthorCountry('Victor Hugo');
		expect(result.status).toBe('failed');
	});
});
