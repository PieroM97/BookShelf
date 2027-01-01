import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { canManageEntities } from '#lib/server/services/permissionService.ts';
import { fetchAuthorPhotoNow } from '#lib/server/services/enrichmentService.ts';

/**
 * POST /api/authors/:id/wikipedia-photo
 * Look up the author's photo on Wikipedia now and save it (author page button)
 */
export const POST: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}
	if (!canManageEntities(locals.user)) {
		throw error(403, 'You do not have permission to edit authors');
	}

	const id = parseInt(params.id);
	if (isNaN(id)) {
		throw error(400, 'Invalid author ID');
	}

	const result = await fetchAuthorPhotoNow(id);
	switch (result.status) {
		case 'found':
			return json({ photoUrl: result.photoUrl, wikipediaUrl: result.wikipediaUrl });
		case 'not_found':
			throw error(404, 'Author not found');
		case 'has_photo':
			throw error(409, 'Author already has a photo');
		case 'no_match':
			throw error(404, 'No matching Wikipedia photo');
		case 'failed':
			throw error(502, 'Wikipedia could not be reached');
	}
};
