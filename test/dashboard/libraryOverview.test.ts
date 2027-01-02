import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
import { db, authors, books, bookAuthors, userPreferences } from '#lib/server/db/index.ts';
import { bookYear, getAuthorCountries, getAuthorCountryRow, getBooksByAuthorCountry, getCountryBookCards, getPublicationYears } from '#lib/server/services/libraryOverviewService.ts';
import { getDashboardConfig, DEFAULT_DASHBOARD_CONFIG } from '#lib/server/services/userPreferencesService.ts';
import { seedDefaults, createUser, createAuthor, addBook, setState, statusIdByKey } from '../helpers/fixtures';

let reader: number;
let other: number;

async function authorFrom(name: string, countryCode: string | null, countryLookupStatus: string | null = 'found') {
	const id = await createAuthor(name);
	await db.update(authors).set({ countryCode, countryLookupStatus }).where(eq(authors.id, id));
	return id;
}

async function dated(bookId: number, releaseDate: string | null, publishYear: number | null = null) {
	await db.update(books).set({ releaseDate, publishYear }).where(eq(books.id, bookId));
}

beforeAll(async () => {
	await seedDefaults();
	reader = await createUser('reader');
	other = await createUser('other');
});

beforeEach(async () => {
	await db.delete(books);
	await db.delete(authors);
});

describe('bookYear', () => {
	it('takes the first four digits of the first publication', () => {
		expect(bookYear('1862-03', 2020)).toBe(1862);
		expect(bookYear('1862', null)).toBe(1862);
	});

	it('falls back to the edition year', () => {
		expect(bookYear('unknown', 2020)).toBe(2020);
		expect(bookYear(null, 2020)).toBe(2020);
	});

	it('has no year without either', () => {
		expect(bookYear(null, null)).toBeNull();
		expect(bookYear('', 0)).toBeNull();
	});
});

describe('getAuthorCountries', () => {
	it('counts a book once when its co-authors share a country', async () => {
		const a = await authorFrom('Author A', 'FR');
		const b = await authorFrom('Author B', 'FR');
		await addBook({ title: 'Together', ownerId: reader, authorIds: [a, b] });

		const result = await getAuthorCountries(reader);

		expect(result.countries).toEqual([{ code: 'FR', count: 1 }]);
	});

	it('counts a book in each of its authors countries, most books first', async () => {
		const fr = await authorFrom('French', 'FR');
		const us = await authorFrom('American', 'US');
		await addBook({ title: 'Duo', ownerId: reader, authorIds: [fr, us] });
		await addBook({ title: 'Solo', ownerId: reader, authorIds: [us] });

		const result = await getAuthorCountries(reader);

		expect(result.countries).toEqual([
			{ code: 'US', count: 2 },
			{ code: 'FR', count: 1 }
		]);
	});

	it('does not count translators', async () => {
		const writer = await authorFrom('Writer', 'IT');
		const translator = await authorFrom('Translator', 'DE');
		const bookId = await addBook({ title: 'Translated', ownerId: reader, authorIds: [writer, translator] });
		await db
			.update(bookAuthors)
			.set({ role: 'Translator' })
			.where(and(eq(bookAuthors.bookId, bookId), eq(bookAuthors.authorId, translator)));

		const result = await getAuthorCountries(reader);

		expect(result.countries).toEqual([{ code: 'IT', count: 1 }]);
	});

	it('does not count foreword and afterword writers', async () => {
		const writer = await authorFrom('Writer', 'IT');
		const foreword = await authorFrom('Foreword Writer', 'GB');
		const afterword = await authorFrom('Afterword Writer', 'US');
		const bookId = await addBook({ title: 'With extras', ownerId: reader, authorIds: [writer, foreword, afterword] });
		await db.update(bookAuthors).set({ role: 'Foreword By' }).where(and(eq(bookAuthors.bookId, bookId), eq(bookAuthors.authorId, foreword)));
		await db.update(bookAuthors).set({ role: 'Afterword By' }).where(and(eq(bookAuthors.bookId, bookId), eq(bookAuthors.authorId, afterword)));

		const result = await getAuthorCountries(reader);

		expect(result.countries).toEqual([{ code: 'IT', count: 1 }]);
	});

	it('only counts books in the viewer library', async () => {
		const fr = await authorFrom('French', 'FR');
		await addBook({ title: 'Someone else', ownerId: other, authorIds: [fr] });

		const result = await getAuthorCountries(reader);

		expect(result.countries).toEqual([]);
		expect(result.withoutCountry).toBe(0);
	});

	it('counts books without a country and authors never looked up', async () => {
		const pending = await authorFrom('Pending', null, null);
		const unknown = await authorFrom('Unknown', null, 'no_match');
		const unreachable = await authorFrom('Unreachable', null, 'failed');
		await addBook({ title: 'Pending book', ownerId: reader, authorIds: [pending] });
		await addBook({ title: 'Unknown book', ownerId: reader, authorIds: [unknown] });
		await addBook({ title: 'Offline book', ownerId: reader, authorIds: [unreachable] });
		await addBook({ title: 'No author', ownerId: reader });

		const result = await getAuthorCountries(reader);

		expect(result.withoutCountry).toBe(4);
		// A failed lookup is retried, but an instance without internet must not say "looking up" for ever
		expect(result.pendingAuthors).toBe(1);
	});

	it('uses the legacy single author of a book without author links', async () => {
		const es = await authorFrom('Legacy', 'ES');
		const bookId = await addBook({ title: 'Old book', ownerId: reader });
		await db.update(books).set({ authorId: es }).where(eq(books.id, bookId));

		const result = await getAuthorCountries(reader);

		expect(result.countries).toEqual([{ code: 'ES', count: 1 }]);
	});
});

