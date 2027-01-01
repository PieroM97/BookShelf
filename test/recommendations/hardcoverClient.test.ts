import { describe, it, expect } from 'vitest';
import {
	createHardcoverClient,
	hcTitleKey,
	HardcoverUnavailable,
	type HcSource
} from '#lib/server/services/hardcoverSimilarClient.ts';

type Sent = { url: string; headers: Record<string, string>; query: string; variables: Record<string, unknown> };
type Reply = { status?: number; body: unknown } | Error;

/** A fetch that answers each request with the next canned reply and records what was sent */
function fakeFetch(replies: Reply[]) {
	const sent: Sent[] = [];
	const impl = (async (url: string, init: RequestInit) => {
		const body = JSON.parse(String(init.body));
		sent.push({ url: String(url), headers: init.headers as Record<string, string>, query: body.query, variables: body.variables ?? {} });
		const next = replies.shift();
		if (!next) throw new Error('unexpected request');
		if (next instanceof Error) throw next;
		return new Response(JSON.stringify(next.body), { status: next.status ?? 200 });
	}) as unknown as typeof fetch;
	return { impl, sent };
}

const noWait = { sleep: async () => {} };
const client = (replies: Reply[]) => {
	const f = fakeFetch(replies);
	return { hc: createHardcoverClient('tok-123', f.impl, noWait), sent: f.sent };
};

const ref = (id: number, title: string, extra: Record<string, unknown> = {}) => ({
	id,
	slug: `book-${id}`,
	title,
	alternative_titles: [],
	release_year: 2000,
	description: 'A book',
	cached_image: { url: `https://assets.hardcover.app/${id}.jpg` },
	contributions: [{ contribution: 'Author', author: { name: `Author ${id}` } }],
	default_physical_edition: { isbn_13: String(9780000000000 + id), isbn_10: null },
	...extra
});

const source = (tags: HcSource['tags']): HcSource => ({ id: 1, title: 'Src', altTitles: [], authors: ['A'], seriesIds: [], tags });
const tag = (tagId: number, category: 'genre' | 'mood', count: number) => ({ tagId, tag: `t${tagId}`, category, count });

describe('hardcover client: finding the book', () => {
	it('finds a book by ISBN-13 with one field', async () => {
		const { hc, sent } = client([{ body: { data: { editions: [{ book_id: 42 }] } } }]);
		const id = await hc.findBook({ isbn13: '978-88-452-7865-5', isbn10: null, title: 'Il nome della rosa', authors: ['Umberto Eco'] });
		expect(id).toBe(42);
		expect(hc.spent).toBe(1);
		expect(sent[0].variables).toEqual({ isbn: '9788845278655' });
	});

	it('falls back to search and accepts an alternative-title match', async () => {
		const { hc } = client([
			{ body: { data: { search: { results: { hits: [
				{ document: { id: '9', title: 'The Name of the Rose', alternative_titles: ['Il nome della rosa'], author_names: ['Umberto Eco'], users_count: 900 } }
			] } } } } }
		]);
		const id = await hc.findBook({ isbn13: null, isbn10: null, title: 'Il nome della rosa', authors: ['Eco, Umberto'] });
		expect(id).toBe(9);
	});

	it('picks the matching hit with the most readers, whatever the apostrophe', async () => {
		const { hc } = client([
			{ body: { data: { search: { results: { hits: [
				{ document: { id: '3133600', title: 'L’amica geniale', alternative_titles: ['L’amica geniale'], author_names: ['Chiara Lagani', 'Elena Ferrante'], users_count: 6 } },
				{ document: { id: '1809', title: 'My Brilliant Friend', alternative_titles: ['My Brilliant Friend', "L'amica geniale"], author_names: ['Elena Ferrante', 'Ann Goldstein'], users_count: 2333 } }
			] } } } } }
		]);
		const id = await hc.findBook({ isbn13: null, isbn10: null, title: "L'amica geniale", authors: ['Ferrante, Elena'] });
		expect(id).toBe(1809);
	});

	it('tries ISBN-10 after a missing ISBN-13, then search', async () => {
		const { hc, sent } = client([
			{ body: { data: { editions: [] } } },
			{ body: { data: { editions: [] } } },
			{ body: { data: { search: { results: { hits: [] } } } } }
		]);
		expect(await hc.findBook({ isbn13: '9780000000001', isbn10: '0000000001', title: 'X', authors: ['Y'] })).toBeNull();
		expect(sent.map((s) => Object.keys(s.variables))).toEqual([['isbn'], ['isbn'], ['q']]);
		expect(hc.spent).toBe(3);
	});

	it('never matches a book without authors on its title alone', async () => {
		const { hc, sent } = client([]);
		expect(await hc.findBook({ isbn13: null, isbn10: null, title: 'Poems', authors: [] })).toBeNull();
		expect(sent).toHaveLength(0);
	});

	it('rejects a search hit whose author does not match', async () => {
		const { hc } = client([
			{ body: { data: { search: { results: { hits: [
				{ document: { id: '5', title: 'Il nome della rosa', alternative_titles: [], author_names: ['Someone Else'], users_count: 50 } }
			] } } } } }
		]);
		expect(await hc.findBook({ isbn13: null, isbn10: null, title: 'Il nome della rosa', authors: ['Umberto Eco'] })).toBeNull();
	});
});

