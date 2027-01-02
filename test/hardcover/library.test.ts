import { describe, it, expect, beforeEach } from 'vitest';
import { createHardcoverLibrary, HardcoverWriteRefused } from '#lib/server/services/hardcoverLibrary.ts';
import { HardcoverUnavailable } from '#lib/server/services/hardcoverApi.ts';

const TOKEN = 'hc_pat_library-test';
type Sent = { query: string; variables: Record<string, unknown> };

/** A fake Hardcover: `answer` picks the data for each request from its query text */
function fakeHardcover(answer: (q: Sent) => unknown) {
	const sent: Sent[] = [];
	const impl = (async (_url: string | URL | Request, init?: RequestInit) => {
		const body = JSON.parse(String(init?.body)) as Sent;
		sent.push(body);
		return new Response(JSON.stringify({ data: answer(body) }), { status: 200, headers: { 'content-type': 'application/json' } });
	}) as typeof fetch;
	return { impl, sent };
}
const noSleep = async () => {};

function userBook(id: number, bookId: number, o: Record<string, unknown> = {}) {
	return {
		id,
		book_id: bookId,
		edition_id: bookId * 10,
		status_id: 3,
		rating: 4.5,
		updated_at: '2026-06-01T10:00:00+00:00',
		first_started_reading_date: null,
		last_read_date: null,
		user_book_reads: [{ started_at: '2026-03-01', finished_at: '2026-04-02T00:00:00' }],
		book: { title: `Book ${bookId}`, alternative_titles: [`Alt ${bookId}`], contributions: [{ contribution: null, author: { name: 'Umberto Eco' } }, { contribution: 'Translator', author: { name: 'William Weaver' } }] },
		edition: { isbn_13: `97800000${bookId}`, isbn_10: null, asin: null },
		...o
	};
}

beforeEach(() => {
	delete (globalThis as Record<string, unknown>).__hardcoverPace;
	delete (globalThis as Record<string, unknown>).__hardcoverQuota;
});

describe('library', () => {
	it('pages user_books 100 at a time until a short page', async () => {
		const page1 = Array.from({ length: 100 }, (_, i) => userBook(i + 1, 1000 + i));
		const page2 = [userBook(101, 2000)];
		const hc = fakeHardcover((q) => {
			if (q.query.includes('user_books(')) return { user_books: q.variables.offset === 0 ? page1 : q.variables.offset === 100 ? page2 : [] };
			if (q.query.includes('lists(')) return { lists: [{ id: 9, list_books: [] }] };
			return {};
		});
		const lib = createHardcoverLibrary(TOKEN, { fetchImpl: hc.impl, sleep: noSleep });
		const entries = await lib.library(7);
		expect(entries).toHaveLength(101);
		expect(hc.sent.filter((s) => s.query.includes('user_books(')).map((s) => s.variables.offset)).toEqual([0, 100]);
		const e = entries[0];
		expect(e.side).toEqual({ statusId: 3, owned: false, rating: 4.5, startedAt: '2026-03-01', finishedAt: '2026-04-02', updatedAt: '2026-06-01T10:00:00+00:00' });
		expect(e.authors).toEqual(['Umberto Eco']);
		expect(e.altTitles).toEqual(['Alt 1000']);
		expect(e.identifiers.isbn13).toEqual(['978000001000']);
		expect(e.hasRead).toBe(true);
		expect(e.userBookId).toBe(1);
	});

	it('adds Owned books with no user_book as statusId null, owned true, and marks owned user_books', async () => {
		const hc = fakeHardcover((q) => {
			if (q.query.includes('user_books(')) return { user_books: [userBook(1, 500)] };
			if (q.query.includes('lists(')) return {
				lists: [{ id: 9, list_books: [
					{ book_id: 500, edition_id: 5000, book: { title: 'Book 500', alternative_titles: [], contributions: [] }, edition: null },
					{ book_id: 600, edition_id: 6000, book: { title: 'Owned only', alternative_titles: [], contributions: [{ contribution: null, author: { name: 'A B' } }] }, edition: { isbn_13: '9781111111111', isbn_10: null, asin: null } }
				] }]
			};
			return {};
		});
		const entries = await createHardcoverLibrary(TOKEN, { fetchImpl: hc.impl, sleep: noSleep }).library(7);
		const held = entries.find((e) => e.hcBookId === 500)!;
		const ownedOnly = entries.find((e) => e.hcBookId === 600)!;
		expect(held.side.owned).toBe(true);
		expect(ownedOnly).toMatchObject({ userBookId: null, editionId: 6000, title: 'Owned only', hasRead: false });
		expect(ownedOnly.side).toEqual({ statusId: null, owned: true, rating: null, startedAt: null, finishedAt: null, updatedAt: null });
	});
});

