import { describe, it, expect, beforeAll, vi } from 'vitest';

// Only the goal check is replaced: the test looks at whether finishing books asks for it
const goalCheck = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('#lib/server/services/notificationService.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/services/notificationService.ts')>()),
	checkAndNotifyGoalsReached: goalCheck
}));

const { applyStatusChange } = await import('#lib/server/services/statusService.ts');
const { addBook, createUser, seedDefaults, statusIdByKey } = await import('../helpers/fixtures.ts');

describe('finishing books checks reading goals', () => {
	let user: number;
	let readId: number;

	beforeAll(async () => {
		await seedDefaults();
		user = await createUser('goal-trigger');
		readId = await statusIdByKey('READ');
	});

	it('checks once per user with the books just finished', async () => {
		goalCheck.mockClear();
		const ids = [await addBook({ title: 'Trigger 1', ownerId: user }), await addBook({ title: 'Trigger 2', ownerId: user })];
		await applyStatusChange(ids, readId, { source: 'book_edit', userId: user });
		expect(goalCheck).toHaveBeenCalledTimes(1);
		expect(goalCheck).toHaveBeenCalledWith(user, ids);
	});

	it('does not check when notifications are off for the change', async () => {
		goalCheck.mockClear();
		const id = await addBook({ title: 'Trigger 3', ownerId: user });
		await applyStatusChange([id], readId, { source: 'book_edit', userId: user, notify: false });
		expect(goalCheck).not.toHaveBeenCalled();
	});
});
