import type { PageServerLoad } from './$types';
import { error, redirect } from '@sveltejs/kit';
import { getUsers, getUserCountsByRole, VALID_ROLES } from '#lib/server/services/userService.ts';
import { getSetting } from '#lib/server/services/settingsService.ts';
import { pageParam } from '#lib/server/utils/queryParams.ts';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user || locals.user.role !== 'admin') {
		throw redirect(302, '/');
	}

	const page = pageParam(url);
	const search = url.searchParams.get('search') || undefined;
	const sortBy = url.searchParams.get('sortBy') as 'username' | 'email' | 'role' | 'createdAt' | undefined;
	const sortOrder = url.searchParams.get('sortOrder') as 'asc' | 'desc' | undefined;

	const [usersData, roleCounts, requireVerification] = await Promise.all([
		getUsers({ page, limit: 20, search, sortBy, sortOrder }),
		getUserCountsByRole(),
		getSetting('registration.require_email_verification')
	]);

	return {
		...usersData,
		roleCounts,
		roles: VALID_ROLES,
		currentUserId: locals.user.id,
		// Sign-in only checks verification while this is on, so the page only flags it then
		requireEmailVerification: requireVerification === 'true'
	};
};
