/**
 * API v1 Books Endpoint
 * CRUD operations for books
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { validateWidgetToken, isApiEnabled } from '#lib/server/services/widgetService.ts';
import { createBook, AbsItemAlreadyLinkedError, type CreateBookData } from '#lib/server/services/bookService.ts';
import { findOrCreateNarratorByName } from '#lib/server/services/narratorService.ts';
import { db, books, authors, series, bookAuthors, bookSeries, bookTags, tags, statuses, genres, formats, narrators, users } from '#lib/server/db/index.ts';
import { eq, sql, desc, asc, and, inArray, isNull } from 'drizzle-orm';
import { containsText } from '#lib/server/db/textFold.ts';
import { personalCols, overlayPersonal } from '#lib/server/services/personalState.ts';
import { isSafeCoverUrl } from '#lib/server/utils/safePath.ts';
import { limitParam } from '#lib/server/utils/queryParams.ts';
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

/**
 * The API's fixed identity: the first admin (lowest id, as statusService's getDefaultOwnerId).
 * Every v1 personal-field read and write (status, rating, notes, dates) is this user's own.
 */
async function getDefaultUserId(): Promise<number | null> {
	const [user] = await db.select({ id: users.id })
		.from(users)
		.where(eq(users.role, 'admin'))
		.orderBy(asc(users.id))
		.limit(1);
	return user?.id ?? null;
}

