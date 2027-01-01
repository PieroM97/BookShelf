/**
 * POST /api/books/[id]/suggestions/hardcover/add  { hardcoverId }
 *   201 { created: true, book: { id, title } } - added to the viewer's library (Wishlist, else Next)
 *   200 { created: false, book: { id, title } } - the viewer can already reach it
 *   404 - the id isn't in this book's saved Hardcover list, or the viewer can't see the book
 *   400 for a missing or invalid hardcoverId or any other body field: everything else comes from the saved list
 */

import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { addHardcoverSuggestion } from '#lib/server/services/hardcoverSimilarService.ts';
import { hasPermission, Permission } from '#lib/server/services/permissionService.ts';
import { canViewBook } from '#lib/server/services/libraryShareService.ts';

export const POST: RequestHandler = async ({ params, locals, request }) => {
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}
	if (!hasPermission(locals.user, Permission.ADD_BOOKS)) {
		throw error(403, 'You do not have permission to add books');
	}
	if (!/^\d+$/.test(params.id)) {
		throw error(400, 'Invalid book ID');
	}

	let body: unknown;
	try {
		body = JSON.parse(await request.text());
	} catch {
		return json({ message: 'Invalid JSON body' }, { status: 400 });
	}
	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		return json({ message: 'Body must be { "hardcoverId": <number> }' }, { status: 400 });
	}
	const unknown = Object.keys(body).filter((k) => k !== 'hardcoverId');
	if (unknown.length > 0) {
		return json({ message: `Unknown field: ${unknown.join(', ')}. Only "hardcoverId" is accepted.` }, { status: 400 });
	}
	const hardcoverId = (body as { hardcoverId?: unknown }).hardcoverId;
	if (typeof hardcoverId !== 'number' || !Number.isSafeInteger(hardcoverId) || hardcoverId <= 0) {
		return json({ message: 'hardcoverId must be a positive integer' }, { status: 400 });
	}

	const bookId = Number(params.id);
	if (!(await canViewBook(locals.user, bookId))) {
		throw error(404, 'Book not found');
	}

	const result = await addHardcoverSuggestion(locals.user.id, bookId, hardcoverId);
	if (!result.ok) {
		return json({ message: result.message }, { status: result.status });
	}
	return json({ created: result.created, book: result.book }, { status: result.created ? 201 : 200 });
};