describe('hardcover client: the source book', () => {
	it('keeps genre and mood tags strongest first, drops spoilers, reads authors and series', async () => {
		const { hc, sent } = client([
			{ body: { data: {
				taggable_counts: [
					{ count: 27, spoiler_ratio: 0, tag: { id: 11, tag: 'mysterious', tag_category: { slug: 'mood' } } },
					{ count: 9, spoiler_ratio: 0.8, tag: { id: 12, tag: 'sad', tag_category: { slug: 'mood' } } },
					{ count: 6, spoiler_ratio: null, tag: { id: 21, tag: 'Mystery', tag_category: { slug: 'genre' } } }
				],
				books_by_pk: {
					title: 'The Name of the Rose',
					alternative_titles: ['Il nome della rosa'],
					book_series: [{ series_id: 77 }],
					contributions: [
						{ contribution: 'Translator', author: { name: 'William Weaver' } },
						{ contribution: 'Author', author: { name: 'Umberto Eco' } },
						{ contribution: null, author: { name: 'Co Writer' } }
					]
				}
			} } }
		]);
		const src = await hc.source(365331);
		expect(src).toEqual({
			id: 365331,
			title: 'The Name of the Rose',
			altTitles: ['Il nome della rosa'],
			authors: ['Umberto Eco', 'Co Writer'],
			seriesIds: [77],
			tags: [
				{ tagId: 11, tag: 'mysterious', category: 'mood', count: 27 },
				{ tagId: 21, tag: 'Mystery', category: 'genre', count: 6 }
			]
		});
		expect(hc.spent).toBe(2);
		expect(sent[0].variables).toMatchObject({ id: 365331 });
	});
});