export const GET: RequestHandler = async ({ url }) => {
	const token = url.searchParams.get('token');
	const validation = await validateRequest(token);
	if (!validation.valid) {
		return json({ error: validation.error }, { status: validation.status });
	}

	const limit = limitParam(url, 50);
	const offset = parseInt(url.searchParams.get('offset') || '0', 10);
	const search = url.searchParams.get('search')?.trim();
	const statusFilter = url.searchParams.get('status');
	const genreFilter = url.searchParams.get('genre');
	const authorFilter = url.searchParams.get('author');
	const seriesFilter = url.searchParams.get('series');
	// absLinked=false returns only books not yet linked to an Audiobookshelf item
	const absLinked = url.searchParams.get('absLinked') === 'false' ? false : undefined;

	try {
		// Personal fields and the status filter are the API user's own
		const apiUserId = await getDefaultUserId();
		const personal = personalCols(apiUserId);

		// Build conditions
		const conditions = [];

		// Search by title
		if (search) {
			conditions.push(containsText(books.title, search));
		}

		if (absLinked === false) {
			conditions.push(isNull(books.absItemId));
		}

		if (statusFilter) {
			const status = await db.select({ id: statuses.id })
				.from(statuses)
				.where(sql`LOWER(${statuses.name}) = LOWER(${statusFilter})`)
				.limit(1);
			if (status[0]) {
				conditions.push(eq(personal.cols.statusId, status[0].id));
			}
		}

		if (genreFilter) {
			const genre = await db.select({ id: genres.id })
				.from(genres)
				.where(sql`LOWER(${genres.name}) = LOWER(${genreFilter})`)
				.limit(1);
			if (genre[0]) {
				conditions.push(eq(books.genreId, genre[0].id));
			}
		}

		if (authorFilter) {
			const authorId = parseInt(authorFilter, 10);
			const bookIdsWithAuthor = await db.select({ bookId: bookAuthors.bookId })
				.from(bookAuthors)
				.where(eq(bookAuthors.authorId, authorId));
			if (bookIdsWithAuthor.length > 0) {
				conditions.push(inArray(books.id, bookIdsWithAuthor.map(b => b.bookId)));
			}
		}

		if (seriesFilter) {
			const seriesId = parseInt(seriesFilter, 10);
			const bookIdsInSeries = await db.select({ bookId: bookSeries.bookId })
				.from(bookSeries)
				.where(eq(bookSeries.seriesId, seriesId));
			if (bookIdsInSeries.length > 0) {
				conditions.push(inArray(books.id, bookIdsInSeries.map(b => b.bookId)));
			}
		}

		// Get total count
		const where = conditions.length > 0 ? and(...conditions) : undefined;
		const [countResult] = await db.select({ count: sql<number>`count(*)` }).from(books)
			.leftJoin(personal.table, personal.on).where(where);

		// Get books
		const pageRows = await db.select({ book: books }).from(books)
			.leftJoin(personal.table, personal.on).where(where)
			.orderBy(desc(books.updatedAt)).limit(limit).offset(offset);
		const booksList = await overlayPersonal(pageRows.map((r) => r.book), apiUserId);

		// Relations for the whole page: one query per relation with inArray, grouped in JS
		const ids = booksList.map((b) => b.id);
		const statusIds = distinctIds(booksList, (b) => b.statusId);
		const genreIds = distinctIds(booksList, (b) => b.genreId);
		const formatIds = distinctIds(booksList, (b) => b.formatId);
		const narratorIds = distinctIds(booksList, (b) => b.narratorId);
		const [authorRows, seriesRows, tagRows, statusRows, genreRows, formatRows, narratorRows] = ids.length === 0
			? [[], [], [], [], [], [], []]
			: await Promise.all([
				db.select({
					bookId: bookAuthors.bookId,
					id: authors.id,
					name: authors.name,
					photoUrl: authors.photoUrl,
					role: bookAuthors.role,
					isPrimary: bookAuthors.isPrimary
				}).from(bookAuthors)
					.innerJoin(authors, eq(bookAuthors.authorId, authors.id))
					.where(inArray(bookAuthors.bookId, ids))
					.orderBy(asc(bookAuthors.id)),
				db.select({
					bookId: bookSeries.bookId,
					id: series.id,
					title: series.title,
					bookNum: bookSeries.bookNum,
					bookNumEnd: bookSeries.bookNumEnd
				}).from(bookSeries)
					.innerJoin(series, eq(bookSeries.seriesId, series.id))
					.where(inArray(bookSeries.bookId, ids))
					.orderBy(asc(bookSeries.id)),
				db.select({
					bookId: bookTags.bookId,
					id: tags.id,
					name: tags.name,
					color: tags.color,
					icon: tags.icon
				}).from(bookTags)
					.innerJoin(tags, eq(bookTags.tagId, tags.id))
					.where(inArray(bookTags.bookId, ids))
					.orderBy(asc(bookTags.id)),
				statusIds.length ? db.select().from(statuses).where(inArray(statuses.id, statusIds)) : [],
				genreIds.length ? db.select().from(genres).where(inArray(genres.id, genreIds)) : [],
				formatIds.length ? db.select().from(formats).where(inArray(formats.id, formatIds)) : [],
				narratorIds.length ? db.select().from(narrators).where(inArray(narrators.id, narratorIds)) : []
			]);
		const authorsBy = groupByBook(authorRows);
		const seriesBy = groupByBook(seriesRows);
		const tagsBy = groupByBook(tagRows);
		const statusBy = byId(statusRows);
		const genreBy = byId(genreRows);
		const formatBy = byId(formatRows);
		const narratorBy = byId(narratorRows);

		const booksWithDetails = booksList.map((book) => {
			const bookAuthorsData = authorsBy.get(book.id) ?? [];
			const bookSeriesData = seriesBy.get(book.id) ?? [];
			const bookTagsData = tagsBy.get(book.id) ?? [];
			const status = book.statusId ? statusBy.get(book.statusId) : undefined;
			const genre = book.genreId ? genreBy.get(book.genreId) : undefined;
			const format = book.formatId ? formatBy.get(book.formatId) : undefined;
			const narrator = book.narratorId ? narratorBy.get(book.narratorId) : undefined;

			return {
				id: book.id,
				title: book.title,
				summary: book.summary,
				comments: book.comments,
				coverUrl: book.coverImageUrl || book.originalCoverUrl,
				originalCoverUrl: book.originalCoverUrl,
				rating: book.rating,
				pageCount: book.pageCount,
				booksContained: book.booksContained ?? 1,
				releaseDate: book.releaseDate,
				startReadingDate: book.startReadingDate,
				completedDate: book.completedDate,
				isbn10: book.isbn10,
				isbn13: book.isbn13,
				asin: book.asin,
				absItemId: book.absItemId,
				goodreadsId: book.goodreadsId,
				googleBooksId: book.googleBooksId,
				publisher: book.publisher,
				publishYear: book.publishYear,
				language: book.language,
				edition: book.edition,
				ebookPath: book.ebookPath ? true : false, // Don't expose actual path
				ebookFormat: book.ebookFormat,
				hasEbook: !!book.ebookPath,
				authors: bookAuthorsData.map(a => ({
					id: a.id,
					name: a.name,
					photoUrl: a.photoUrl,
					role: a.role,
					isPrimary: a.isPrimary
				})),
				series: bookSeriesData.map(s => ({
					id: s.id,
					title: s.title,
					bookNum: s.bookNum,
					bookNumEnd: s.bookNumEnd
				})),
				tags: bookTagsData,
				status: status ? {
					id: status.id,
					name: status.name,
					color: status.color,
					icon: status.icon
				} : null,
				genre: genre ? {
					id: genre.id,
					name: genre.name,
					color: genre.color
				} : null,
				format: format ? {
					id: format.id,
					name: format.name,
					color: format.color,
					icon: format.icon
				} : null,
				narrator: narrator ? {
					id: narrator.id,
					name: narrator.name,
					photoUrl: narrator.photoUrl
				} : null,
				createdAt: book.createdAt,
				updatedAt: book.updatedAt
			};
		});

		return json({
			books: booksWithDetails,
			pagination: {
				total: countResult?.count ?? 0,
				limit,
				offset,
				hasMore: offset + limit < (countResult?.count ?? 0)
			}
		});
	} catch (err) {
		console.error('API v1 books error:', err);
		return json({ error: 'Failed to fetch books' }, { status: 500 });
	}
};

