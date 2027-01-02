import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';

/** The Kobo and KOReader cards load their own state from the API */
export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	return {};
};
