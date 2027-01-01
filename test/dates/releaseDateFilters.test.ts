import { describe, it, expect, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, books } from '#lib/server/db/index.ts';
import { advancedSearch } from '#lib/server/services/searchService.ts';
import { previewFilter } from '#lib/server/services/magicShelfService.ts';
import { seedDefaults, createUser, addBook } from '../helpers/fixtures';

let userId: number;
const ids: Record<string, number> = {};

async function bookReleased(title: string, releaseDate: string): Promise<void> {
	ids[title] = await addBook({ title, ownerId: userId });
	await db.update(books).set({ releaseDate }).where(eq(books.id, ids[title]));
}

beforeAll(async () => {
	await seedDefaults();
	userId = await createUser('reader');
	await bookReleased('Year only', '1862');
	await bookReleased('Year and month', '1862-03');
	await bookReleased('Full date', '1862-04-03');
	await bookReleased('Year before', '1861');
});

const titles = (items: { title: string }[]) => items.map((b) => b.title).sort();

describe('release date ranges with partial dates', () => {
	it('advanced search counts a year or year-month from its first day', async () => {
		const result = await advancedSearch(
			{ releaseFrom: '1862-01-01', releaseTo: '1862-12-31' },
			{ id: userId, role: 'member' }
		);
		expect(titles(result.items)).toEqual(['Full date', 'Year and month', 'Year only']);
	});

	it('a magic shelf "on or after" rule keeps year-only and year-month books', async () => {
		const result = await previewFilter(
			{ field: 'releaseDate', operator: 'greater_or_equal', value: '1862-01-01' },
			{ userId }
		);
		expect(titles(result.books)).toEqual(['Full date', 'Year and month', 'Year only']);
	});

	it('a magic shelf "between" rule keeps year-only and year-month books', async () => {
		const result = await previewFilter(
			{ field: 'releaseDate', operator: 'between', value: ['1862-01-01', '1862-12-31'] },
			{ userId }
		);
		expect(titles(result.books)).toEqual(['Full date', 'Year and month', 'Year only']);
	});
});