describe('lookups', () => {
	it('sends at most 100 identifiers per editions request', async () => {
		const isbn13 = Array.from({ length: 150 }, (_, i) => `978${String(i).padStart(10, '0')}`);
		const hc = fakeHardcover(() => ({ editions: [{ id: 1, book_id: 2, isbn_13: isbn13[0], isbn_10: null, asin: null }] }));
		const found = await createHardcoverLibrary(TOKEN, { fetchImpl: hc.impl, sleep: noSleep }).editionsByIdentifiers({ isbn13, isbn10: ['123456789X'], asin: [] });
		expect(hc.sent).toHaveLength(2);
		for (const s of hc.sent) {
			const n = ((s.variables.isbn13 as string[]) ?? []).length + ((s.variables.isbn10 as string[]) ?? []).length + ((s.variables.asin as string[]) ?? []).length;
			expect(n).toBeLessThanOrEqual(100);
		}
		expect(found[0]).toEqual({ editionId: 1, hcBookId: 2, isbn13: isbn13[0], isbn10: null, asin: null });
	});

	it('makes no request for an empty identifier list', async () => {
		const hc = fakeHardcover(() => ({}));
		expect(await createHardcoverLibrary(TOKEN, { fetchImpl: hc.impl, sleep: noSleep }).editionsByIdentifiers({ isbn13: [], isbn10: [], asin: [] })).toEqual([]);
		expect(hc.sent).toHaveLength(0);
	});

	it('reads book details with the default edition', async () => {
		const hc = fakeHardcover(() => ({ books: [{ id: 365331, slug: 'the-name-of-the-rose', title: 'The Name of the Rose', alternative_titles: ['Il nome della rosa'], description: 'A mystery', release_year: 1980, cached_image: { url: 'https://img/x.jpg' }, contributions: [{ contribution: null, author: { name: 'Umberto Eco' } }], default_physical_edition_id: 9226998, default_ebook_edition_id: null, default_audio_edition_id: null, pages: 556, default_physical_edition: { isbn_13: '9780156001311', isbn_10: '0156001314', asin: null, pages: 502 }, featured_book_series: null }] }));
		const [b] = await createHardcoverLibrary(TOKEN, { fetchImpl: hc.impl, sleep: noSleep }).books([365331]);
		expect(b).toEqual({ hcBookId: 365331, editionId: 9226998, title: 'The Name of the Rose', altTitles: ['Il nome della rosa'], authors: ['Umberto Eco'], description: 'A mystery', year: 1980, isbn13: '9780156001311', isbn10: '0156001314', asin: null, coverUrl: 'https://img/x.jpg', series: null, slug: 'the-name-of-the-rose', pages: 556 });
	});

	it('takes the page count of the default physical edition when the book has none', async () => {
		const hc = fakeHardcover(() => ({ books: [{ id: 7, slug: 'b', title: 'B', description: null, release_year: null, cached_image: null, contributions: [], default_physical_edition_id: 70, default_physical_edition: { isbn_13: null, isbn_10: null, asin: null, pages: 240 }, featured_book_series: null }] }));
		const [b] = await createHardcoverLibrary(TOKEN, { fetchImpl: hc.impl, sleep: noSleep }).books([7]);
		expect(b.pages).toBe(240);
		expect(hc.sent[0].query).toMatch(/\bpages\b/);
	});
});

