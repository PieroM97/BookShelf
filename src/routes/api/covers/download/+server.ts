import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { fetchAndSaveCover, CoverImageError } from '#lib/server/services/coverService.ts';

// POST /api/covers/download - Save a cover from a URL (local-network addresses are refused)
export const POST: RequestHandler = async ({ request }) => {
	const body = await request.json();
	const { url, bookId } = body as { url: string; bookId?: number };

	if (!url) {
		throw error(400, 'URL is required');
	}

	try {
		const coverPath = await fetchAndSaveCover(url, bookId);
		return json({ success: true, coverPath });
	} catch (err) {
		if (err instanceof CoverImageError) {
			throw error(400, err.message);
		}
		console.error('Cover download error:', err);
		throw error(500, 'Failed to download cover image');
	}
};
