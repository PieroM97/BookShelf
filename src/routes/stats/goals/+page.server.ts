import type { PageServerLoad, Actions } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { currentYearInAppTz } from '#lib/server/utils/appTime.ts';
import { hasPermission, Permission } from '#lib/server/services/permissionService.ts';
import {
	getActiveGoal,
	getAllGoals,
	getOrCreateCurrentYearGoal,
	updateGoal,
	createGoal,
	deleteGoal,
	getChallengesForYear,
	createChallenge,
	CHALLENGE_TYPES,
	GOAL_ICONS,
	type ChallengeType
} from '#lib/server/services/goalsService.ts';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) {
		throw redirect(303, '/login');
	}

	const userId = locals.user.id;
	const currentYear = currentYearInAppTz();

	const canEdit = canSetGoals(locals.user);

	// Start people who track their reading with a goal for the current year
	if (canEdit) await getOrCreateCurrentYearGoal(userId);

	const [currentGoal, allGoals, challenges] = await Promise.all([
		getActiveGoal(undefined, userId),
		getAllGoals(userId),
		getChallengesForYear(currentYear, userId)
	]);

	return {
		currentGoal,
		allGoals,
		challenges,
		challengeTypes: CHALLENGE_TYPES,
		goalIcons: GOAL_ICONS,
		currentYear,
		// Each user sets their own goals; viewers and guests, who can't mark books read, only look
		canEdit
	};
};

/** Whoever can track their own books (member and up) sets their own goals */
function canSetGoals(user: App.Locals['user']): boolean {
	return hasPermission(user, Permission.EDIT_OWN_BOOKS);
}

/** Login, then the permission, before the form is read */
function goalWriteDenied(user: App.Locals['user']) {
	if (!user) return fail(401, { error: 'Unauthorized' });
	if (!canSetGoals(user)) return fail(403, { error: 'Your role cannot set reading goals' });
	return null;
}

export const actions: Actions = {
	updateGoal: async ({ request, locals }) => {
		const denied = goalWriteDenied(locals.user);
		if (denied) return denied;

		const formData = await request.formData();
		const id = parseInt(formData.get('id') as string, 10);
		const target = parseInt(formData.get('target') as string, 10);
		const challengeType = (formData.get('challengeType') as ChallengeType) || 'books';
		const name = formData.get('name') as string;
		const icon = formData.get('icon') as string;

		if (isNaN(id) || isNaN(target) || target < 1) {
			return fail(400, { error: 'Invalid input' });
		}

		// Build update data based on challenge type
		const updateData: Record<string, unknown> = {
			name: name || null,
			icon: icon || null
		};
		switch (challengeType) {
			case 'books':
				updateData.targetBooks = target;
				break;
			case 'genres':
				updateData.targetGenres = target;
				break;
			case 'authors':
				updateData.targetAuthors = target;
				break;
			case 'formats':
				updateData.targetFormats = target;
				break;
			case 'pages':
				updateData.targetPages = target;
				break;
			case 'monthly':
				updateData.targetMonthly = target;
				break;
		}

		const updated = await updateGoal(id, locals.user!.id, updateData);
		if (!updated) return fail(404, { error: 'Goal not found' });
		return { success: true };
	},

	createGoal: async ({ request, locals }) => {
		const denied = goalWriteDenied(locals.user);
		if (denied) return denied;

		const formData = await request.formData();
		const year = parseInt(formData.get('year') as string, 10);
		const targetBooks = parseInt(formData.get('targetBooks') as string, 10);
		const name = formData.get('name') as string;

		if (isNaN(year) || isNaN(targetBooks) || targetBooks < 1) {
			return fail(400, { error: 'Invalid input' });
		}

		await createGoal({
			userId: locals.user!.id,
			year,
			targetBooks,
			challengeType: 'books',
			name: name || null,
			isActive: true
		});

		return { success: true };
	},

	createChallenge: async ({ request, locals }) => {
		const denied = goalWriteDenied(locals.user);
		if (denied) return denied;

		const formData = await request.formData();
		const year = parseInt(formData.get('year') as string, 10);
		const challengeType = formData.get('challengeType') as ChallengeType;
		const target = parseInt(formData.get('target') as string, 10);
		const name = formData.get('name') as string;
		const icon = formData.get('icon') as string;

		if (isNaN(year) || !challengeType || isNaN(target) || target < 1) {
			return fail(400, { error: 'Invalid input' });
		}

		if (!CHALLENGE_TYPES[challengeType]) {
			return fail(400, { error: 'Invalid challenge type' });
		}

		try {
			await createChallenge({
				userId: locals.user!.id,
				year,
				challengeType,
				target,
				name: name || undefined,
				icon: icon || undefined
			});
			return { success: true };
		} catch (error) {
			return fail(400, { error: error instanceof Error ? error.message : 'Failed to create challenge' });
		}
	},

	deleteGoal: async ({ request, locals }) => {
		const denied = goalWriteDenied(locals.user);
		if (denied) return denied;

		const formData = await request.formData();
		const id = parseInt(formData.get('id') as string, 10);

		if (isNaN(id)) {
			return fail(400, { error: 'Invalid input' });
		}

		if (!(await deleteGoal(id, locals.user!.id))) return fail(404, { error: 'Goal not found' });
		return { success: true };
	}
};
