import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { downloadPhoto, PhotoDownloadError } from '#lib/server/services/photoStore.ts';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}

	const body = await request.json();
	const { url, type, id } = body as { url: string; type: 'author' | 'narrator'; id?: number };

	if (!url) {
		throw error(400, 'URL is required');
	}

	if (!type || !['author', 'narrator'].includes(type)) {
		throw error(400, 'Type must be "author" or "narrator"');
	}

	try {
		const photoPath = await downloadPhoto(url, type, id);
		return json({ success: true, photoPath });
	} catch (err) {
		if (err instanceof PhotoDownloadError) {
			throw error(400, err.message);
		}
		console.error('Photo download error:', err);
		throw error(500, 'Failed to download photo');
	}
};
