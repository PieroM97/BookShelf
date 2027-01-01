import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getRuleBasedRecommendations } from '#lib/server/services/recommendationService.ts';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) {
		throw redirect(303, '/login');
	}

	const ruleBasedRecommendations = await getRuleBasedRecommendations(locals.user.id);

	return {
		ruleBasedRecommendations
	};
};
