import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { eq } from 'drizzle-orm';
import { db, books } from '#lib/server/db/index.ts';
import { canEditBookCatalog } from '#lib/server/services/libraryShareService.ts';
import { firstPublishedForBook } from '#lib/server/services/enrichmentService.ts';

/**
 * GET /api/books/:id/first-published
 * The first publication of the book's work, for the edit form's Released field; saves nothing
 */
export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}

	const id = parseInt(params.id);
	if (isNaN(id)) {
		throw error(400, 'Invalid book ID');
	}

	const [book] = await db.select({ id: books.id, libraryType: books.libraryType }).from(books).where(eq(books.id, id)).limit(1);
	if (!book) {
		throw error(404, 'Book not found');
	}
	if (!(await canEditBookCatalog(locals.user, book))) {
		throw error(403, 'You do not have permission to edit this book');
	}

	const result = await firstPublishedForBook(id);
	switch (result.status) {
		case 'found':
			return json({ releaseDate: result.value });
		case 'not_found':
			throw error(404, 'Book not found');
		case 'no_match':
			throw error(404, 'No first publication found');
		case 'failed':
			throw error(502, 'Wikidata and Open Library could not be reached');
	}
};
