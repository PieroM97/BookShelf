import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { getLibraryShares, getSharedLibraries, getShareableUsers } from '#lib/server/services/libraryShareService.ts';
import { areWidgetsEnabled, listWidgets, MAX_WIDGETS_PER_USER } from '#lib/server/services/widgetService.ts';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	const [myShares, sharedWithMe, shareableUsers, widgets, widgetsEnabled] = await Promise.all([
		getLibraryShares(locals.user.id),
		getSharedLibraries(locals.user.id),
		getShareableUsers(locals.user.id),
		listWidgets(locals.user.id),
		areWidgetsEnabled()
	]);

	return {
		librarySharing: { myShares, sharedWithMe, shareableUsers },
		widgets,
		widgetsEnabled,
		canCreate: locals.user.role !== 'guest',
		maxWidgets: MAX_WIDGETS_PER_USER
	};
};
