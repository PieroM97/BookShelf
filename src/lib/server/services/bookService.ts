import { db, books, bookAuthors, bookSeries, bookTags, authors, series, statuses, genres, formats, narrators, tags, userBooks, userBookTags, metadataSuggestions, readingSessions, bookdropQueue, absSyncAttention, hardcoverSimilar, hardcoverLinks } from '#lib/server/db/index.ts';
import { eq, sql, desc, asc, and, or, inArray, isNull, ne, type SQL } from 'drizzle-orm';
import { containsText } from '#lib/server/db/textFold.ts';
import type { Book, NewBook } from '#lib/server/db/schema.ts';
import { applyAbsTagParity } from './absService';
import { carryEbookHashes } from './ebookHashService';
import { applyStatusChange, recomputeSeriesStatuses, recomputeSeriesStatusesForBooks } from './statusService';
import { reachableEntityCond, type Viewer } from './libraryShareService';
import { personalCols, overlayPersonal, splitPersonal, hasPersonal, writePersonalSync, viewerBooks, type PersonalWrite } from './personalState';
import type { Executor } from '#lib/server/db/tx.ts';
import { nudgeEnrichment } from './enrichmentService';
import { removeOrphanedBookFiles } from './bookFiles';
import { distinctIds, groupByBook, byId } from '#lib/server/utils/batch.ts';
import { storedLanguageValues } from './languageService';

/** One Audiobookshelf item links to at most one book */
export class AbsItemAlreadyLinkedError extends Error {
	constructor(readonly absItemId: string, readonly bookId: number, readonly title: string) {
		super(`Audiobookshelf item is already linked to "${title}"`);
		this.name = 'AbsItemAlreadyLinkedError';
	}
}

/** Throws AbsItemAlreadyLinkedError when another book already links this item. */
export async function assertAbsItemNotLinked(absItemId: string | null | undefined, exceptBookId?: number): Promise<void> {
	assertAbsItemNotLinkedSync(db, absItemId, exceptBookId);
}

function assertAbsItemNotLinkedSync(ex: Executor, absItemId: string | null | undefined, exceptBookId?: number): void {
	if (!absItemId) return;
	const other = ex
		.select({ id: books.id, title: books.title })
		.from(books)
		.where(and(eq(books.absItemId, absItemId), exceptBookId === undefined ? undefined : ne(books.id, exceptBookId)))
		.limit(1)
		.get();
	if (other) throw new AbsItemAlreadyLinkedError(absItemId, other.id, other.title);
}

export interface BookWithRelations extends Book {
	authors: { id: number; name: string; role: string | null; isPrimary: boolean | null }[];
	series: { id: number; title: string; bookNum: number | null; bookNumEnd: number | null }[];
	tags: { id: number; name: string; color: string | null; icon: string | null }[];
	status: { id: number; name: string; color: string | null; icon: string | null } | null;
	genre: { id: number; name: string } | null;
	format: { id: number; name: string; icon: string | null; color: string | null } | null;
	narrator: { id: number; name: string } | null;
}

export interface GetBooksOptions {
	page?: number;
	limit?: number;
	search?: string;
	statusId?: number;
	genreId?: number;
	formatId?: number;
	tagId?: number;
	authorId?: number;
	seriesId?: number;
	/** A language name, code or NO_LANGUAGE; matches every stored value of that language */
	language?: string;
	sort?: BookSort;
	order?: 'asc' | 'desc';
	libraryType?: 'personal' | 'public' | 'all';
	userId?: number; // Required for per-user library filtering - shows books owned by user and shared with user
	filterMode?: 'and' | 'or'; // How to combine filter conditions (default: 'and')
	absLinked?: boolean; // false = only books not yet linked to an Audiobookshelf item
}

export type BookSort = 'title' | 'createdAt' | 'updatedAt' | 'rating' | 'completedDate' | 'series' | 'status' | 'format' | 'genre' | 'author';

/** Workflow order for the Status sort; any other status follows by sortOrder, then id. No status sorts last. */
export const STATUS_SORT_KEYS = ['CURRENT', 'NEXT', 'ON_HOLD', 'UNREAD', 'READ', 'DNF'] as const;

/**
 * Which junction row is a book's primary author or series. Every query that picks "the primary"
 * uses this, so the sort key, the displayed name and the book number all come from the same row.
 * NULL isPrimary/displayOrder read as false/0; the junction id breaks remaining ties.
 */
export function primaryJunctionOrder(alias: 'ba' | 'bs' | 'bookauthors' | 'bookseries') {
	return sql.raw(`COALESCE(${alias}.isPrimary, 0) DESC, COALESCE(${alias}.displayOrder, 0) ASC, ${alias}.id ASC`);
}

/**
 * ORDER BY terms for getBooks. sort and order are never interpolated: the direction is one of two
 * literal fragments and the column comes from the switch, so anything unexpected falls back to the
 * createdAt / desc defaults. Nulls go last in both directions and every sort ends on books.id.
 * Rating, completed date and status sort on the viewer's own row: the query must join personalCols as vub.
 */
