/**
 * API v1 Single Series Endpoint
 * GET, PUT, DELETE operations for a single series
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { validateWidgetToken, isApiEnabled } from '#lib/server/services/widgetService.ts';
import { updateSeries, deleteSeries } from '#lib/server/services/seriesService.ts';
import { db, series, books, bookSeries, authors, bookAuthors, statuses } from '#lib/server/db/index.ts';
import { eq, asc, inArray } from 'drizzle-orm';
import { overlayPersonal } from '#lib/server/services/personalState.ts';
import { getDefaultOwnerId } from '#lib/server/services/statusService.ts';
import { distinctIds, groupByBook, byId } from '#lib/server/utils/batch.ts';

// Helper to validate token and check API enabled
async function validateRequest(token: string | null): Promise<{ valid: boolean; error?: string; status?: number }> {
	if (!(await isApiEnabled())) {
		return { valid: false, error: 'API is disabled', status: 403 };
	}
	if (!token || !(await validateWidgetToken(token))) {
		return { valid: false, error: 'Invalid or missing API token', status: 401 };
	}
	return { valid: true };
}

export const GET: RequestHandler = async ({ params, url }) => {
	const token = url.searchParams.get('token');
	const seriesId = parseInt(params.id, 10);

	const validation = await validateRequest(token);
	if (!validation.valid) {
		return json({ error: validation.error }, { status: validation.status });
	}

	if (isNaN(seriesId)) {
		return json({ error: 'Invalid series ID' }, { status: 400 });
	}

	try {
		const [seriesData] = await db.select().from(series).where(eq(series.id, seriesId)).limit(1);

		if (!seriesData) {
			return json({ error: 'Series not found' }, { status: 404 });
		}

		// Get all books in this series
		const seriesBooks = await db.select({
			bookId: bookSeries.bookId,
			bookNum: bookSeries.bookNum,
			bookNumEnd: bookSeries.bookNumEnd
		})
			.from(bookSeries)
			.where(eq(bookSeries.seriesId, seriesId))
			.orderBy(asc(bookSeries.bookNum));

		// Get book details
		const apiUserId = await getDefaultOwnerId();
		// The books, their authors and statuses in one query each (not per book)
		const bookIds = [...new Set(seriesBooks.map((sb) => sb.bookId))];
		// Status, rating and completed date are the API user's own (the first admin)
		const bookRows = bookIds.length === 0 ? [] : await overlayPersonal(await db.select().from(books).where(inArray(books.id, bookIds)), apiUserId);
		const statusIds = distinctIds(bookRows, (b) => b.statusId);
		const [authorRows, statusRows] = bookIds.length === 0 ? [[], []] : await Promise.all([
			db.select({
				bookId: bookAuthors.bookId,
				id: authors.id,
				name: authors.name
			}).from(bookAuthors)
				.innerJoin(authors, eq(bookAuthors.authorId, authors.id))
				.where(inArray(bookAuthors.bookId, bookIds))
				.orderBy(asc(bookAuthors.id)),
			statusIds.length ? db.select().from(statuses).where(inArray(statuses.id, statusIds)) : []
		]);
		const bookById = byId(bookRows);
		const authorsBy = groupByBook(authorRows);
		const statusById = byId(statusRows);

		const bookDetails = seriesBooks.map((sb) => {
			const book = bookById.get(sb.bookId);
			if (!book) return null;
			const status = book.statusId ? statusById.get(book.statusId) : undefined;

			return {
				id: book.id,
				title: book.title,
				coverUrl: book.coverImageUrl,
				rating: book.rating,
				releaseDate: book.releaseDate,
				completedDate: book.completedDate,
				bookNum: sb.bookNum,
				bookNumEnd: sb.bookNumEnd,
				authors: authorsBy.get(book.id) ?? [],
				status: status ? {
					id: status.id,
					name: status.name,
					color: status.color
				} : null
			};
		});

		return json({
			series: {
				id: seriesData.id,
				title: seriesData.title,
				description: seriesData.description,
				numBooks: seriesData.numBooks,
				createdAt: seriesData.createdAt,
				updatedAt: seriesData.updatedAt
			},
			books: bookDetails.filter(Boolean)
		});
	} catch (err) {
		console.error('API v1 series error:', err);
		return json({ error: 'Failed to fetch series' }, { status: 500 });
	}
};

/**
 * PUT /api/v1/series/[id] - Update a series
 */
export const PUT: RequestHandler = async ({ params, url, request }) => {
	const token = url.searchParams.get('token');
	const seriesId = parseInt(params.id, 10);

	const validation = await validateRequest(token);
	if (!validation.valid) {
		return json({ error: validation.error }, { status: validation.status });
	}

	if (isNaN(seriesId)) {
		return json({ error: 'Invalid series ID' }, { status: 400 });
	}

	try {
		const body = await request.json();

		// Check series exists
		const [existingSeries] = await db.select({ id: series.id }).from(series).where(eq(series.id, seriesId)).limit(1);
		if (!existingSeries) {
			return json({ error: 'Series not found' }, { status: 404 });
		}

		const updateData: Record<string, unknown> = {};
		if (body.title !== undefined) updateData.title = body.title;
		if (body.description !== undefined) updateData.description = body.description;
		if (body.numBooks !== undefined) updateData.numBooks = body.numBooks;

		const updatedSeries = await updateSeries(seriesId, updateData);

		if (!updatedSeries) {
			return json({ error: 'Failed to update series' }, { status: 500 });
		}

		return json({
			series: { id: updatedSeries.id, title: updatedSeries.title },
			message: 'Series updated successfully'
		});
	} catch (err) {
		console.error('API v1 update series error:', err);
		return json({ error: 'Failed to update series' }, { status: 500 });
	}
};

/**
 * DELETE /api/v1/series/[id] - Delete a series
 */
export const DELETE: RequestHandler = async ({ params, url }) => {
	const token = url.searchParams.get('token');
	const seriesId = parseInt(params.id, 10);

	const validation = await validateRequest(token);
	if (!validation.valid) {
		return json({ error: validation.error }, { status: validation.status });
	}

	if (isNaN(seriesId)) {
		return json({ error: 'Invalid series ID' }, { status: 400 });
	}

	try {
		// Check series exists
		const [existingSeries] = await db.select({ id: series.id, title: series.title }).from(series).where(eq(series.id, seriesId)).limit(1);
		if (!existingSeries) {
			return json({ error: 'Series not found' }, { status: 404 });
		}

		const deleted = await deleteSeries(seriesId);

		if (!deleted) {
			return json({ error: 'Failed to delete series' }, { status: 500 });
		}

		return json({
			message: `Series "${existingSeries.title}" deleted successfully`
		});
	} catch (err) {
		console.error('API v1 delete series error:', err);
		return json({ error: 'Failed to delete series' }, { status: 500 });
	}
};
