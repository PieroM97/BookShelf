import { describe, it, expect, beforeAll } from 'vitest';
import { createChallenge, createGoal, goalsReachedBy } from '#lib/server/services/goalsService.ts';
import { goalReachedPayload } from '#lib/server/services/notificationService.ts';
import { applyStatusChange } from '#lib/server/services/statusService.ts';
import { currentYearInAppTz } from '#lib/server/utils/appTime.ts';
import { addBook, createGenre, createUser, seedDefaults, statusIdByKey } from '../helpers/fixtures.ts';

const year = currentYearInAppTz();
let readId: number;
let unreadId: number;
let n = 0;

async function book(ownerId: number, genreId?: number): Promise<number> {
	return addBook({ title: `Goal book ${++n}`, ownerId, genreId });
}

async function finish(userId: number, bookIds: number[], completedDate?: string): Promise<void> {
	await applyStatusChange(bookIds, readId, { source: 'book_edit', userId, notify: false, ...(completedDate ? { dates: { completedDate } } : {}) });
}

describe('reading goal reached', () => {
	beforeAll(async () => {
		await seedDefaults();
		readId = await statusIdByKey('READ');
		unreadId = await statusIdByKey('UNREAD');
	});

	it('is announced by the book that reaches the target, not before or after', async () => {
		const user = await createUser('reach-books');
		const goal = await createGoal({ userId: user, year, targetBooks: 2, challengeType: 'books', isActive: true });
		const [b1, b2, b3] = [await book(user), await book(user), await book(user)];

		await finish(user, [b1]);
		expect(await goalsReachedBy(user, [b1])).toEqual([]);

		await finish(user, [b2]);
		const reached = await goalsReachedBy(user, [b2]);
		expect(reached.map((r) => r.goal.id)).toEqual([goal.id]);
		expect(reached[0]).toMatchObject({ type: 'books', target: 2, unit: 'books', name: 'Book Count' });

		await finish(user, [b3]);
		expect(await goalsReachedBy(user, [b3])).toEqual([]);
	});

	it('counts a batch once, and again only after dropping below the target', async () => {
		const user = await createUser('reach-batch');
		const goal = await createGoal({ userId: user, year, targetBooks: 2, challengeType: 'books', isActive: true });
		const [b1, b2] = [await book(user), await book(user)];

		await finish(user, [b1, b2]);
		expect((await goalsReachedBy(user, [b1, b2])).map((r) => r.goal.id)).toEqual([goal.id]);

		await applyStatusChange([b2], unreadId, { source: 'book_edit', userId: user, notify: false });
		await finish(user, [b2]);
		expect((await goalsReachedBy(user, [b2])).map((r) => r.goal.id)).toEqual([goal.id]);
	});

	it('reaches a genre challenge only with a new genre', async () => {
		const user = await createUser('reach-genres');
		const challenge = await createChallenge({ userId: user, year, challengeType: 'genres', target: 2 });
		const [g1, g2] = [await createGenre('Reach genre A'), await createGenre('Reach genre B')];
		const [a1, a2, b1] = [await book(user, g1), await book(user, g1), await book(user, g2)];

		await finish(user, [a1, a2]);
		expect(await goalsReachedBy(user, [a1, a2])).toEqual([]);

		await finish(user, [b1]);
		const reached = await goalsReachedBy(user, [b1]);
		expect(reached.map((r) => r.goal.id)).toEqual([challenge.id]);
		expect(reached[0]).toMatchObject({ type: 'genres', unit: 'genres', name: 'Genre Diversity' });
	});

	it("leaves another year's goal and other users' goals alone", async () => {
		const ana = await createUser('reach-ana');
		const bo = await createUser('reach-bo');
		await createGoal({ userId: ana, year, targetBooks: 1, challengeType: 'books', isActive: true });
		await createGoal({ userId: bo, year, targetBooks: 1, challengeType: 'books', isActive: true });

		const old = await book(ana);
		await finish(ana, [old], `${year - 1}-06-15`);
		expect(await goalsReachedBy(ana, [old])).toEqual([]);

		const fresh = await book(ana);
		await finish(ana, [fresh]);
		const reached = await goalsReachedBy(ana, [fresh]);
		expect(reached).toHaveLength(1);
		expect(reached[0].goal.userId).toBe(ana);
	});

	it('words the yearly goal and a challenge differently', () => {
		expect(goalReachedPayload({ type: 'books', target: 12, unit: 'books', name: 'Book Count', year: 2027 }).message)
			.toBe("Amazing! You've reached your 2027 reading goal of 12 books!");
		const challenge = goalReachedPayload({ type: 'genres', target: 6, unit: 'genres', name: 'Genre Diversity', year: 2027 }, 'https://books.example');
		expect(challenge.message).toBe(`Amazing! You've completed your 2027 "Genre Diversity" challenge: 6 genres!`);
		expect(challenge.click).toBe('https://books.example/stats/goals');
	});
});