function bookSortOrder(sort: string, order: string): SQL[] {
	const dir = order === 'asc' ? sql`ASC` : sql`DESC`;
	const title = sql`books.title COLLATE NOCASE ASC`;
	const primarySeries = (col: 's.title' | 's.id' | 'bs.bookNum') =>
		sql`(SELECT ${sql.raw(col)} FROM bookseries bs JOIN series s ON s.id = bs.seriesId WHERE bs.bookId = books.id ORDER BY ${primaryJunctionOrder('bs')} LIMIT 1)`;
	// Series title (the direction applies here only), then series id so same-titled series don't
	// interleave, then the number from the same junction row, ascending; standalones last
	const seriesTerms = (seriesDir: SQL) => [
		sql`${primarySeries('s.title')} COLLATE NOCASE ${seriesDir} NULLS LAST`,
		sql`${primarySeries('s.id')} ASC NULLS LAST`,
		sql`${primarySeries('bs.bookNum')} ASC NULLS LAST`
	];
	switch (sort) {
		case 'title':
			return [sql`books.title COLLATE NOCASE ${dir}`, sql`books.id ASC`];
		case 'updatedAt':
			return [sql`books.updatedAt ${dir} NULLS LAST`, sql`books.id ${dir}`];
		case 'rating':
			// The viewer's own rating (vub) only; provider rating orders the unrated tail and never blends into the key
			return [sql`NULLIF(vub.rating, 0) ${dir} NULLS LAST`, sql`books.providerRating DESC NULLS LAST`, title, sql`books.id ASC`];
		case 'completedDate':
			return [sql`NULLIF(vub.completedDate, '') ${dir} NULLS LAST`, sql`books.id ${dir}`];
		case 'author': {
			const primaryAuthor = sql`(SELECT a.name FROM bookauthors ba JOIN authors a ON a.id = ba.authorId WHERE ba.bookId = books.id ORDER BY ${primaryJunctionOrder('ba')} LIMIT 1)`;
			return [sql`${primaryAuthor} COLLATE NOCASE ${dir} NULLS LAST`, ...seriesTerms(sql`ASC`), title, sql`books.id ASC`];
		}
		case 'series':
			return [...seriesTerms(dir), title, sql`books.id ASC`];
		case 'status': {
			const ranks = sql.join(STATUS_SORT_KEYS.map((key, i) => sql`WHEN ${key} THEN ${i}`), sql` `);
			const rank = sql`(SELECT CASE st.key ${ranks} ELSE 100 + COALESCE(st.sortOrder, 0) END FROM statuses st WHERE st.id = vub.statusId)`;
			return [sql`${rank} ${dir} NULLS LAST`, sql`vub.statusId ${dir} NULLS LAST`, title, sql`books.id ASC`];
		}
		case 'format':
			return [sql`(SELECT f.name FROM formats f WHERE f.id = books.formatId) COLLATE NOCASE ${dir} NULLS LAST`, title, sql`books.id ASC`];
		case 'genre':
			return [sql`(SELECT g.name FROM genres g WHERE g.id = books.genreId) COLLATE NOCASE ${dir} NULLS LAST`, title, sql`books.id ASC`];
		default:
			return [sql`books.createdAt ${dir} NULLS LAST`, sql`books.id ${dir}`];
	}
}

export async function getBooks(options: GetBooksOptions = {}): Promise<{
	items: BookWithRelations[];
	total: number;
	page: number;
	limit: number;
}> {
	const { page = 1, limit = 24, search, statusId, genreId, formatId, tagId, authorId, seriesId, language, sort = 'createdAt', order = 'desc', libraryType = 'personal', userId, filterMode = 'and', absLinked } = options;
	const offset = (page - 1) * limit;

	// Build where conditions
	// Base conditions always use AND (library type, search)
	const baseConditions = [];
	// Filter conditions can use AND or OR based on filterMode
	const filterConditions = [];

	// Per-user library filtering
	if (userId) {
		if (libraryType === 'personal') {
			// Show books the user has added to their personal library (user_books table)
			baseConditions.push(
				sql`${books.id} IN (SELECT bookId FROM user_books WHERE userId = ${userId})`
			);
		} else if (libraryType === 'public') {
			// Show books in the public library
			baseConditions.push(eq(books.libraryType, 'public'));
		}
		// 'all' shows everything (no libraryType filter)
	} else {
		// No user - only show public books
		baseConditions.push(eq(books.libraryType, 'public'));
	}

	// Search always uses AND with other filters
	if (search) {
		baseConditions.push(containsText(books.title, search));
	}

	// Audiobookshelf link filter always uses AND (used by the ABS sync pipeline)
	if (absLinked === false) {
		baseConditions.push(isNull(books.absItemId));
	}

	// These are the filterable conditions that can be combined with AND or OR
	if (statusId) {
		filterConditions.push(eq(viewerBooks.statusId, statusId));
	}
	if (genreId) {
		filterConditions.push(eq(books.genreId, genreId));
	}
	if (formatId) {
		filterConditions.push(eq(books.formatId, formatId));
	}
	if (tagId) {
		const bookIds = await db
			.select({ bookId: bookTags.bookId })
			.from(bookTags)
			.where(eq(bookTags.tagId, tagId));
		if (bookIds.length > 0) {
			filterConditions.push(inArray(books.id, bookIds.map(b => b.bookId)));
		} else if (filterMode === 'and') {
			// In AND mode, if tag has no books, return empty
			return { items: [], total: 0, page, limit };
		}
		// In OR mode, we just skip this filter if no matches
	}
	if (authorId) {
		const bookIds = await db
			.select({ bookId: bookAuthors.bookId })
			.from(bookAuthors)
			.where(eq(bookAuthors.authorId, authorId));
		if (bookIds.length > 0) {
			filterConditions.push(inArray(books.id, bookIds.map(b => b.bookId)));
		} else if (filterMode === 'and') {
			return { items: [], total: 0, page, limit };
		}
	}
	if (seriesId) {
		const bookIds = await db
			.select({ bookId: bookSeries.bookId })
			.from(bookSeries)
			.where(eq(bookSeries.seriesId, seriesId));
		if (bookIds.length > 0) {
			filterConditions.push(inArray(books.id, bookIds.map(b => b.bookId)));
		} else if (filterMode === 'and') {
			return { items: [], total: 0, page, limit };
		}
	}
	if (language) {
		const values = await storedLanguageValues(language);
		const named = values.filter((v): v is string => v !== null);
		const matches = [...(named.length > 0 ? [inArray(books.language, named)] : []), ...(values.includes(null) ? [isNull(books.language)] : [])];
		if (matches.length > 0) {
			filterConditions.push(matches.length === 1 ? matches[0] : or(...matches)!);
		} else if (filterMode === 'and') {
			return { items: [], total: 0, page, limit };
		}
	}

	// Combine conditions: base conditions AND (filter conditions with AND/OR)
	let whereClause;
	if (filterConditions.length > 0) {
		const filterClause = filterMode === 'or' ? or(...filterConditions) : and(...filterConditions);
		whereClause = baseConditions.length > 0 ? and(...baseConditions, filterClause) : filterClause;
	} else {
		whereClause = baseConditions.length > 0 ? and(...baseConditions) : undefined;
	}

	// Status filter and the personal sorts read the viewer's own row
	const personal = personalCols(userId);

	// Get total count
	const countResult = await db
		.select({ count: sql<number>`count(*)` })
		.from(books)
		.leftJoin(personal.table, personal.on)
		.where(whereClause);
	const total = countResult[0]?.count ?? 0;

	const pageRows = await db
		.select({ book: books })
		.from(books)
		.leftJoin(personal.table, personal.on)
		.where(whereClause)
		.orderBy(...bookSortOrder(sort, order))
		.limit(limit)
		.offset(offset);
	const booksList = await overlayPersonal(pageRows.map((r) => r.book), userId);

	// Relations for the whole page in a handful of queries, not seven per book
	const rel = await loadBookRelations(booksList);
	const items = booksList.map((book) => {
		const { authors: bookAuthorsData, series: bookSeriesData, tags: bookTagsData } = rel.of(book.id);
		return {
			...book,
			authors: bookAuthorsData.map(({ id, name, role, isPrimary }) => ({ id, name, role, isPrimary })),
			series: bookSeriesData.map(({ id, title, bookNum, bookNumEnd }) => ({ id, title, bookNum, bookNumEnd })),
			tags: bookTagsData,
			status: rel.status(book.statusId),
			genre: rel.genre(book.genreId),
			format: rel.format(book.formatId),
			narrator: rel.narrator(book.narratorId)
		};
	});

	return { items, total, page, limit };
}