/**
 * POST /api/v1/books - Create a new book
 */
export const POST: RequestHandler = async ({ url, request }) => {
	const token = url.searchParams.get('token');
	const validation = await validateRequest(token);
	if (!validation.valid) {
		return json({ error: validation.error }, { status: validation.status });
	}

	try {
		const body = await request.json();

		// Validate required fields
		if (!body.title) {
			return json({ error: 'title is required' }, { status: 400 });
		}
		if (body.coverUrl && (typeof body.coverUrl !== 'string' || !isSafeCoverUrl(body.coverUrl))) {
			return json({ error: 'coverUrl must be a /covers/ path or an http(s) address' }, { status: 400 });
		}

		// Get default user ID for ownerId
		const ownerId = await getDefaultUserId();
		if (!ownerId) {
			return json({ error: 'No admin user found for book ownership' }, { status: 500 });
		}

		// Look up status by name if provided
		let statusId = body.statusId;
		if (body.status && !statusId) {
			const [status] = await db.select({ id: statuses.id })
				.from(statuses)
				.where(sql`LOWER(${statuses.name}) = LOWER(${body.status})`)
				.limit(1);
			statusId = status?.id;
		}

		// Look up genre by name if provided
		let genreId = body.genreId;
		if (body.genre && !genreId) {
			const [genre] = await db.select({ id: genres.id })
				.from(genres)
				.where(sql`LOWER(${genres.name}) = LOWER(${body.genre})`)
				.limit(1);
			genreId = genre?.id;
		}

		// Look up format by name if provided
		let formatId = body.formatId;
		if (body.format && !formatId) {
			const [format] = await db.select({ id: formats.id })
				.from(formats)
				.where(sql`LOWER(${formats.name}) = LOWER(${body.format})`)
				.limit(1);
			formatId = format?.id;
		}

		// Look up narrator by name if provided, creating it if missing
		let narratorId = body.narratorId;
		if (body.narrator && !narratorId) {
			narratorId = (await findOrCreateNarratorByName(String(body.narrator))) ?? undefined;
		}

		const bookData: CreateBookData = {
			title: body.title,
			summary: body.summary,
			comments: body.comments,
			coverImageUrl: body.coverUrl,
			rating: body.rating,
			pageCount: body.pageCount,
			releaseDate: body.releaseDate,
			startReadingDate: body.startReadingDate,
			completedDate: body.completedDate,
			isbn10: body.isbn10,
			isbn13: body.isbn13,
			asin: body.asin,
			absItemId: typeof body.absItemId === 'string' ? body.absItemId.trim() || null : null,
			goodreadsId: body.goodreadsId,
			googleBooksId: body.googleBooksId,
			publisher: body.publisher,
			publishYear: body.publishYear,
			language: body.language,
			edition: body.edition,
			statusId,
			genreId,
			formatId,
			narratorId,
			ownerId,
			booksContained: body.booksContained,
			originalCoverUrl: body.originalCoverUrl,
			authors: body.authors, // Array of { id, role?, isPrimary? }
			series: body.series,   // Array of { id, bookNum?, bookNumEnd? }
			tagIds: body.tagIds    // Array of tag IDs
		};

		// Personal fields in the body (the pipeline's rating, a status) land on the API user's own row
		const newBook = await createBook(bookData, ownerId);

		return json({
			book: { id: newBook.id, title: newBook.title },
			message: 'Book created successfully'
		}, { status: 201 });
	} catch (err) {
		if (err instanceof AbsItemAlreadyLinkedError) {
			return json({ error: err.message, details: { bookId: err.bookId } }, { status: 409 });
		}
		console.error('API v1 create book error:', err);
		return json({ error: 'Failed to create book' }, { status: 500 });
	}
};
