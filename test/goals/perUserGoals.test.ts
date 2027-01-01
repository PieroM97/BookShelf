import { describe, it, expect, beforeAll } from 'vitest';
import { eq, isNull } from 'drizzle-orm';
import { db, readingGoals, users, giveEveryUserTheSharedGoals } from '#lib/server/db/index.ts';
import {
	createChallenge,
	createGoal,
	deleteGoal,
	getActiveGoal,
	getAllGoals,
	getGoalById,
	getOrCreateCurrentYearGoal,
	updateGoal
} from '#lib/server/services/goalsService.ts';
import { getWidgetGoal } from '#lib/server/services/widgetService.ts';
import { deleteUser } from '#lib/server/services/userService.ts';
import { currentYearInAppTz } from '#lib/server/utils/appTime.ts';
import { actions } from '../../src/routes/stats/goals/+page.server';
import { createUser, seedDefaults } from '../helpers/fixtures';

const year = currentYearInAppTz();

type Action = (event: unknown) => Promise<unknown>;
async function runAction(name: keyof typeof actions, user: { id: number; role: string }, fields: Record<string, string>) {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	const request = new Request('http://localhost/stats/goals', { method: 'POST', body });
	return (actions[name] as Action)({ request, locals: { user } });
}

describe('per-user reading goals', () => {
	let ana: number;
	let bo: number;

	beforeAll(async () => {
		await seedDefaults();
		ana = await createUser('goals-ana');
		bo = await createUser('goals-bo');
	});

	it('keeps each user to their own goals', async () => {
		const mine = await createGoal({ userId: ana, year, targetBooks: 30, challengeType: 'books', isActive: true });

		expect((await getAllGoals(ana)).map((g) => g.id)).toContain(mine.id);
		expect(await getAllGoals(bo)).toEqual([]);
		expect(await getGoalById(mine.id, bo)).toBeNull();
		expect((await getActiveGoal(year, ana))?.goal.id).toBe(mine.id);
		expect(await getActiveGoal(year, bo)).toBeNull();
	});

	it("refuses to change or delete someone else's goal", async () => {
		const [mine] = await getAllGoals(ana);

		expect(await updateGoal(mine.id, bo, { targetBooks: 1 })).toBeNull();
		expect(await deleteGoal(mine.id, bo)).toBe(false);
		expect((await getGoalById(mine.id, ana))?.targetBooks).toBe(30);

		// An update can't hand the goal to another user either
		const updated = await updateGoal(mine.id, ana, { targetBooks: 40, userId: bo });
		expect(updated?.targetBooks).toBe(40);
		expect(updated?.userId).toBe(ana);
	});

	it('lets two users each have the same challenge type, but not one user twice', async () => {
		await createChallenge({ userId: ana, year, challengeType: 'pages', target: 5000 });
		await createChallenge({ userId: bo, year, challengeType: 'pages', target: 100 });
		await expect(createChallenge({ userId: ana, year, challengeType: 'pages', target: 1 })).rejects.toThrow(/already exists/);
	});

	it('lists only yearly book goals, not challenges', async () => {
		const listed = await getAllGoals(ana);
		expect(listed.length).toBeGreaterThan(0);
		expect(listed.every((g) => !g.challengeType || g.challengeType === 'books')).toBe(true);
	});

	it('starts a user with their own 12-book goal for the year', async () => {
		const goal = await getOrCreateCurrentYearGoal(bo);
		expect(goal.userId).toBe(bo);
		expect(goal.targetBooks).toBe(12);
		expect((await getOrCreateCurrentYearGoal(bo)).id).toBe(goal.id);
		// Ana's goal is untouched
		expect((await getActiveGoal(year, ana))?.goal.targetBooks).toBe(40);
	});

	it("shows the widget owner's own goal", async () => {
		expect((await getWidgetGoal(ana))?.target).toBe(40);
		expect((await getWidgetGoal(bo))?.target).toBe(12);
	});

	it('removes their goals when a user is deleted', async () => {
		const gone = await createUser('goals-gone');
		await createGoal({ userId: gone, year, targetBooks: 5, challengeType: 'books', isActive: true });
		expect((await deleteUser(gone)).success).toBe(true);
		expect(await db.select().from(readingGoals).where(eq(readingGoals.userId, gone))).toEqual([]);
	});
});

describe('goals page actions', () => {
	let member: number;
	let viewer: number;

	beforeAll(async () => {
		member = await createUser('goals-member');
		viewer = await createUser('goals-viewer');
		await db.update(users).set({ role: 'viewer' }).where(eq(users.id, viewer));
	});

	it('lets a member set their own goal', async () => {
		const result = await runAction('createGoal', { id: member, role: 'member' }, { year: String(year + 1), targetBooks: '20' });
		expect(result).toEqual({ success: true });
		const goals = await getAllGoals(member);
		expect(goals.find((g) => g.year === year + 1)?.targetBooks).toBe(20);
	});

	it('refuses goal changes from a viewer', async () => {
		const result = (await runAction('createGoal', { id: viewer, role: 'viewer' }, { year: String(year), targetBooks: '5' })) as { status: number };
		expect(result.status).toBe(403);
		expect(await getAllGoals(viewer)).toEqual([]);
	});

	it("answers 404 for another user's goal", async () => {
		const [goal] = await getAllGoals(member);
		const other = await createUser('goals-other');
		const del = (await runAction('deleteGoal', { id: other, role: 'member' }, { id: String(goal.id) })) as { status: number };
		expect(del.status).toBe(404);
		const upd = (await runAction('updateGoal', { id: other, role: 'member' }, { id: String(goal.id), target: '1', challengeType: 'books' })) as { status: number };
		expect(upd.status).toBe(404);
		expect((await getGoalById(goal.id, member))?.targetBooks).toBe(20);
	});
});

describe('moving shared goals to every user', () => {
	it('copies each shared goal to every user and drops the shared row', async () => {
		const everyone = await db.select({ id: users.id }).from(users);
		await db.insert(readingGoals).values({ year: 2020, targetBooks: 7, challengeType: 'books', isActive: true, name: 'Shared' });

		giveEveryUserTheSharedGoals();

		expect(await db.select().from(readingGoals).where(isNull(readingGoals.userId))).toEqual([]);
		const copies = await db.select().from(readingGoals).where(eq(readingGoals.year, 2020));
		expect(copies).toHaveLength(everyone.length);
		expect(new Set(copies.map((g) => g.userId))).toEqual(new Set(everyone.map((u) => u.id)));
		expect(copies.every((g) => g.targetBooks === 7 && g.name === 'Shared')).toBe(true);

		// Running again changes nothing
		giveEveryUserTheSharedGoals();
		expect(await db.select().from(readingGoals).where(eq(readingGoals.year, 2020))).toHaveLength(everyone.length);
	});
});