type StatusRef = { id: number; name: string; color: string | null; icon: string | null };
type GenreRef = { id: number; name: string };
type FormatRef = { id: number; name: string; icon: string | null; color: string | null };
type NarratorRef = { id: number; name: string };
type AuthorRel = { id: number; name: string; role: string | null; isPrimary: boolean | null };
type SeriesRel = { id: number; title: string; bookNum: number | null; bookNumEnd: number | null; isPrimary: boolean | null };
type TagRel = { id: number; name: string; color: string | null; icon: string | null };

/**
 * Authors, series, tags, status, genre, format and narrator for many books at once: one query per
 * relation with inArray, grouped in JS, instead of one query per relation per book. Authors and
 * series come in primaryJunctionOrder, so the first of each is the primary; tags in link order.
 */
async function loadBookRelations(list: { id: number; statusId: number | null; genreId: number | null; formatId: number | null; narratorId?: number | null }[]) {
	const ids = distinctIds(list, (b) => b.id);
	const statusIds = distinctIds(list, (b) => b.statusId);
	const genreIds = distinctIds(list, (b) => b.genreId);
	const formatIds = distinctIds(list, (b) => b.formatId);
	const narratorIds = distinctIds(list, (b) => b.narratorId);

	const [authorRows, seriesRows, tagRows, statusRows, genreRows, formatRows, narratorRows] = ids.length === 0
		? [[], [], [], [], [], [], []]
		: await Promise.all([
			db.select({ bookId: bookAuthors.bookId, id: authors.id, name: authors.name, role: bookAuthors.role, isPrimary: bookAuthors.isPrimary })
				.from(bookAuthors)
				.innerJoin(authors, eq(bookAuthors.authorId, authors.id))
				.where(inArray(bookAuthors.bookId, ids))
				.orderBy(primaryJunctionOrder('bookauthors')),
			db.select({ bookId: bookSeries.bookId, id: series.id, title: series.title, bookNum: bookSeries.bookNum, bookNumEnd: bookSeries.bookNumEnd, isPrimary: bookSeries.isPrimary })
				.from(bookSeries)
				.innerJoin(series, eq(bookSeries.seriesId, series.id))
				.where(inArray(bookSeries.bookId, ids))
				.orderBy(primaryJunctionOrder('bookseries')),
			db.select({ bookId: bookTags.bookId, id: tags.id, name: tags.name, color: tags.color, icon: tags.icon })
				.from(bookTags)
				.innerJoin(tags, eq(bookTags.tagId, tags.id))
				.where(inArray(bookTags.bookId, ids))
				.orderBy(asc(bookTags.id)),
			statusIds.length ? db.select({ id: statuses.id, name: statuses.name, color: statuses.color, icon: statuses.icon }).from(statuses).where(inArray(statuses.id, statusIds)) : [],
			genreIds.length ? db.select({ id: genres.id, name: genres.name }).from(genres).where(inArray(genres.id, genreIds)) : [],
			formatIds.length ? db.select({ id: formats.id, name: formats.name, icon: formats.icon, color: formats.color }).from(formats).where(inArray(formats.id, formatIds)) : [],
			narratorIds.length ? db.select({ id: narrators.id, name: narrators.name }).from(narrators).where(inArray(narrators.id, narratorIds)) : []
		]);

	const authorsBy: Map<number, AuthorRel[]> = groupByBook(authorRows);
	const seriesBy: Map<number, SeriesRel[]> = groupByBook(seriesRows);
	const tagsBy: Map<number, TagRel[]> = groupByBook(tagRows);
	const lookup = <T extends { id: number }>(rows: T[]) => {
		const rowsById = byId(rows);
		return (id: number | null | undefined): T | null => (id ? rowsById.get(id) ?? null : null);
	};

	return {
		of: (bookId: number) => ({
			authors: authorsBy.get(bookId) ?? [],
			series: seriesBy.get(bookId) ?? [],
			tags: tagsBy.get(bookId) ?? []
		}),
		status: lookup<StatusRef>(statusRows),
		genre: lookup<GenreRef>(genreRows),
		format: lookup<FormatRef>(formatRows),
		narrator: lookup<NarratorRef>(narratorRows)
	};
}

