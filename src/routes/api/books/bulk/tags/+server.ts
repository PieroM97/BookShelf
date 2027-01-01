import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db, bookTags } from '#lib/server/db/index.ts';
import { and, inArray } from 'drizzle-orm';
import { canEditBookCatalog, partitionBooks } from '#lib/server/services/libraryShareService.ts';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}

	const body = await request.json();
	const { bookIds, tagIds, action } = body;

	if (!Array.isArray(bookIds) || bookIds.length === 0) {
		throw error(400, 'bookIds must be a non-empty array');
	}

	if (!Array.isArray(tagIds) || tagIds.length === 0) {
		throw error(400, 'tagIds must be a non-empty array');
	}

	if (action !== 'add' && action !== 'remove') {
		throw error(400, 'action must be "add" or "remove"');
	}

	// A catalog field: each book needs the caller's catalog authority; the rest are skipped
	const user = locals.user;
	const { allowed, skipped } = await partitionBooks(bookIds, (book) => canEditBookCatalog(user, book));
	const note = skipped.length > 0 ? `; ${skipped.length} skipped (no permission or not found)` : '';

	const now = new Date().toISOString();

	// All books and tags in one transaction: a failure part-way changes nothing
	if (allowed.length > 0) {
		db.transaction((tx) => {
			if (action === 'add') {
				const current = tx.select({ bookId: bookTags.bookId, tagId: bookTags.tagId }).from(bookTags)
					.where(and(inArray(bookTags.bookId, allowed), inArray(bookTags.tagId, tagIds))).all();
				const have = new Set(current.map((r) => `${r.bookId}:${r.tagId}`));
				const rows = [];
				for (const bookId of allowed) {
					for (const tagId of new Set<number>(tagIds)) {
						if (!have.has(`${bookId}:${tagId}`)) rows.push({ bookId, tagId, createdAt: now, updatedAt: now });
					}
				}
				if (rows.length > 0) tx.insert(bookTags).values(rows).run();
			} else {
				tx.delete(bookTags).where(and(inArray(bookTags.bookId, allowed), inArray(bookTags.tagId, tagIds))).run();
			}
		});
	}

	return json({
		success: true,
		updated: allowed.length, // Return number of books affected
		skipped,
		message: `Tags ${action === 'add' ? 'added to' : 'removed from'} ${allowed.length} book(s)${note}`
	});
};