async function titles(ids: number[]): Promise<string[]> {
	const rows = ids.length === 0 ? [] : await db.select({ id: books.id, title: books.title }).from(books).where(inArray(books.id, ids));
	const byId = new Map(rows.map((r) => [r.id, r.title]));
	return ids.map((id) => byId.get(id) ?? `#${id}`);
}

async function withRole(bookId: number, authorId: number, role: string) {
	await db.update(bookAuthors).set({ role }).where(and(eq(bookAuthors.bookId, bookId), eq(bookAuthors.authorId, authorId)));
}

describe('getBooksByAuthorCountry', () => {
	it('lists the viewer books from the country by surname, then title', async () => {
		const eco = await authorFrom('Umberto Eco', 'IT');
		const calvino = await authorFrom('Italo Calvino', 'IT');
		await addBook({ title: 'Il nome della rosa', ownerId: reader, authorIds: [eco] });
		await addBook({ title: 'Le città invisibili', ownerId: reader, authorIds: [calvino] });
		await addBook({ title: 'Il barone rampante', ownerId: reader, authorIds: [calvino] });

		expect(await titles(await getBooksByAuthorCountry(reader, 'IT'))).toEqual(['Il barone rampante', 'Le città invisibili', 'Il nome della rosa']);
	});

	it('accepts a lower-case code and gives nothing for an unknown one', async () => {
		const eco = await authorFrom('Umberto Eco', 'IT');
		await addBook({ title: 'Il nome della rosa', ownerId: reader, authorIds: [eco] });

		expect(await titles(await getBooksByAuthorCountry(reader, 'it'))).toEqual(['Il nome della rosa']);
		expect(await getBooksByAuthorCountry(reader, 'ZZ')).toEqual([]);
	});

	async function mixedLibrary() {
		const writerFr = await authorFrom('Writer Dubois', 'FR');
		const translatorIt = await authorFrom('Translator Rossi', 'IT');
		const legacyEs = await authorFrom('Legacy Garcia', 'ES');
		const italianA = await authorFrom('Anna Bianchi', 'IT');
		const italianB = await authorFrom('Bruno Verdi', 'IT');
		const american = await authorFrom('Carl Smith', 'US');

		const translated = await addBook({ title: 'Translated', ownerId: reader, authorIds: [writerFr, translatorIt] });
		await withRole(translated, translatorIt, 'Translator');
		const old = await addBook({ title: 'Old book', ownerId: reader });
		await db.update(books).set({ authorId: legacyEs }).where(eq(books.id, old));
		await addBook({ title: 'Not mine', ownerId: other, authorIds: [italianA] });
		await addBook({ title: 'Duo', ownerId: reader, authorIds: [italianA, american] });
		await addBook({ title: 'Italian pair', ownerId: reader, authorIds: [italianA, italianB] });
	}

	it('follows the map rules', async () => {
		await mixedLibrary();

		expect(await titles(await getBooksByAuthorCountry(reader, 'IT'))).toEqual(['Duo', 'Italian pair']);
		expect(await titles(await getBooksByAuthorCountry(reader, 'FR'))).toEqual(['Translated']);
		expect(await titles(await getBooksByAuthorCountry(reader, 'ES'))).toEqual(['Old book']);
		expect(await titles(await getBooksByAuthorCountry(reader, 'US'))).toEqual(['Duo']);
	});

	it('matches the map count for every country', async () => {
		await mixedLibrary();

		const { countries } = await getAuthorCountries(reader);

		expect(countries.length).toBeGreaterThan(0);
		for (const { code, count } of countries) {
			expect((await getBooksByAuthorCountry(reader, code)).length, code).toBe(count);
		}
	});
});