/**
 * One book with its relations. Personal fields (status, rating, notes, dates, DNF, reading
 * position) are the viewer's own; pass null for a catalog-only read (they come back empty).
 */
export async function getBookById(id: number, viewerId: number | null): Promise<BookWithRelations | null> {
	const row = await db.select().from(books).where(eq(books.id, id)).limit(1);
	if (!row[0]) return null;
	const book = await overlayPersonal(row, viewerId);

	const [bookAuthorsData, bookSeriesData, bookTagsData, statusData, genreData, formatData, narratorData] = await Promise.all([
		db.select({
			id: authors.id,
			name: authors.name,
			role: bookAuthors.role,
			isPrimary: bookAuthors.isPrimary
		}).from(bookAuthors)
			.innerJoin(authors, eq(bookAuthors.authorId, authors.id))
			.where(eq(bookAuthors.bookId, id)),
		db.select({
			id: series.id,
			title: series.title,
			bookNum: bookSeries.bookNum,
			bookNumEnd: bookSeries.bookNumEnd
		}).from(bookSeries)
			.innerJoin(series, eq(bookSeries.seriesId, series.id))
			.where(eq(bookSeries.bookId, id)),
		db.select({
			id: tags.id,
			name: tags.name,
			color: tags.color,
			icon: tags.icon
		}).from(bookTags)
			.innerJoin(tags, eq(bookTags.tagId, tags.id))
			.where(eq(bookTags.bookId, id)),
		book[0].statusId ? db.select().from(statuses).where(eq(statuses.id, book[0].statusId)).limit(1) : Promise.resolve([]),
		book[0].genreId ? db.select().from(genres).where(eq(genres.id, book[0].genreId)).limit(1) : Promise.resolve([]),
		book[0].formatId ? db.select().from(formats).where(eq(formats.id, book[0].formatId)).limit(1) : Promise.resolve([]),
		book[0].narratorId ? db.select().from(narrators).where(eq(narrators.id, book[0].narratorId)).limit(1) : Promise.resolve([])
	]);

	return {
		...book[0],
		authors: bookAuthorsData,
		series: bookSeriesData,
		tags: bookTagsData,
		status: statusData[0] ? { id: statusData[0].id, name: statusData[0].name, color: statusData[0].color, icon: statusData[0].icon } : null,
		genre: genreData[0] ? { id: genreData[0].id, name: genreData[0].name } : null,
		format: formatData[0] ? { id: formatData[0].id, name: formatData[0].name, icon: formatData[0].icon, color: formatData[0].color } : null,
		narrator: narratorData[0] ? { id: narratorData[0].id, name: narratorData[0].name } : null
	};
}

export interface CreateBookData extends Omit<NewBook, 'createdAt' | 'updatedAt'> {
	authors?: { id: number; role?: string; isPrimary?: boolean }[];
	series?: { id: number; bookNum?: number; bookNumEnd?: number }[];
	tagIds?: number[];
	ownerId?: number; // Required for per-user libraries
	absItemId?: string | null; // Audiobookshelf item UUID (born-linked books from the ABS pipeline)
}

/**
 * Create a book. Personal fields in the data (status, rating, notes, dates, DNF) go to the creating
 * user's own user_books row, never the books row: personalUserId, else the owner. A public book
 * with neither keeps no personal state.
 */
export async function createBook(data: CreateBookData, personalUserId?: number | null): Promise<Book> {
	// The book row, its relations and the personal row land together or not at all
	const newBook = db.transaction((tx) => insertBookSync(tx, data, personalUserId));

	await recomputeSeriesStatusesForBooks([newBook.id]);
	// Released from the first publication, in the background
	nudgeEnrichment();

	return newBook;
}

/** createBook's writes, synchronous on the handle given (run it inside a transaction) */
function insertBookSync(tx: Executor, data: CreateBookData, personalUserId?: number | null): Book {
	const now = new Date().toISOString();
	const { authors: bookAuthorsList, series: bookSeriesList, tagIds, ...allData } = data;
	const { catalog: bookData, personal, statusId } = splitPersonal(allData);

	// Ensure ownerId is set - personal books must have an owner (public library books have none)
	if (!bookData.ownerId && bookData.libraryType !== 'public') {
		throw new Error('ownerId is required to create a book');
	}
	assertAbsItemNotLinkedSync(tx, bookData.absItemId);

	const newBook = tx
		.insert(books)
		.values({
			...bookData,
			createdAt: now,
			updatedAt: now
		})
		.returning()
		.get();

	// Insert author relations
	if (bookAuthorsList && bookAuthorsList.length > 0) {
		tx.insert(bookAuthors).values(
			bookAuthorsList.map((a, index) => ({
				bookId: newBook.id,
				authorId: a.id,
				role: a.role || 'Author',
				isPrimary: a.isPrimary ?? index === 0,
				displayOrder: index,
				createdAt: now,
				updatedAt: now
			}))
		).run();
	}

	// Insert series relations
	if (bookSeriesList && bookSeriesList.length > 0) {
		tx.insert(bookSeries).values(
			bookSeriesList.map((s, index) => ({
				bookId: newBook.id,
				seriesId: s.id,
				bookNum: s.bookNum ?? null,
				bookNumEnd: s.bookNumEnd ?? null,
				isPrimary: index === 0,
				displayOrder: index,
				createdAt: now,
				updatedAt: now
			}))
		).run();
	}

	// Insert tag relations
	if (tagIds && tagIds.length > 0) {
		tx.insert(bookTags).values(
			tagIds.map(tagId => ({
				bookId: newBook.id,
				tagId,
				createdAt: now,
				updatedAt: now
			}))
		).run();
	}

	// The owner's library row carries the personal state; public library books have no owner,
	// so their state goes to the creating user's row when one is given
	const stateUserId = personalUserId ?? bookData.ownerId ?? null;
	const anyState = !!statusId || Object.values(personal).some((v) => v !== undefined && v !== null && v !== '' && v !== 0);
	if (stateUserId !== null && (bookData.ownerId === stateUserId || anyState)) {
		const blank = (v: unknown) => (v === '' || v === 0 ? null : v);
		writePersonalSync(tx, stateUserId, newBook.id, {
			statusId: statusId || null,
			rating: blank(personal.rating) as number | null,
			startReadingDate: blank(personal.startReadingDate) as string | null,
			completedDate: blank(personal.completedDate) as string | null,
			comments: blank(personal.comments) as string | null,
			dnfPage: personal.dnfPage,
			dnfPercent: personal.dnfPercent,
			dnfReason: personal.dnfReason,
			dnfDate: personal.dnfDate
		});
	}

	return newBook;
}

