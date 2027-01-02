import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { getUserPreferences } from '#lib/server/services/userPreferencesService.ts';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	return { preferences: await getUserPreferences(locals.user.id) };
};
