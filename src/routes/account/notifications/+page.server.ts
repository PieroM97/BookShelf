import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { getUserPreferences } from '#lib/server/services/userPreferencesService.ts';
import { isNtfyEnabled } from '#lib/server/services/notificationService.ts';
import { getAbsLinkBaseUrl } from '#lib/server/services/absService.ts';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	const [preferences, ntfyEnabled, absBaseUrl] = await Promise.all([
		getUserPreferences(locals.user.id),
		isNtfyEnabled(),
		getAbsLinkBaseUrl()
	]);

	// The connection-problem alerts exist only where the Connected services cards do
	const notGuest = locals.user.role !== 'guest';

	return {
		preferences,
		ntfyEnabled,
		absAvailable: !!absBaseUrl && notGuest,
		hardcoverAvailable: notGuest
	};
};