/**
 * Update a book's catalog fields and relations. Personal fields never reach the books row: pass
 * personalUserId to write them to that user's own row (statusId must go through applyStatusChange
 * and is ignored here), otherwise they are dropped. The row, the personal fields and the relations
 * are written in one transaction.
 */
export async function updateBook(id: number, data: Partial<CreateBookData>, personalUserId?: number | null): Promise<Book | null> {
	const now = new Date().toISOString();
	const { authors: bookAuthorsList, series: bookSeriesList, tagIds, ...allData } = data;
	const { catalog: bookData, personal } = splitPersonal(allData);

	const result = db.transaction((tx) => {
		// Hardcover suggestions were found from the title, ISBNs and authors: changing one asks again
		if ('title' in bookData || 'isbn10' in bookData || 'isbn13' in bookData || bookAuthorsList !== undefined) {
			tx.delete(hardcoverSimilar).where(eq(hardcoverSimilar.bookId, id)).run();
		}

		// A changed Audiobookshelf link must be free, and starts out not stale
		if (bookData.absItemId !== undefined) {
			const current = tx.select({ absItemId: books.absItemId }).from(books).where(eq(books.id, id)).limit(1).get();
			if (current && current.absItemId !== bookData.absItemId) {
				assertAbsItemNotLinkedSync(tx, bookData.absItemId, id);
				bookData.absLinkStaleAt = null;
			}
		}

		// Fields are written as given; status changes and date stamping belong to applyStatusChange
		const updated = tx
			.update(books)
			.set({
				...bookData,
				updatedAt: now
			})
			.where(eq(books.id, id))
			.returning()
			.get();

		if (!updated) return null;

		if (personalUserId != null && hasPersonal(personal)) writePersonalSync(tx, personalUserId, id, personal);

		// Update author relations if provided
		if (bookAuthorsList !== undefined) {
			tx.delete(bookAuthors).where(eq(bookAuthors.bookId, id)).run();
			if (bookAuthorsList.length > 0) {
				tx.insert(bookAuthors).values(
					bookAuthorsList.map((a, index) => ({
						bookId: id,
						authorId: a.id,
						role: a.role || 'Author',
						isPrimary: a.isPrimary ?? index === 0,
						displayOrder: index,
						createdAt: now,
						updatedAt: now
					}))
				).run();
			}
		}

		// Update series relations if provided; the series it leaves get their status recomputed too
		const leftSeries: number[] = [];
		if (bookSeriesList !== undefined) {
			const old = tx.select({ seriesId: bookSeries.seriesId }).from(bookSeries).where(eq(bookSeries.bookId, id)).all();
			leftSeries.push(...old.map((r) => r.seriesId));
			tx.delete(bookSeries).where(eq(bookSeries.bookId, id)).run();
			if (bookSeriesList.length > 0) {
				tx.insert(bookSeries).values(
					bookSeriesList.map((s, index) => ({
						bookId: id,
						seriesId: s.id,
						bookNum: s.bookNum ?? null,
						bookNumEnd: s.bookNumEnd ?? null,
						isPrimary: index === 0,
						displayOrder: index,
						createdAt: now,
						updatedAt: now
					}))
				).run();
			}
		}

		// Update tag relations if provided
		if (tagIds !== undefined) {
			tx.delete(bookTags).where(eq(bookTags.bookId, id)).run();
			if (tagIds.length > 0) {
				tx.insert(bookTags).values(
					tagIds.map(tagId => ({
						bookId: id,
						tagId,
						createdAt: now,
						updatedAt: now
					}))
				).run();
			}
		}

		return { updated, leftSeries };
	});

	if (!result) return null;

	await recomputeSeriesStatuses(result.leftSeries);
	await recomputeSeriesStatusesForBooks([id]);

	return result.updated;
}

/**
 * Delete a book and every row that belongs to it in one transaction, with the Audiobookshelf
 * tombstone; a failure part-way leaves the book whole. Its files and the series statuses follow
 * once the transaction has committed.
 */
