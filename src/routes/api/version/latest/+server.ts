import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getLatestRelease } from '#lib/server/services/updateCheckService.ts';

/** The newest release for the update banner: { version, url }, or nulls when GitHub can't be reached */
export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) throw error(401, 'Not authenticated');
	return json((await getLatestRelease()) ?? { version: null, url: null });
};