describe('getAuthorCountryRow', () => {
	const title = (i: number) => `Book ${String(i).padStart(2, '0')}`;

	it('gives the first ten and the total', async () => {
		const a = await authorFrom('Author A', 'IT');
		for (let i = 10; i >= 0; i--) await addBook({ title: title(i), ownerId: reader, authorIds: [a] });

		const row = await getAuthorCountryRow(reader, 'IT');

		expect(row.total).toBe(11);
		expect(row.books.map((b) => b.title)).toEqual(Array.from({ length: 10 }, (_, i) => title(i)));
		expect(row.books.every((b) => b.isDone === false && b.authorName === 'Author A')).toBe(true);
	});

	it('has everything and nothing more when there are ten', async () => {
		const a = await authorFrom('Author A', 'IT');
		for (let i = 0; i < 10; i++) await addBook({ title: title(i), ownerId: reader, authorIds: [a] });

		const row = await getAuthorCountryRow(reader, 'IT');

		expect(row.total).toBe(10);
		expect(row.books).toHaveLength(10);
	});

	it('names the author from the country, not the book main author', async () => {
		const italian = await authorFrom('Anna Bianchi', 'IT');
		const american = await authorFrom('Carl Smith', 'US');
		await addBook({ title: 'Duo', ownerId: reader, authorIds: [italian, american] });

		expect((await getAuthorCountryRow(reader, 'US')).books.map((b) => b.authorName)).toEqual(['Carl Smith']);
		expect((await getAuthorCountryRow(reader, 'IT')).books.map((b) => b.authorName)).toEqual(['Anna Bianchi']);
	});

	it('names the legacy single author of a book without author links', async () => {
		const es = await authorFrom('Legacy Garcia', 'ES');
		const bookId = await addBook({ title: 'Old book', ownerId: reader });
		await db.update(books).set({ authorId: es }).where(eq(books.id, bookId));

		expect((await getAuthorCountryRow(reader, 'ES')).books.map((b) => b.authorName)).toEqual(['Legacy Garcia']);
	});

	it('shows the viewer status without dimming read books', async () => {
		const a = await authorFrom('Author A', 'IT');
		const bookId = await addBook({ title: 'Read one', ownerId: reader, authorIds: [a] });
		await setState(reader, bookId, { status: 'READ' });

		const row = await getAuthorCountryRow(reader, 'IT');

		expect(row.books[0].status?.id).toBe(await statusIdByKey('READ'));
		expect(row.books[0].isDone).toBe(false);
	});
});

describe('getCountryBookCards', () => {
	it('gives every book of the country as cards, in the row order, named by the author from it', async () => {
		const italian = await authorFrom('Anna Bianchi', 'IT');
		const american = await authorFrom('Carl Smith', 'US');
		const other = await authorFrom('Zeno Rossi', 'US');
		await addBook({ title: 'Duo', ownerId: reader, authorIds: [italian, american] });
		await addBook({ title: 'Alone', ownerId: reader, authorIds: [other] });

		const cards = await getCountryBookCards(reader, 'US');

		// Rossi before Smith
		expect(cards.map((c) => [c.title, c.authorName])).toEqual([
			['Alone', 'Zeno Rossi'],
			['Duo', 'Carl Smith']
		]);
	});
});

describe('getPublicationYears', () => {
	it('groups the viewer books by year with up to three titles', async () => {
		for (const title of ['D', 'B', 'A', 'C']) await dated(await addBook({ title, ownerId: reader }), '1862-01-01');
		await dated(await addBook({ title: 'Edition only', ownerId: reader }), null, 1952);
		await dated(await addBook({ title: 'Undated', ownerId: reader }), null, null);
		await dated(await addBook({ title: 'Not mine', ownerId: other }), '1700');

		const result = await getPublicationYears(reader);

		expect(result.years).toEqual([
			{ year: 1862, count: 4, titles: ['A', 'B', 'C'] },
			{ year: 1952, count: 1, titles: ['Edition only'] }
		]);
		expect(result.withoutYear).toBe(1);
	});
});

describe('dashboard sections', () => {
	it('adds missing default sections to a saved config', async () => {
		const saved = { sections: DEFAULT_DASHBOARD_CONFIG.sections.filter((s) => s.id !== 'authors-map' && s.id !== 'publication-timeline') };
		await db.delete(userPreferences).where(eq(userPreferences.userId, reader));
		await db.insert(userPreferences).values({ userId: reader, dashboardConfig: JSON.stringify(saved) });

		const config = await getDashboardConfig(reader);

		expect(config.sections.map((s) => s.id)).toEqual(DEFAULT_DASHBOARD_CONFIG.sections.map((s) => s.id));
		expect(config.sections.find((s) => s.id === 'authors-map')?.enabled).toBe(true);
		expect(config.sections.find((s) => s.id === 'publication-timeline')?.enabled).toBe(true);
	});
});
