/**
 * Reading Sessions API
 *
 * GET - Get heatmap data for a year
 * POST - Start a new reading session
 */

import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import type { HeatmapSource } from '#lib/server/services/readingSessionService.ts';
import { currentYearInAppTz } from '#lib/server/utils/appTime.ts';
import { canReachBook } from '#lib/server/services/libraryShareService.ts';
import {
	startSession,
	getHeatmapDataForSource,
	getRecentSessions,
	getReadingStats
} from '#lib/server/services/readingSessionService.ts';

const HEATMAP_SOURCES: Array<HeatmapSource | 'auto'> = ['all', 'books', 'listening', 'auto'];

// Every answer is about the signed-in reader's own sessions only
export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');
	const year = parseInt(url.searchParams.get('year') || currentYearInAppTz().toString());
	const type = url.searchParams.get('type') || 'heatmap';

	if (type === 'heatmap') {
		// The viewer's own reading and listening only (2.36.0)
		const source = url.searchParams.get('source') || 'auto';
		if (!HEATMAP_SOURCES.includes(source as HeatmapSource | 'auto')) {
			throw error(400, 'Invalid source parameter');
		}
		const data = await getHeatmapDataForSource(year, source as HeatmapSource | 'auto', locals.user.id);
		return json(data);
	}

	if (type === 'recent') {
		const requested = parseInt(url.searchParams.get('limit') || '10');
		const limit = Number.isNaN(requested) ? 10 : Math.min(Math.max(requested, 1), 100);
		const sessions = await getRecentSessions(limit, locals.user.id);
		return json(sessions);
	}

	if (type === 'stats') {
		const startDate = url.searchParams.get('startDate') || `${year}-01-01`;
		const endDate = url.searchParams.get('endDate') || `${year}-12-31`;
		const stats = await getReadingStats(startDate, endDate, locals.user.id);
		return json(stats);
	}

	throw error(400, 'Invalid type parameter');
};

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = await request.json();
	const { bookId, startProgress } = body;

	if (!Number.isInteger(bookId) || bookId <= 0) {
		throw error(400, 'bookId is required');
	}
	if (!(await canReachBook(locals.user.id, bookId))) {
		throw error(404, 'Book not found');
	}

	const sessionId = await startSession(bookId, locals.user.id, startProgress);

	return json({ sessionId });
};