describe('search', () => {
	/** An edition the editions lookup answers with, and the titles, readers and authors of its work */
	const edition = (bookId: number, o: { title: string; work?: string; alt?: string[]; users?: number; authors?: string[] }) => ({
		book_id: bookId,
		title: o.title,
		isbn_13: null,
		isbn_10: null,
		book: { title: o.work ?? o.title, alternative_titles: o.alt ?? [], users_count: o.users ?? 0, contributions: (o.authors ?? []).map((name) => ({ contribution: 'Author', author: { name } })) }
	});
	/** Hardcover answering the editions lookup with `eds` and a search with `docs` */
	const answering = (eds: ReturnType<typeof edition>[], docs: Record<string, unknown>[] = []) =>
		fakeHardcover((q) => (q.query.includes('search(') ? { search: { results: { hits: docs.map((document) => ({ document })) } } } : { editions: eds }));
	const search = (hc: ReturnType<typeof fakeHardcover>, title: string, authors: string[]) =>
		createHardcoverLibrary(TOKEN, { fetchImpl: hc.impl, sleep: noSleep }).search(title, authors);

	it('finds the work an edition with our title belongs to, the one with the most readers, in one request', async () => {
		// Hardcover keeps Italian editions of Les Misérables under the French work, and a few loose copies as works of their own
		const hc = answering([
			edition(3142946, { title: 'I miserabili', users: 5, authors: ['Victor Hugo'] }),
			edition(370972, { title: 'I Miserabili', work: 'Les Misérables', alt: ['Los miserables'], users: 3505, authors: ['Victor Hugo'] })
		]);
		const hits = await search(hc, 'I miserabili', ['Victor Hugo']);
		expect(hits).toEqual([{ hcBookId: 370972, title: 'Les Misérables', altTitles: ['Los miserables', 'I Miserabili'], authors: ['Victor Hugo'] }]);
		expect(hc.sent).toHaveLength(1);
		expect(hc.sent[0].variables.where).toEqual({ _or: [{ title: { _in: expect.arrayContaining(['I miserabili', 'I Miserabili']) } }], book_id: { _is_null: false } });
		expect(hc.sent[0].query).toMatch(/order_by: \{book: \{users_count: desc\}\}, limit: 20/);
	});

	it('matches an author whose name is transliterated another way', async () => {
		const hc = answering([edition(1973931, { title: 'Guerra e pace', work: 'War and Peace', users: 3680, authors: ['Leo Tolstoy'] })]);
		expect((await search(hc, 'Guerra e pace', ['Lev Tolstoj'])).map((h) => h.hcBookId)).toEqual([1973931]);
	});

	it('takes the most-read work with our title over a lone copy filed with the author\'s shorter name', async () => {
		const hc = answering([
			edition(748391, { title: 'Don Chisciotte della Mancia', work: 'Don Quixote', users: 3343, authors: ['Miguel de Cervantes Saavedra'] }),
			edition(3008597, { title: 'Don Chisciotte della Mancia', users: 1, authors: ['Miguel de Cervantes'] })
		]);
		expect((await search(hc, 'Don Chisciotte della Mancia', ['Miguel de Cervantes'])).map((h) => h.hcBookId)).toEqual([748391]);
	});

	it('skips a popular work that holds only a stray edition with our title', async () => {
		// One "L'Assommoir" edition is filed under Germinal; the others are under the work itself
		const assommoir = () => edition(660657, { title: "L'Assommoir", users: 61, authors: ['Émile Zola'] });
		const hc = answering([edition(341667, { title: "L'Assommoir", work: 'Germinal', users: 439, authors: ['Émile Zola'] }), ...[1, 2, 3, 4, 5].map(assommoir)]);
		expect((await search(hc, "L'Assommoir", ['Émile Zola'])).map((h) => h.hcBookId)).toEqual([660657]);
	});

	it('takes an edition credited to any one of our authors', async () => {
		const hc = answering([edition(31, { title: 'La donna della domenica', work: 'The Sunday Woman', users: 40, authors: ['Franco Lucentini'] })]);
		expect((await search(hc, 'La donna della domenica', ['Carlo Fruttero', 'Franco Lucentini'])).map((h) => h.hcBookId)).toEqual([31]);
	});

	it('searches "<title> <author>" among books, 5 per page, when no edition with our title has our author', async () => {
		const hc = answering(
			[edition(5, { title: 'Il nome della rosa', users: 50, authors: ['Umberto Saba'] })],
			[{ id: '365331', title: 'The Name of the Rose', alternative_titles: ['Il nome della rosa'], author_names: ['Umberto Eco'] }]
		);
		const hits = await search(hc, 'Il nome della rosa', ['Umberto Eco']);
		expect(hc.sent).toHaveLength(2);
		expect(hc.sent[1].variables).toMatchObject({ q: 'Il nome della rosa Umberto Eco', perPage: 5 });
		expect(hc.sent[1].query).toContain('query_type: "Book"');
		expect(hits).toEqual([{ hcBookId: 365331, title: 'The Name of the Rose', altTitles: ['Il nome della rosa'], authors: ['Umberto Eco'] }]);
	});

	it('looks a book without an author up by search alone: a bare title would take whichever book is most read', async () => {
		const hc = answering([edition(9, { title: 'Poems', users: 9000, authors: ['Someone'] })]);
		await search(hc, 'Poems', []);
		expect(hc.sent).toHaveLength(1);
		expect(hc.sent[0].query).toContain('search(');
	});
});

