import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db, bookAuthors } from '#lib/server/db/index.ts';
import { eq, and, inArray } from 'drizzle-orm';
import { canEditBookCatalog, partitionBooks } from '#lib/server/services/libraryShareService.ts';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}

	const body = await request.json();
	const { bookIds, authorId, action, role } = body;

	if (!Array.isArray(bookIds) || bookIds.length === 0) {
		throw error(400, 'bookIds must be a non-empty array');
	}

	if (action !== 'add' && action !== 'remove' && action !== 'clear') {
		throw error(400, 'action must be "add", "remove", or "clear"');
	}

	if (action === 'add' || action === 'remove') {
		if (typeof authorId !== 'number') {
			throw error(400, 'authorId must be a number for add/remove actions');
		}
	}

	// A catalog field: each book needs the caller's catalog authority; the rest are skipped
	const user = locals.user;
	const { allowed, skipped } = await partitionBooks(bookIds, (book) => canEditBookCatalog(user, book));
	const note = skipped.length > 0 ? `; ${skipped.length} skipped (no permission or not found)` : '';

	const now = new Date().toISOString();
	let updated = 0;

	if (action === 'add') {
		// Add author to books, all in one transaction; the first author of a book is its primary
		updated = db.transaction((tx) => {
			const current = allowed.length > 0
				? tx.select({ bookId: bookAuthors.bookId, authorId: bookAuthors.authorId }).from(bookAuthors).where(inArray(bookAuthors.bookId, allowed)).all()
				: [];
			const hasAuthors = new Set(current.map((r) => r.bookId));
			const hasThis = new Set(current.filter((r) => r.authorId === authorId).map((r) => r.bookId));
			const rows = allowed.filter((bookId) => !hasThis.has(bookId)).map((bookId) => ({
				bookId,
				authorId,
				role: role || 'Author',
				isPrimary: !hasAuthors.has(bookId), // First author is primary
				displayOrder: hasAuthors.has(bookId) ? 1 : 0,
				createdAt: now,
				updatedAt: now
			}));
			if (rows.length > 0) tx.insert(bookAuthors).values(rows).run();
			return rows.length;
		});

		return json({
			success: true,
			updated,
			skipped,
			message: `Added author to ${updated} book(s)${note}`
		});
	} else if (action === 'remove') {
		// Remove author from books, in one statement; updated counts the books that had it
		if (allowed.length > 0) {
			const match = and(inArray(bookAuthors.bookId, allowed), eq(bookAuthors.authorId, authorId));
			updated = db.transaction((tx) => {
				const had = tx.select({ bookId: bookAuthors.bookId }).from(bookAuthors).where(match).all();
				tx.delete(bookAuthors).where(match).run();
				return new Set(had.map((r) => r.bookId)).size;
			});
		}

		return json({
			success: true,
			updated,
			skipped,
			message: `Removed author from ${updated} book(s)${note}`
		});
	} else {
		// Clear all authors from books, in one statement; updated counts the books that had any
		if (allowed.length > 0) {
			updated = db.transaction((tx) => {
				const had = tx.select({ bookId: bookAuthors.bookId }).from(bookAuthors).where(inArray(bookAuthors.bookId, allowed)).all();
				tx.delete(bookAuthors).where(inArray(bookAuthors.bookId, allowed)).run();
				return new Set(had.map((r) => r.bookId)).size;
			});
		}

		return json({
			success: true,
			updated,
			skipped,
			message: `Cleared authors from ${updated} book(s)${note}`
		});
	}
};
