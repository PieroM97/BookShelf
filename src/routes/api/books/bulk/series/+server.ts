import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db, bookSeries } from '#lib/server/db/index.ts';
import { eq, and, inArray } from 'drizzle-orm';
import { canEditBookCatalog, partitionBooks } from '#lib/server/services/libraryShareService.ts';
import { recomputeSeriesStatuses } from '#lib/server/services/statusService.ts';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}

	const body = await request.json();
	const { bookIds, seriesId, action, bookNum } = body;

	if (!Array.isArray(bookIds) || bookIds.length === 0) {
		throw error(400, 'bookIds must be a non-empty array');
	}

	if (action !== 'add' && action !== 'remove' && action !== 'clear') {
		throw error(400, 'action must be "add", "remove", or "clear"');
	}

	if (action === 'add' || action === 'remove') {
		if (typeof seriesId !== 'number') {
			throw error(400, 'seriesId must be a number for add/remove actions');
		}
	}

	// A catalog field: each book needs the caller's catalog authority; the rest are skipped
	const user = locals.user;
	const { allowed, skipped } = await partitionBooks(bookIds, (book) => canEditBookCatalog(user, book));
	const note = skipped.length > 0 ? `; ${skipped.length} skipped (no permission or not found)` : '';

	const now = new Date().toISOString();
	let updated = 0;

	if (action === 'add') {
		// Add books to series, all in one transaction; the first series of a book is its primary
		updated = db.transaction((tx) => {
			const current = allowed.length > 0
				? tx.select({ bookId: bookSeries.bookId, seriesId: bookSeries.seriesId }).from(bookSeries).where(inArray(bookSeries.bookId, allowed)).all()
				: [];
			const inAny = new Set(current.map((r) => r.bookId));
			const inThis = new Set(current.filter((r) => r.seriesId === seriesId).map((r) => r.bookId));
			const rows = allowed.filter((bookId) => !inThis.has(bookId)).map((bookId) => ({
				bookId,
				seriesId,
				bookNum: bookNum || null,
				isPrimary: !inAny.has(bookId), // First series is primary
				displayOrder: inAny.has(bookId) ? 1 : 0,
				createdAt: now,
				updatedAt: now
			}));
			if (rows.length > 0) tx.insert(bookSeries).values(rows).run();
			return rows.length;
		});
		await recomputeSeriesStatuses([seriesId]);

		return json({
			success: true,
			updated,
			skipped,
			message: `Added ${updated} book(s) to series${note}`
		});
	} else if (action === 'remove') {
		// Remove books from this series, in one statement; updated counts the books that were in it
		if (allowed.length > 0) {
			const match = and(inArray(bookSeries.bookId, allowed), eq(bookSeries.seriesId, seriesId));
			updated = db.transaction((tx) => {
				const had = tx.select({ bookId: bookSeries.bookId }).from(bookSeries).where(match).all();
				tx.delete(bookSeries).where(match).run();
				return new Set(had.map((r) => r.bookId)).size;
			});
		}

		await recomputeSeriesStatuses([seriesId]);

		return json({
			success: true,
			updated,
			skipped,
			message: `Removed ${updated} book(s) from series${note}`
		});
	} else {
		// Clear all series from books, in one statement; updated counts the books that were in any
		const cleared = allowed.length > 0
			? db.transaction((tx) => {
				const had = tx.select({ bookId: bookSeries.bookId, seriesId: bookSeries.seriesId }).from(bookSeries).where(inArray(bookSeries.bookId, allowed)).all();
				tx.delete(bookSeries).where(inArray(bookSeries.bookId, allowed)).run();
				return had;
			})
			: [];
		updated = new Set(cleared.map((r) => r.bookId)).size;
		await recomputeSeriesStatuses(cleared.map((r) => r.seriesId));

		return json({
			success: true,
			updated,
			skipped,
			message: `Cleared series from ${updated} book(s)${note}`
		});
	}
};