describe('writes', () => {
	it('inserts a user_book with book, edition, status, rating and imported, never owned', async () => {
		const hc = fakeHardcover(() => ({ insert_user_book: { id: 77, error: null, user_book: { id: 77, updated_at: '2026-06-02T00:00:00+00:00' } } }));
		const res = await createHardcoverLibrary(TOKEN, { fetchImpl: hc.impl, sleep: noSleep }).insertUserBook({ hcBookId: 5, editionId: 50, statusId: 3, rating: 4, imported: true });
		expect(res).toEqual({ userBookId: 77, updatedAt: '2026-06-02T00:00:00+00:00' });
		const object = hc.sent[0].variables.object as Record<string, unknown>;
		expect(object).toEqual({ book_id: 5, edition_id: 50, status_id: 3, rating: 4, imported: true });
		expect(object).not.toHaveProperty('owned');
	});

	it('turns an error in a mutation answer into HardcoverUnavailable', async () => {
		const hc = fakeHardcover(() => ({ insert_user_book: { id: null, error: 'Book not found', user_book: null } }));
		await expect(createHardcoverLibrary(TOKEN, { fetchImpl: hc.impl, sleep: noSleep }).insertUserBook({ hcBookId: 5, editionId: null, statusId: 1, rating: null, imported: false })).rejects.toBeInstanceOf(HardcoverWriteRefused);
	});

	it('updates only the fields given, a null rating included', async () => {
		const hc = fakeHardcover(() => ({ update_user_book: { id: 77, error: null, user_book: { updated_at: '2026-06-03T00:00:00+00:00' } } }));
		await createHardcoverLibrary(TOKEN, { fetchImpl: hc.impl, sleep: noSleep }).updateUserBook(77, { rating: null });
		expect(hc.sent[0].variables).toEqual({ id: 77, object: { rating: null } });
	});

	it('marks an edition owned with edition_owned', async () => {
		const hc = fakeHardcover(() => ({ edition_owned: { id: 1 } }));
		await createHardcoverLibrary(TOKEN, { fetchImpl: hc.impl, sleep: noSleep }).markOwned(33608948);
		expect(hc.sent[0].query).toContain('edition_owned(id: $id)');
		expect(hc.sent[0].variables).toEqual({ id: 33608948 });
	});

	it('finds ListActivities of given books since a time, then deletes them by id', async () => {
		const hc = fakeHardcover((q) => {
			if (q.query.includes('me {')) return { me: [{ id: 7, username: 'u' }] };
			if (q.query.includes('activities(')) return { activities: [{ id: 11 }, { id: 12 }] };
			if (q.query.includes('delete_activities')) return { delete_activities: { affected_rows: 2 } };
			return {};
		});
		const lib = createHardcoverLibrary(TOKEN, { fetchImpl: hc.impl, sleep: noSleep });
		const ids = await lib.ownedActivitiesSince([5, 6], '2026-06-01T00:00:00Z');
		expect(ids).toEqual([11, 12]);
		const q = hc.sent.find((s) => s.query.includes('activities('))!;
		expect(q.query).toContain('ListActivity');
		expect(q.variables).toMatchObject({ u: 7, books: [5, 6], since: '2026-06-01T00:00:00Z' });
		await lib.deleteActivities(ids);
		expect(hc.sent.at(-1)!.variables).toEqual({ ids: [11, 12] });
	});
});