describe('hardcover client: candidates', () => {
	const candidateReply = (alias: string, books: unknown[]) => ({ body: { data: { [alias]: books } } });

	it('asks for the genre pairs among the top three genres, with tag ids as variables', async () => {
		const { hc, sent } = client([{ body: { data: { c0: [], c1: [], c2: [] } } }]);
		await hc.candidates(source([tag(901, 'genre', 9), tag(902, 'genre', 8), tag(903, 'genre', 7), tag(904, 'genre', 1), tag(911, 'mood', 20)]), 'it');
		expect(hc.spent).toBe(3);
		const v = sent[0].variables;
		const pairs = [0, 1, 2].map((i) => [v[`a${i}`], v[`b${i}`]]);
		expect(pairs).toEqual([[901, 902], [901, 903], [902, 903]]);
		expect(v.lang).toBe('it');
		expect(sent[0].query).not.toMatch(/90[1-4]|911/);
	});

	it('tops up with genre and mood pairs when there are fewer than three genre pairs', async () => {
		const { hc, sent } = client([{ body: { data: { c0: [], c1: [], c2: [] } } }]);
		await hc.candidates(source([tag(1, 'genre', 9), tag(2, 'genre', 8), tag(31, 'mood', 20), tag(32, 'mood', 10)]), null);
		const v = sent[0].variables;
		expect([0, 1, 2].map((i) => [v[`a${i}`], v[`b${i}`]])).toEqual([[1, 2], [1, 31], [2, 31]]);
	});

	it('asks for one single-tag list when the book has one tag, and nothing when it has none', async () => {
		const one = client([{ body: { data: { c0: [] } } }]);
		await one.hc.candidates(source([tag(5, 'mood', 3)]), null);
		expect(one.hc.spent).toBe(1);
		expect(one.sent[0].variables).toMatchObject({ a0: 5 });

		const none = client([]);
		expect(await none.hc.candidates(source([]), null)).toEqual([]);
		expect(none.sent).toHaveLength(0);
	});

	it('maps a candidate with its authors, tags, featured series first volume and local edition, once per id', async () => {
		const book = ref(50, 'Harry Potter and the Order of the Phoenix', {
			alternative_titles: ['Harry Potter e l’Ordine della Fenice'],
			rating: 4.5,
			users_count: 9000,
			contributions: [
				{ contribution: 'Illustrator', author: { name: 'Mary GrandPré' } },
				{ contribution: 'Author', author: { name: 'J.K. Rowling' } }
			],
			cached_tags: {
				Genre: [{ tag: 'Fantasy', count: 40, spoilerRatio: 0 }],
				Mood: [{ tag: 'adventurous', count: 30, spoilerRatio: 0 }, { tag: 'sad', count: 5, spoilerRatio: 0.9 }],
				Tag: [{ tag: 'Plot driven', count: 99, spoilerRatio: 0 }]
			},
			featured_book_series: {
				position: 5,
				series: { id: 1185, name: 'Harry Potter', book_series: [{ book: ref(51, "Harry Potter and the Philosopher's Stone") }] }
			},
			editions: [{ title: 'Harry Potter e l’Ordine della Fenice', isbn_13: '9788869183157', isbn_10: null }]
		});
		const { hc } = client([candidateReply('c0', [book, book])]);
		const out = await hc.candidates(source([tag(1, 'genre', 9)]), 'it');
		expect(out).toHaveLength(1);
		expect(out[0]).toEqual({
			id: 50,
			slug: 'book-50',
			title: 'Harry Potter and the Order of the Phoenix',
			altTitles: ['Harry Potter e l’Ordine della Fenice'],
			authors: ['J.K. Rowling'],
			year: 2000,
			description: 'A book',
			coverUrl: 'https://assets.hardcover.app/50.jpg',
			isbn13: '9780000000050',
			isbn10: null,
			usersCount: 9000,
			rating: 4.5,
			tags: [
				{ tagId: 0, tag: 'Fantasy', category: 'genre', count: 40 },
				{ tagId: 0, tag: 'adventurous', category: 'mood', count: 30 }
			],
			series: {
				id: 1185,
				name: 'Harry Potter',
				position: 5,
				firstVolume: {
					id: 51,
					slug: 'book-51',
					title: "Harry Potter and the Philosopher's Stone",
					altTitles: [],
					authors: ['Author 51'],
					year: 2000,
					description: 'A book',
					coverUrl: 'https://assets.hardcover.app/51.jpg',
					isbn13: '9780000000051',
					isbn10: null
				}
			},
			localEdition: { title: 'Harry Potter e l’Ordine della Fenice', isbn13: '9788869183157', isbn10: null }
		});
	});
});