export async function deleteBook(id: number): Promise<boolean> {
	const result = db.transaction((tx) => {
		const linked = tx
			.select({ absItemId: books.absItemId, title: books.title, coverImageUrl: books.coverImageUrl, ebookPath: books.ebookPath })
			.from(books)
			.where(eq(books.id, id))
			.limit(1)
			.get();

		const memberOf = tx.select({ seriesId: bookSeries.seriesId }).from(bookSeries).where(eq(bookSeries.bookId, id)).all();

		// Delete related records first (foreign key constraints)
		tx.delete(bookAuthors).where(eq(bookAuthors.bookId, id)).run();
		tx.delete(bookSeries).where(eq(bookSeries.bookId, id)).run();
		tx.delete(bookTags).where(eq(bookTags.bookId, id)).run();
		tx.delete(userBooks).where(eq(userBooks.bookId, id)).run();
		tx.delete(userBookTags).where(eq(userBookTags.bookId, id)).run();
		tx.delete(metadataSuggestions).where(eq(metadataSuggestions.bookId, id)).run();
		tx.delete(readingSessions).where(eq(readingSessions.bookId, id)).run();
		tx.delete(bookdropQueue).where(eq(bookdropQueue.bookId, id)).run();

		// Now delete the book
		const deleted = tx.delete(books).where(eq(books.id, id)).run().changes > 0;
		if (deleted && linked?.absItemId) tombstoneAbsItem(tx, linked.absItemId, linked.title);
		return { deleted, linked, memberOf };
	});

	// Its uploaded cover and ebook go too, unless another book uses the same file
	if (result.deleted && result.linked) await removeOrphanedBookFiles([result.linked]);
	await recomputeSeriesStatuses(result.memberOf.map((r) => r.seriesId));
	return result.deleted;
}

/**
 * A deleted book's Audiobookshelf item would be re-created by the next sync; record an
 * 'ignored' attention row so the sync skips it (Reopen on the sync page brings it back).
 * Synchronous: runs inside deleteBook's transaction.
 */
function tombstoneAbsItem(tx: Executor, absItemId: string, title: string): void {
	// Still linked to another book (a duplicate link): nothing would resurrect
	const stillLinked = tx.select({ id: books.id }).from(books).where(eq(books.absItemId, absItemId)).limit(1).get();
	if (stillLinked) return;

	const now = new Date().toISOString();
	const open = tx.select({ id: absSyncAttention.id }).from(absSyncAttention)
		.where(and(eq(absSyncAttention.absItemId, absItemId), eq(absSyncAttention.status, 'open'))).limit(1).get();
	if (open) {
		tx.update(absSyncAttention)
			.set({ status: 'ignored', resolution: 'ignored', resolvedAt: now, updatedAt: now })
			.where(eq(absSyncAttention.id, open.id))
			.run();
		return;
	}
	tx.insert(absSyncAttention).values({
		absItemId,
		kind: 'deleted_book',
		status: 'ignored',
		itemTitle: title,
		candidates: '[]',
		resolution: 'ignored',
		createdAt: now,
		updatedAt: now,
		resolvedAt: now
	}).run();
}

// Helper functions to get dropdown options
export async function getStatuses() {
	return db.select().from(statuses).orderBy(asc(statuses.sortOrder));
}

export async function getGenres() {
	return db.select().from(genres).orderBy(asc(genres.name));
}

export async function getFormats() {
	return db.select().from(formats).orderBy(asc(formats.name));
}

// Entity pickers: {id, name} of what the viewer can see; findOrCreate*ByName stays global so a typed name never duplicates
export async function getNarrators(viewer: Viewer) {
	return db.select({ id: narrators.id, name: narrators.name }).from(narrators)
		.where(reachableEntityCond(viewer, 'narrator', sql`${narrators.id}`)).orderBy(asc(narrators.name));
}

export async function getTags() {
	return db.select().from(tags).orderBy(asc(tags.name));
}

export async function getAllAuthors(viewer: Viewer) {
	return db.select({ id: authors.id, name: authors.name }).from(authors)
		.where(reachableEntityCond(viewer, 'author', sql`${authors.id}`)).orderBy(asc(authors.name));
}

export async function getAllSeries(viewer: Viewer) {
	return db.select({ id: series.id, title: series.title }).from(series)
		.where(reachableEntityCond(viewer, 'series', sql`${series.id}`)).orderBy(asc(series.title));
}

/**
 * Fetch full BookCardData for a list of book IDs.
 * Used by entity detail pages (authors, series, shelves) to display rich book information.
 */
export async function getBooksCardData(bookIds: number[], viewerId: number | null): Promise<{
	id: number;
	title: string;
	coverImageUrl: string | null;
	originalCoverUrl: string | null;
	rating: number | null;
	bookNum: number | null;
	ebookPath: string | null;
	absItemId: string | null;
	releaseDate: string | null;
	authorName: string | null;
	seriesName: string | null;
	series: { id: number; title: string; bookNum: number | null; bookNumEnd: number | null }[];
	summary: string | null;
	completedDate: string | null;
	status: { id: number; name: string; color: string | null; icon: string | null } | null;
	genre: { id: number; name: string } | null;
	format: { id: number; name: string; icon: string | null; color: string | null } | null;
	tags: { id: number; name: string; color: string | null; icon: string | null }[];
}[]> {
	if (bookIds.length === 0) return [];

	// Get base book data; rating, completed date and status are the viewer's own
	const booksList = await overlayPersonal(await db
		.select()
		.from(books)
		.where(inArray(books.id, bookIds)), viewerId);

	// Relations for every book in a handful of queries, not six per book
	const rel = await loadBookRelations(booksList);
	const results = booksList.map((book) => {
		const { authors: bookAuthorsData, series: bookSeriesData, tags: bookTagsData } = rel.of(book.id);

		// Get primary author and series
		// Rows are ordered by primaryJunctionOrder, so the first is the primary
		const primaryAuthor = bookAuthorsData[0];
		const primarySeries = bookSeriesData[0];

		return {
			id: book.id,
			title: book.title,
			coverImageUrl: book.coverImageUrl,
			originalCoverUrl: book.originalCoverUrl,
			rating: book.rating,
			bookNum: primarySeries?.bookNum ?? null,
			ebookPath: book.ebookPath,
			absItemId: book.absItemId,
			releaseDate: book.releaseDate,
			authorName: primaryAuthor?.name ?? null,
			seriesName: primarySeries?.title ?? null,
			series: bookSeriesData.map(({ id, title, bookNum, bookNumEnd }) => ({ id, title, bookNum, bookNumEnd })),
			summary: book.summary,
			completedDate: book.completedDate,
			status: rel.status(book.statusId),
			genre: rel.genre(book.genreId),
			format: rel.format(book.formatId),
			tags: bookTagsData
		};
	});

	// Maintain original order from bookIds
	const bookMap = new Map(results.map(b => [b.id, b]));
	return bookIds.map(id => bookMap.get(id)!).filter(Boolean);
}

