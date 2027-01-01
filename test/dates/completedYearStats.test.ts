import { describe, it, expect, beforeAll } from 'vitest';
import { applyStatusChange } from '#lib/server/services/statusService.ts';
import { createChallenge, createGoal, getActiveGoal, getChallengesForYear } from '#lib/server/services/goalsService.ts';
import { getDashboardStats, getReadingTimeline } from '#lib/server/services/statsService.ts';
import { getWidgetStats } from '#lib/server/services/widgetService.ts';
import { advancedSearch } from '#lib/server/services/searchService.ts';
import { previewFilter } from '#lib/server/services/magicShelfService.ts';
import { currentYearInAppTz } from '#lib/server/utils/appTime.ts';
import { addBook, createUser, seedDefaults, statusIdByKey } from '../helpers/fixtures.ts';

// A book finished in a known year but on an unknown day is stored as "2019"
let userId: number;
let thisYearUser: number;
let readId: number;
const thisYear = currentYearInAppTz();

async function finished(owner: number, title: string, completedDate: string): Promise<void> {
	const id = await addBook({ title, ownerId: owner });
	await applyStatusChange([id], readId, { source: 'book_edit', userId: owner, notify: false, dates: { completedDate } });
}

const titles = (items: { title: string }[]) => items.map((b) => b.title).sort();

beforeAll(async () => {
	await seedDefaults();
	readId = await statusIdByKey('READ');
	userId = await createUser('year-reader');
	await finished(userId, 'Year only', '2019');
	await finished(userId, 'March A', '2019-03-10');
	await finished(userId, 'March B', '2019-03-20');
	await finished(userId, 'Year before', '2018-12-31');

	thisYearUser = await createUser('this-year-reader');
	await finished(thisYearUser, 'This year, no day', String(thisYear));
});

describe('a year-only completed date in yearly figures', () => {
	it('counts toward the yearly book goal but in no month', async () => {
		await createGoal({ userId, year: 2019, targetBooks: 10, challengeType: 'books', isActive: true });
		const goal = await getActiveGoal(2019, userId);
		expect(goal?.booksRead).toBe(3);
		const months = goal!.monthlyBreakdown.map((m) => m.count);
		expect(months[0]).toBe(0);
		expect(months[2]).toBe(2);
		expect(months.reduce((a, b) => a + b, 0)).toBe(2);
	});

	it('counts for a pages challenge and in no month of a monthly challenge', async () => {
		await createChallenge({ userId, year: 2019, challengeType: 'monthly', target: 1 });
		const challenges = await getChallengesForYear(2019, userId);
		const monthly = challenges.find((c) => c.challenge.challengeType === 'monthly');
		// Only March has a book; the year-only book must not land in a month
		expect(monthly?.current).toBe(1);
	});

	it('lists the year in the timeline and puts the book under no month', async () => {
		const timeline = await getReadingTimeline(2019, userId);
		expect(timeline.yearsWithBooks).toEqual([2019, 2018]);
		expect(timeline.yearStats.totalBooks).toBe(3);
		expect(timeline.timelineData[0].count).toBe(0);
		expect(timeline.timelineData[2].count).toBe(2);
		expect(titles(timeline.undatedBooks)).toEqual(['Year only']);
		expect(timeline.yearStats.bestMonth).toBe('March');
	});

	it('counts this year on the stats page, with no month and a separate undated count', async () => {
		const stats = await getDashboardStats({ id: thisYearUser, role: 'member' });
		expect(stats.booksReadThisYear).toBe(1);
		expect(stats.monthlyData.reduce((a: number, b: number) => a + b, 0)).toBe(0);
		expect(stats.monthlyUndated).toBe(1);
	});

	it('counts this year in the widget stats', async () => {
		const stats = await getWidgetStats(thisYearUser);
		expect(stats.booksThisYear).toBe(1);
	});
});

describe('a year-only completed date in range filters', () => {
	it('advanced search counts it from the first day of its year', async () => {
		const result = await advancedSearch(
			{ completedFrom: '2019-01-01', completedTo: '2019-12-31' },
			{ id: userId, role: 'member' }
		);
		expect(titles(result.items)).toEqual(['March A', 'March B', 'Year only']);
	});

	it('a magic shelf "on or after" rule keeps it', async () => {
		const result = await previewFilter(
			{ field: 'completedDate', operator: 'greater_or_equal', value: '2019-01-01' },
			{ userId }
		);
		expect(titles(result.books)).toEqual(['March A', 'March B', 'Year only']);
	});
});
