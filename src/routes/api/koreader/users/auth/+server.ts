/**
 * KOReader User Authentication
 *
 * GET /api/koreader/users/auth - Authenticate KOReader user
 *
 * Headers:
 *   x-auth-user: KOReader username
 *   x-auth-key: MD5 hash of KOReader password
 *
 * Returns:
 *   200 OK with username if authenticated
 *   401 Unauthorized if authentication fails
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { authenticateKoreader, koreaderAuthFailure } from '#lib/server/services/koreaderService.ts';

export const GET: RequestHandler = async ({ request }) => {
	const auth = await authenticateKoreader(request);
	if (!auth.ok) return koreaderAuthFailure(auth);

	return json({ username: request.headers.get('x-auth-user') });
};