/**
 * Find potential duplicate books based on normalized title matching
 * Returns groups of books that may be duplicates
 */
export async function findDuplicateBooks(): Promise<
	Array<{ title: string; books: { id: number; title: string; authorName: string | null; coverImageUrl: string | null }[] }>
> {
	// Get ignored pairs
	const { getIgnoredPairs } = await import('./ignoredDuplicatesService');
	const ignoredPairs = await getIgnoredPairs('book');

	// Get all books with their primary author
	const allBooks = await db
		.select({
			id: books.id,
			title: books.title,
			coverImageUrl: books.coverImageUrl
		})
		.from(books)
		.orderBy(books.title);

	// Get primary authors for each book
	const bookAuthorsData = await db
		.select({
			bookId: bookAuthors.bookId,
			authorName: authors.name,
			isPrimary: bookAuthors.isPrimary
		})
		.from(bookAuthors)
		.innerJoin(authors, eq(bookAuthors.authorId, authors.id))
		.orderBy(desc(bookAuthors.isPrimary));

	// Map book ID to primary author name
	const authorMap = new Map<number, string>();
	for (const ba of bookAuthorsData) {
		if (!authorMap.has(ba.bookId)) {
			authorMap.set(ba.bookId, ba.authorName);
		}
	}

	// Group books by normalized title
	const groups = new Map<string, Array<{ id: number; title: string; authorName: string | null; coverImageUrl: string | null }>>();

	for (const book of allBooks) {
		// Normalize title for comparison
		const normalized = book.title
			.toLowerCase()
			.replace(/\s+/g, ' ')          // collapse whitespace
			.replace(/[:.,-]/g, '')         // remove punctuation
			.replace(/^the\s+/i, '')        // remove leading "the"
			.replace(/^a\s+/i, '')          // remove leading "a"
			.replace(/^an\s+/i, '')         // remove leading "an"
			.trim();

		if (!groups.has(normalized)) {
			groups.set(normalized, []);
		}
		groups.get(normalized)!.push({
			id: book.id,
			title: book.title,
			authorName: authorMap.get(book.id) || null,
			coverImageUrl: book.coverImageUrl
		});
	}

	// Filter to only groups with multiple books (potential duplicates), excluding ignored pairs
	const duplicates: Array<{ title: string; books: { id: number; title: string; authorName: string | null; coverImageUrl: string | null }[] }> = [];
	groups.forEach((bookList, normalizedTitle) => {
		if (bookList.length > 1) {
			// Filter out books where all pairs are ignored
			const nonIgnored = filterIgnoredBookPairs(bookList, ignoredPairs);
			if (nonIgnored.length > 1) {
				duplicates.push({ title: normalizedTitle, books: nonIgnored });
			}
		}
	});

	return duplicates;
}

function filterIgnoredBookPairs<T extends { id: number }>(items: T[], ignoredPairs: Set<string>): T[] {
	if (items.length <= 1) return items;

	let hasNonIgnoredPair = false;
	for (let i = 0; i < items.length && !hasNonIgnoredPair; i++) {
		for (let j = i + 1; j < items.length; j++) {
			const pairKey = `${items[i].id}-${items[j].id}`;
			if (!ignoredPairs.has(pairKey)) {
				hasNonIgnoredPair = true;
				break;
			}
		}
	}

	if (!hasNonIgnoredPair) {
		return [];
	}

	return items;
}

/**
 * Merge one book into another (keeping the target, removing the source)
 * Transfers authors, series, tags, user library entries, etc. to the target book
 */