describe('hardcover client: requests', () => {
	it('sends the bearer token and the BookShelf User-Agent, never in the URL', async () => {
		const { hc, sent } = client([{ body: { data: { editions: [{ book_id: 1 }] } } }]);
		await hc.findBook({ isbn13: '9780000000001', isbn10: null, title: 'X', authors: [] });
		expect(sent[0].url).toBe('https://api.hardcover.app/v1/graphql');
		expect(sent[0].headers.authorization).toBe('Bearer tok-123');
		expect(sent[0].headers['user-agent']).toMatch(/^BookShelf\/\S+ \(self-hosted; similar books\)$/);
	});

	it('accepts a token saved with its "Bearer " prefix', async () => {
		const f = fakeFetch([{ body: { data: { editions: [{ book_id: 1 }] } } }]);
		await createHardcoverClient('Bearer tok-9', f.impl, noWait).findBook({ isbn13: '9780000000001', isbn10: null, title: 'X', authors: [] });
		expect(f.sent[0].headers.authorization).toBe('Bearer tok-9');
	});

	it.each([
		['401', { status: 401, body: { error: 'invalid_token' } }],
		['500', { status: 500, body: { error: 'An unknown error occurred' } }],
		['GraphQL errors', { body: { errors: [{ message: 'field not found' }] } }],
		['a timeout', Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })]
	] as [string, Reply][])('throws HardcoverUnavailable on %s', async (_label, reply) => {
		const { hc } = client([reply]);
		await expect(hc.findBook({ isbn13: '9780000000001', isbn10: null, title: 'X', authors: [] })).rejects.toBeInstanceOf(HardcoverUnavailable);
	});

	it('waits the stated seconds after a 429 and retries once', async () => {
		const waits: number[] = [];
		const f = fakeFetch([
			{ status: 429, body: { error: 'Too Many Requests', message: 'API rate limit exceeded. Try again in 2 seconds.' } },
			{ body: { data: { editions: [{ book_id: 7 }] } } }
		]);
		const hc = createHardcoverClient('t', f.impl, { sleep: async (ms) => { waits.push(ms); } });
		expect(await hc.findBook({ isbn13: '9780000000001', isbn10: null, title: 'X', authors: [] })).toBe(7);
		expect(waits).toContain(3000);
	});

	it('gives up at once when a 429 asks for a long wait', async () => {
		const waits: number[] = [];
		const f = fakeFetch([{ status: 429, body: { message: 'Daily limit reached. Try again in 3600 seconds.' } }]);
		const hc = createHardcoverClient('t', f.impl, { sleep: async (ms) => { waits.push(ms); } });
		await expect(hc.findBook({ isbn13: '9780000000001', isbn10: null, title: 'X', authors: [] })).rejects.toBeInstanceOf(HardcoverUnavailable);
		expect(waits.every((ms) => ms < 10_000)).toBe(true);
		expect(f.sent).toHaveLength(1);
	});

	it('gives up after a second 429', async () => {
		const tooMany = { status: 429, body: { message: 'Try again in 1 seconds.' } };
		const { hc } = client([tooMany, tooMany]);
		await expect(hc.findBook({ isbn13: '9780000000001', isbn10: null, title: 'X', authors: [] })).rejects.toBeInstanceOf(HardcoverUnavailable);
	});

	it('spaces requests at least 1.1 s apart', async () => {
		const waits: number[] = [];
		const f = fakeFetch([{ body: { data: { editions: [] } } }, { body: { data: { editions: [{ book_id: 3 }] } } }]);
		const hc = createHardcoverClient('t', f.impl, { sleep: async (ms) => { waits.push(ms); } });
		await hc.findBook({ isbn13: '9780000000001', isbn10: '0000000001', title: 'X', authors: [] });
		expect(waits.some((ms) => ms > 1000 && ms <= 1100)).toBe(true);
	});

	it('never spends more than 8 fields for findBook, source and candidates', async () => {
		const { hc } = client([
			{ body: { data: { editions: [] } } },
			{ body: { data: { editions: [] } } },
			{ body: { data: { search: { results: { hits: [
				{ document: { id: '2', title: 'X', alternative_titles: [], author_names: ['Y'], users_count: 1 } }
			] } } } } },
			{ body: { data: { taggable_counts: [
				{ count: 5, spoiler_ratio: 0, tag: { id: 1, tag: 'g1', tag_category: { slug: 'genre' } } },
				{ count: 4, spoiler_ratio: 0, tag: { id: 2, tag: 'g2', tag_category: { slug: 'genre' } } },
				{ count: 3, spoiler_ratio: 0, tag: { id: 3, tag: 'g3', tag_category: { slug: 'genre' } } },
				{ count: 2, spoiler_ratio: 0, tag: { id: 4, tag: 'm1', tag_category: { slug: 'mood' } } }
			], books_by_pk: { title: 'X', alternative_titles: [], book_series: [], contributions: [] } } } },
			{ body: { data: { c0: [], c1: [], c2: [] } } }
		]);
		const id = await hc.findBook({ isbn13: '9780000000001', isbn10: '0000000001', title: 'X', authors: ['Y'] });
		const src = await hc.source(id!);
		await hc.candidates(src, 'en');
		expect(hc.spent).toBeLessThanOrEqual(8);
	});
});

describe('hcTitleKey', () => {
	it('ignores case, accents, apostrophes and punctuation', () => {
		expect(hcTitleKey("L'amica geniale")).toBe(hcTitleKey('L’amica Geniale'));
		expect(hcTitleKey('Les Misérables')).toBe(hcTitleKey('Les miserables.'));
		expect(hcTitleKey('')).toBe('');
	});
});
