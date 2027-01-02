import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAuthorCountryRow } from '#lib/server/services/libraryOverviewService.ts';

/** The row under the home map: the viewer's first books by an author from the country, and how many there are */
export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');
	return json(await getAuthorCountryRow(locals.user.id, params.code));
};
