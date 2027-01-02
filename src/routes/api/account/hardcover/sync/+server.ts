/**
 * "Sync now" and "Preview" for the signed-in user's Hardcover connection
 *
 * POST { preview?: boolean } -> 202 { started: true, preview } and the run goes on in the background
 *                              (the account card follows it through GET /api/account/hardcover)
 *   409 already_running: one run per user at a time
 *   400 not_connected
 *
 * Every role but guest. A Preview reads and decides everything and writes nothing.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requestHardcoverSync } from '#lib/server/services/hardcoverSyncService.ts';
import { hardcoverGate, readJsonObject } from '#lib/server/utils/hardcoverRoute.ts';

export const POST: RequestHandler = async ({ locals, request }) => {
	const user = hardcoverGate(locals.user);
	if (user instanceof Response) return user;

	const body = await readJsonObject(request, { allowEmpty: true });
	if (!body || Object.keys(body).some((k) => k !== 'preview') || (body.preview !== undefined && typeof body.preview !== 'boolean')) {
		return json({ message: 'Expected { preview?: boolean }' }, { status: 400 });
	}
	const preview = body.preview === true;

	const result = requestHardcoverSync(user.id, preview);
	if (result === 'not_connected') return json({ message: 'Hardcover is not connected', code: 'not_connected' }, { status: 400 });
	if (result === 'already_running') return json({ message: 'A Hardcover sync is running. Try again when it ends.', code: 'already_running' }, { status: 409 });
	return json({ started: true, preview }, { status: 202 });
};
