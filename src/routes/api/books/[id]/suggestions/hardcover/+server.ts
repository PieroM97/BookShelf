/**
 * GET /api/books/[id]/suggestions/hardcover
 *   200 HardcoverSuggestion[] - up to 8 Hardcover books like this one that the viewer cannot reach;
 *       [] when the Hardcover provider is off, has no token, does not know the book or fails
 *   400 non-numeric id, 401 signed out, 404 a book the viewer cannot see
 * The book page loads it after rendering ("Not in your library yet"); a missing or stale saved list
 * is fetched from Hardcover here, so the answer can take a few seconds.
 */

import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { canViewBook } from '#lib/server/services/libraryShareService.ts';
import { getHardcoverSuggestions } from '#lib/server/services/hardcoverSimilarService.ts';

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}
	if (!/^\d+$/.test(params.id)) {
		throw error(400, 'Invalid book ID');
	}
	const bookId = Number(params.id);
	if (!(await canViewBook(locals.user, bookId))) {
		throw error(404, 'Book not found');
	}
	return json(await getHardcoverSuggestions(bookId, locals.user.id));
};
