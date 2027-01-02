import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db, authors, books, bookAuthors, userPreferences } from '#lib/server/db/index.ts';
import { bookYear, getAuthorCountries, getPublicationYears } from '#lib/server/services/libraryOverviewService.ts';
import { getDashboardConfig, DEFAULT_DASHBOARD_CONFIG } from '#lib/server/services/userPreferencesService.ts';
import { seedDefaults, createUser, createAuthor, addBook } from '../helpers/fixtures';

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
