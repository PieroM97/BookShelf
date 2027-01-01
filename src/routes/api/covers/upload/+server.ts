import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { canEditBookCatalog } from '#lib/server/services/libraryShareService.ts';
import { saveCoverImage, CoverImageError, MAX_COVER_BYTES } from '#lib/server/services/coverService.ts';
import { db, books } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';

/**
 * Store an image the user pasted or picked as a cover for a book they can edit.
 * Only saves the file: the book points at it once its cover fields are updated.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}

	const formData = await request.formData();
	const file = formData.get('cover');
	const bookId = Number(formData.get('bookId'));

	if (!Number.isInteger(bookId) || bookId <= 0) {
		throw error(400, 'A book is required');
	}
	if (!(file instanceof File)) {
		throw error(400, 'No image provided');
	}
	if (file.size > MAX_COVER_BYTES) {
		throw error(400, 'Image file too large (max 10MB)');
	}

	const [book] = await db
		.select({ id: books.id, libraryType: books.libraryType })
		.from(books)
		.where(eq(books.id, bookId))
		.limit(1);
	if (!book) {
		throw error(404, 'Book not found');
	}
	if (!(await canEditBookCatalog(locals.user, book))) {
		throw error(403, 'You do not have permission to change this cover');
	}

	try {
		const coverPath = await saveCoverImage(Buffer.from(await file.arrayBuffer()), bookId);
		return json({ success: true, coverPath });
	} catch (err) {
		if (err instanceof CoverImageError) {
			throw error(400, err.message);
		}
		console.error('Cover upload error:', err);
		throw error(500, 'Failed to save cover image');
	}
};
