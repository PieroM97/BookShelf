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

/** An edition the editions lookup answers with, and the readers and authors of its book */
const edition = (bookId: number, over: { title?: string; isbn13?: string | null; isbn10?: string | null; users?: number; authors?: string[] } = {}) => ({
	book_id: bookId,
	title: over.title ?? 'X',
	isbn_13: over.isbn13 ?? null,
	isbn_10: over.isbn10 ?? null,
	book: { users_count: over.users ?? 0, contributions: (over.authors ?? []).map((name) => ({ contribution: 'Author', author: { name } })) }
});
const editions = (...list: ReturnType<typeof edition>[]): Reply => ({ body: { data: { editions: list } } });
const searchHits = (...docs: Record<string, unknown>[]): Reply => ({ body: { data: { search: { results: { hits: docs.map((document) => ({ document })) } } } } });
type EditionsWhere = { _or: Record<string, { _eq?: string; _in?: string[] }>[] };
const orOf = (s: Sent) => (s.variables.where as EditionsWhere)._or;

describe('hardcover client: finding the book', () => {
	it('finds a book by ISBN-13 with one field', async () => {
		const { hc, sent } = client([editions(edition(42, { isbn13: '9788845278655', title: 'Il nome della rosa', users: 900, authors: ['Umberto Eco'] }))]);
		const id = await hc.findBook({ isbn13: '978-88-452-7865-5', isbn10: null, title: 'Il nome della rosa', authors: ['Umberto Eco'] });
		expect(id).toBe(42);
		expect(hc.spent).toBe(1);
		expect(orOf(sent[0])).toContainEqual({ isbn_13: { _eq: '9788845278655' } });
	});

	it('asks for the ISBN-13, the ISBN-10 and the title in one request, then searches', async () => {
		const { hc, sent } = client([editions(), searchHits()]);
		expect(await hc.findBook({ isbn13: '9780000000001', isbn10: '0000000001', title: 'X', authors: ['Y'] })).toBeNull();
		expect(orOf(sent[0])).toEqual([{ isbn_13: { _eq: '9780000000001' } }, { isbn_10: { _eq: '0000000001' } }, { title: { _in: ['X'] } }]);
		expect(Object.keys(sent[1].variables)).toEqual(['q']);
		expect(hc.spent).toBe(2);
	});

	it('asks for the title as written, in sentence case and in title case, with either apostrophe', async () => {
		const { hc, sent } = client([editions(), searchHits()]);
		await hc.findBook({ isbn13: null, isbn10: null, title: "l'amica geniale", authors: ['Elena Ferrante'] });
		expect(new Set(orOf(sent[0])[0].title._in)).toEqual(
			new Set(["l'amica geniale", "L'amica geniale", "L'Amica Geniale", 'l’amica geniale', 'L’amica geniale', 'L’Amica Geniale'])
		);
	});

	it('finds the work an edition with our title belongs to, the one with the most readers', async () => {
		// Hardcover keeps Italian editions of Les Misérables under the French work, and a few loose copies as works of their own
		const { hc, sent } = client([
			editions(
				edition(3142946, { title: 'I miserabili', users: 5, authors: ['Victor Hugo'] }),
				edition(370972, { title: 'I miserabili', users: 3505, authors: ['Victor Hugo'] })
			)
		]);
		expect(await hc.findBook({ isbn13: null, isbn10: null, title: 'I miserabili', authors: ['Victor Hugo'] })).toBe(370972);
		expect(sent).toHaveLength(1);
	});

	it('prefers the most-read work with our title and author over a lone work the ISBN points to', async () => {
		const { hc } = client([
			editions(
				edition(3008597, { isbn13: '9788858618110', title: 'Don Chisciotte della Mancia', users: 1, authors: ['Miguel de Cervantes'] }),
				edition(748391, { title: 'Don Chisciotte della Mancia', users: 3343, authors: ['Miguel de Cervantes Saavedra'] })
			)
		]);
		expect(await hc.findBook({ isbn13: '9788858618110', isbn10: null, title: 'Don Chisciotte della Mancia', authors: ['Miguel de Cervantes'] })).toBe(748391);
	});

	it('skips a popular work that holds only a stray edition with our title', async () => {
		// One "L'Assommoir" edition is filed under Germinal; the others are under the work itself
		const assommoir = (users: number) => edition(660657, { title: "L'Assommoir", users, authors: ['Émile Zola'] });
		const { hc } = client([
			editions(edition(341667, { title: "L'Assommoir", users: 439, authors: ['Émile Zola'] }), ...[1, 2, 3, 4, 5].map(() => assommoir(61)))
		]);
		expect(await hc.findBook({ isbn13: null, isbn10: null, title: "L'Assommoir", authors: ['Émile Zola'] })).toBe(660657);
	});

	it('keeps the ISBN match when the editions with our title are by someone else', async () => {
		const { hc } = client([
			editions(
				edition(9001, { isbn13: '9788800000001', title: 'Fame', users: 3, authors: ['Knut Hamsun'] }),
				edition(9002, { title: 'Fame', users: 800, authors: ['Someone Else'] })
			)
		]);
		expect(await hc.findBook({ isbn13: '9788800000001', isbn10: null, title: 'Fame', authors: ['Knut Hamsun'] })).toBe(9001);
	});

	it('matches an author whose name is transliterated another way', async () => {
		const { hc } = client([editions(edition(1973931, { title: 'Guerra e pace', users: 3680, authors: ['Leo Tolstoy'] }))]);
		expect(await hc.findBook({ isbn13: null, isbn10: null, title: 'Guerra e pace', authors: ['Tolstoj, Lev'] })).toBe(1973931);
	});

	it('never takes an edition with our title whose author only shares a first name', async () => {
		const { hc } = client([editions(edition(5, { title: 'I miserabili', users: 50, authors: ['Victor Serge'] })), searchHits()]);
		expect(await hc.findBook({ isbn13: null, isbn10: null, title: 'I miserabili', authors: ['Victor Hugo'] })).toBeNull();
	});

	it('falls back to search and accepts an alternative-title match', async () => {
		const { hc } = client([
			editions(),
			searchHits({ id: '9', title: 'The Name of the Rose', alternative_titles: ['Il nome della rosa'], author_names: ['Umberto Eco'], users_count: 900 })
		]);
		const id = await hc.findBook({ isbn13: null, isbn10: null, title: 'Il nome della rosa', authors: ['Eco, Umberto'] });
		expect(id).toBe(9);
	});

	it('picks the matching hit with the most readers, whatever the apostrophe', async () => {
		const { hc } = client([
			editions(),
			searchHits(
				{ id: '3133600', title: 'L’amica geniale', alternative_titles: ['L’amica geniale'], author_names: ['Chiara Lagani', 'Elena Ferrante'], users_count: 6 },
				{ id: '1809', title: 'My Brilliant Friend', alternative_titles: ['My Brilliant Friend', "L'amica geniale"], author_names: ['Elena Ferrante', 'Ann Goldstein'], users_count: 2333 }
			)
		]);
		const id = await hc.findBook({ isbn13: null, isbn10: null, title: "L'amica geniale", authors: ['Ferrante, Elena'] });
		expect(id).toBe(1809);
	});

	it('accepts a search hit whose author is transliterated another way', async () => {
		const { hc } = client([
			editions(),
			searchHits({ id: '77', title: 'Crime and Punishment', alternative_titles: ['Delitto e castigo'], author_names: ['Fyodor Dostoevsky'], users_count: 4000 })
		]);
		expect(await hc.findBook({ isbn13: null, isbn10: null, title: 'Delitto e castigo', authors: ['Fëdor Dostoevskij'] })).toBe(77);
	});

	it('never matches a book without authors on its title alone', async () => {
		const { hc, sent } = client([]);
		expect(await hc.findBook({ isbn13: null, isbn10: null, title: 'Poems', authors: [] })).toBeNull();
		expect(sent).toHaveLength(0);
	});

	it('looks a book without authors up by ISBN only', async () => {
		const { hc, sent } = client([editions()]);
		expect(await hc.findBook({ isbn13: '9780000000001', isbn10: null, title: 'Poems', authors: [] })).toBeNull();
		expect(orOf(sent[0])).toEqual([{ isbn_13: { _eq: '9780000000001' } }]);
		expect(sent).toHaveLength(1);
	});

	it('rejects a search hit whose author does not match', async () => {
		const { hc } = client([
			editions(),
			searchHits({ id: '5', title: 'Il nome della rosa', alternative_titles: [], author_names: ['Someone Else'], users_count: 50 })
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
		const { hc, sent } = client([editions(edition(1, { isbn13: '9780000000001' }))]);
		await hc.findBook({ isbn13: '9780000000001', isbn10: null, title: 'X', authors: [] });
		expect(sent[0].url).toBe('https://api.hardcover.app/v1/graphql');
		expect(sent[0].headers.authorization).toBe('Bearer tok-123');
		expect(sent[0].headers['user-agent']).toMatch(/^BookShelf\/\S+ \(self-hosted; similar books\)$/);
	});

	it('accepts a token saved with its "Bearer " prefix', async () => {
		const f = fakeFetch([editions(edition(1, { isbn13: '9780000000001' }))]);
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
			editions(edition(7, { isbn13: '9780000000001' }))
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
		const f = fakeFetch([editions(), searchHits()]);
		const hc = createHardcoverClient('t', f.impl, { sleep: async (ms) => { waits.push(ms); } });
		await hc.findBook({ isbn13: '9780000000001', isbn10: '0000000001', title: 'X', authors: ['Y'] });
		expect(waits.some((ms) => ms > 1000 && ms <= 1100)).toBe(true);
	});

	it('never spends more than 8 fields for findBook, source and candidates', async () => {
		const { hc } = client([
			editions(),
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
