/**
 * Reading Session API - Individual Session
 *
 * PATCH - End a reading session
 * DELETE - Delete a session
 *
 * Only the reader who started a session can end or delete it; anyone else gets a 404.
 */

import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { endSession, getOwnSession, deleteSession } from '#lib/server/services/readingSessionService.ts';

async function ownSessionId(params: { id: string }, userId: number | undefined): Promise<number> {
	if (!userId) {
		throw error(401, 'Unauthorized');
	}
	const sessionId = parseInt(params.id);
	if (isNaN(sessionId)) {
		throw error(400, 'Invalid session ID');
	}
	if (!(await getOwnSession(sessionId, userId))) {
		throw error(404, 'Session not found');
	}
	return sessionId;
}

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	const sessionId = await ownSessionId(params, locals.user?.id);

	const body = await request.json();
	const { endProgress, pagesRead } = body;

	await endSession(sessionId, endProgress, pagesRead);

	return json({ success: true });
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	const sessionId = await ownSessionId(params, locals.user?.id);

	await deleteSession(sessionId);

	return json({ success: true });
};