export async function mergeBooks(targetId: number, sourceId: number): Promise<boolean> {
	if (targetId === sourceId) {
		throw new Error('Cannot merge a book into itself');
	}

	// Check both books exist
	const [target] = await db.select().from(books).where(eq(books.id, targetId)).limit(1);
	const [source] = await db.select().from(books).where(eq(books.id, sourceId)).limit(1);

	if (!target || !source) {
		throw new Error('One or both books not found');
	}

	// Get existing authors/series/tags on target to avoid duplicates
	const [existingAuthors, existingSeries, existingTags] = await Promise.all([
		db.select({ authorId: bookAuthors.authorId }).from(bookAuthors).where(eq(bookAuthors.bookId, targetId)),
		db.select({ seriesId: bookSeries.seriesId }).from(bookSeries).where(eq(bookSeries.bookId, targetId)),
		db.select({ tagId: bookTags.tagId }).from(bookTags).where(eq(bookTags.bookId, targetId))
	]);

	const existingAuthorIds = new Set(existingAuthors.map(a => a.authorId));
	const existingSeriesIds = new Set(existingSeries.map(s => s.seriesId));
	const existingTagIds = new Set(existingTags.map(t => t.tagId));

	const now = new Date().toISOString();

	// Transfer unique authors from source to target
	const sourceAuthors = await db.select().from(bookAuthors).where(eq(bookAuthors.bookId, sourceId));
	for (const author of sourceAuthors) {
		if (!existingAuthorIds.has(author.authorId)) {
			await db.insert(bookAuthors).values({
				bookId: targetId,
				authorId: author.authorId,
				role: author.role,
				isPrimary: false, // Set as non-primary when merging
				displayOrder: author.displayOrder,
				createdAt: now,
				updatedAt: now
			});
		}
	}

	// Transfer unique series from source to target
	const sourceSeries = await db.select().from(bookSeries).where(eq(bookSeries.bookId, sourceId));
	for (const s of sourceSeries) {
		if (!existingSeriesIds.has(s.seriesId)) {
			await db.insert(bookSeries).values({
				bookId: targetId,
				seriesId: s.seriesId,
				bookNum: s.bookNum,
				bookNumEnd: s.bookNumEnd,
				isPrimary: false,
				displayOrder: s.displayOrder,
				createdAt: now,
				updatedAt: now
			});
		}
	}

	// Transfer unique tags from source to target
	const sourceTags = await db.select().from(bookTags).where(eq(bookTags.bookId, sourceId));
	for (const tag of sourceTags) {
		if (!existingTagIds.has(tag.tagId)) {
			await db.insert(bookTags).values({
				bookId: targetId,
				tagId: tag.tagId,
				createdAt: now,
				updatedAt: now
			});
		}
	}

	// Transfer user_books entries: library membership and each user's own reading state. A user
	// with both books keeps the target's values and gains the source's where the target has none
	const sourceUserBooks = await db.select().from(userBooks).where(eq(userBooks.bookId, sourceId));
	for (const ub of sourceUserBooks) {
		const { id: _id, userId, bookId: _bookId, createdAt: _c, updatedAt: _u, ...state } = ub;
		const [existing] = await db.select().from(userBooks)
			.where(and(eq(userBooks.userId, userId), eq(userBooks.bookId, targetId)))
			.limit(1);
		if (!existing) {
			await db.insert(userBooks).values({ ...state, userId, bookId: targetId, createdAt: now, updatedAt: now });
			continue;
		}
		const fill: Record<string, unknown> = {};
		for (const [key, value] of Object.entries(state)) {
			const current = existing[key as keyof typeof existing];
			const empty = current === null || current === '' || (key === 'readingProgress' && !current);
			if (empty && value !== null && value !== '') fill[key] = value;
		}
		if (Object.keys(fill).length > 0) {
			await db.update(userBooks).set({ ...fill, updatedAt: now }).where(eq(userBooks.id, existing.id));
		}
	}

	// Transfer user_book_tags
	const sourceUserBookTags = await db.select().from(userBookTags).where(eq(userBookTags.bookId, sourceId));
	for (const ubt of sourceUserBookTags) {
		const [existing] = await db.select().from(userBookTags)
			.where(and(
				eq(userBookTags.userId, ubt.userId),
				eq(userBookTags.bookId, targetId),
				eq(userBookTags.tagId, ubt.tagId)
			))
			.limit(1);
		if (!existing) {
			await db.insert(userBookTags).values({
				userId: ubt.userId,
				bookId: targetId,
				tagId: ubt.tagId
			});
		}
	}

	// If source has an ebook but target doesn't, transfer it
	if (source.ebookPath && !target.ebookPath) {
		await db.update(books).set({
			ebookPath: source.ebookPath,
			ebookFormat: source.ebookFormat,
			ebookMd5: source.ebookMd5
		}).where(eq(books.id, targetId));
	}

	// KOReader hashes and linked progress move too, or devices lose the book with the source
	carryEbookHashes(sourceId, targetId);

	// The Audiobookshelf link moves with the merge, or the next sync would re-create the book.
	// Source first: the unique index on absItemId allows one book per item at any moment.
	if (source.absItemId && !target.absItemId) {
		await db.update(books).set({ absItemId: null }).where(eq(books.id, sourceId));
		await db.update(books)
			.set({ absItemId: source.absItemId, absLinkStaleAt: source.absLinkStaleAt, updatedAt: now })
			.where(eq(books.id, targetId));
		await applyAbsTagParity(targetId);
	}

	// Hardcover links move too, or the next sync would add the book again from Hardcover. Per user:
	// - the target has no row: the source's row moves to it;
	// - the target is linked: it keeps its link; a linked source becomes removed_bs (kept, so its
	//   Hardcover book is not offered again as a new book);
	// - the target's row is not a link (another copy, To match): a linked source's link replaces it;
	// - a source row that is not a link goes when the target has a row of its own.
	const sourceLinks = await db.select().from(hardcoverLinks).where(eq(hardcoverLinks.bookId, sourceId));
	for (const link of sourceLinks) {
		const [taken] = await db.select({ id: hardcoverLinks.id, state: hardcoverLinks.state }).from(hardcoverLinks)
			.where(and(eq(hardcoverLinks.userId, link.userId), eq(hardcoverLinks.bookId, targetId)))
			.limit(1);
		if (!taken) {
			await db.update(hardcoverLinks).set({ bookId: targetId, updatedAt: now }).where(eq(hardcoverLinks.id, link.id));
		} else if (link.state !== 'linked') {
			await db.delete(hardcoverLinks).where(eq(hardcoverLinks.id, link.id));
		} else if (taken.state === 'linked') {
			await db.update(hardcoverLinks).set({ bookId: null, state: 'removed_bs', updatedAt: now }).where(eq(hardcoverLinks.id, link.id));
		} else {
			await db.delete(hardcoverLinks).where(eq(hardcoverLinks.id, taken.id));
			await db.update(hardcoverLinks).set({ bookId: targetId, updatedAt: now }).where(eq(hardcoverLinks.id, link.id));
		}
	}

	// If source has a cover but target doesn't, transfer it
	if (source.coverImageUrl && !target.coverImageUrl) {
		await db.update(books).set({
			coverImageUrl: source.coverImageUrl,
			originalCoverUrl: source.originalCoverUrl
		}).where(eq(books.id, targetId));
	}

	// Delete the source book (cascading will remove related entries)
	await deleteBook(sourceId);

	return true;
}
