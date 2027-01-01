/**
 * Recommendation Service
 * Rule-based book recommendations (series, authors, genres) and similar books
 */

import { db } from '#lib/server/db/index.ts';
import { books, authors, genres, bookAuthors, bookSeries, bookTags } from '#lib/server/db/schema.ts';
import type { StripBook } from '#lib/types/index.ts';
import { eq, desc, sql, and, gt, type SQL, type AnyColumn } from 'drizzle-orm';
import { createLogger } from './loggerService';
import { getStatusByKey } from './statusService';
import { viewerBooks as vub, writePersonal } from './personalState';
import { reachableBookCond } from './libraryShareService';
import { primaryJunctionOrder } from './bookService';

/**
 * Everything here is one viewer's: taste comes from their own user_books rows (status, rating),
 * candidates are books they can reach (ownerless, public, their own, shared with them, or in their library). No
 * other member's rating or reading ever shapes a list.
 */
function viewerJoin(userId: number) {
	return and(eq(vub.bookId, books.id), eq(vub.userId, userId));
}
/**
 * Candidates use member reach whatever the viewer's role (role 'member' skips the helper's
 * admin/librarian branch on purpose): a manager's recommendations stay drawn from what they could
 * Add, never from every member's private library.
 */
function reachable(userId: number, alias = 'books') {
	return reachableBookCond({ id: userId, role: 'member' }, alias);
}
type StatusKey = 'READ' | 'CURRENT' | 'DNF';

/** The column holds one of these statuses, looked up by key: status ids differ between instances */
function statusKeyIn(col: SQL | AnyColumn, keys: StatusKey[]): SQL {
	return sql`${col} IN (SELECT id FROM statuses WHERE key IN (${sql.join(keys.map((k) => sql`${k}`), sql`, `)}))`;
}

/** Still to read for the viewer: no row, no status, or a status other than Done, Current and DNF */
function stillToReadBy(): SQL {
	return sql`(${vub.statusId} IS NULL OR NOT ${statusKeyIn(vub.statusId, ['READ', 'CURRENT', 'DNF'])})`;
}

/**
 * The book's primary author, from bookauthors (books.authorId is legacy and never written by
 * createBook). primaryJunctionOrder picks the same row the book cards show.
 */
function primaryAuthor(col: 'id', bookAlias?: string): SQL<number | null>;
function primaryAuthor(col: 'name', bookAlias?: string): SQL<string | null>;
function primaryAuthor(col: 'id' | 'name', bookAlias = 'books'): SQL<number | string | null> {
	return sql`(SELECT a.${sql.raw(col)} FROM bookauthors ba JOIN authors a ON a.id = ba.authorId WHERE ba.bookId = ${sql.raw(bookAlias)}.id ORDER BY ${primaryJunctionOrder('ba')} LIMIT 1)`;
}

/** The book's primary series title or number in it, from bookseries (books.seriesId is legacy) */
function primarySeries(col: 's.title', bookAlias?: string): SQL<string | null>;
function primarySeries(col: 'bs.bookNum', bookAlias?: string): SQL<number | null>;
function primarySeries(col: 's.title' | 'bs.bookNum', bookAlias = 'books'): SQL<number | string | null> {
	return sql`(SELECT ${sql.raw(col)} FROM bookseries bs JOIN series s ON s.id = bs.seriesId WHERE bs.bookId = ${sql.raw(bookAlias)}.id ORDER BY ${primaryJunctionOrder('bs')} LIMIT 1)`;
}

const log = createLogger('recommendations');

/**
 * Status for books added from a recommendation: WISHLIST if the instance has it,
 * else NEXT, else none (the book is created without a status)
 */
export async function getRecommendationStatusId(): Promise<number | null> {
	const status = (await getStatusByKey('WISHLIST')) ?? (await getStatusByKey('NEXT'));
	return status?.id ?? null;
}

export interface RuleBasedRecommendation {
	type: 'series' | 'author' | 'genre';
	title: string;
	subtitle?: string;
	books: {
		id: number;
		title: string;
		coverImageUrl: string | null;
		authorName: string | null;
		seriesTitle?: string | null;
		bookNum?: number | null;
	}[];
}

/**
 * Get rule-based recommendations (no AI needed)
 */
export async function getRuleBasedRecommendations(userId: number): Promise<RuleBasedRecommendation[]> {
	const recommendations: RuleBasedRecommendation[] = [];

	// 1. Continue your series: series (from bookseries) where the viewer has finished at least one
	// book and can still reach one to read. A series without a book count still qualifies.
	const seriesProgress = await db.all<{
		seriesId: number;
		seriesTitle: string;
		totalBooks: number | null;
		readCount: number;
	}>(sql`
		SELECT
			s.id AS seriesId,
			s.title AS seriesTitle,
			s.numBooks AS totalBooks,
			COUNT(DISTINCT rbs.bookId) AS readCount
		FROM series s
		JOIN bookseries rbs ON rbs.seriesId = s.id
		JOIN user_books rub ON rub.bookId = rbs.bookId AND rub.userId = ${userId}
			AND ${statusKeyIn(sql`rub.statusId`, ['READ'])}
		WHERE EXISTS (
			SELECT 1 FROM bookseries bs2
			JOIN books b2 ON b2.id = bs2.bookId
			LEFT JOIN user_books vub ON vub.bookId = b2.id AND vub.userId = ${userId}
			WHERE bs2.seriesId = s.id AND ${stillToReadBy()} AND ${reachable(userId, 'b2')}
		)
		GROUP BY s.id
		ORDER BY s.id
		LIMIT 5
	`);

	for (const sp of seriesProgress) {
		// The books still to read in this series, in its own order (unnumbered last)
		const unreadBooks = await db
			.select({
				id: books.id,
				title: books.title,
				coverImageUrl: books.coverImageUrl,
				bookNum: bookSeries.bookNum,
				authorName: primaryAuthor('name')
			})
			.from(books)
			.innerJoin(bookSeries, and(eq(bookSeries.bookId, books.id), eq(bookSeries.seriesId, sp.seriesId)))
			.leftJoin(vub, viewerJoin(userId))
			.where(and(stillToReadBy(), reachable(userId)))
			.orderBy(sql`${bookSeries.bookNum} ASC NULLS LAST`, books.title)
			.limit(3);

		if (unreadBooks.length > 0) {
			// The total only while it is still ahead: an extra book (a #0 prequel, a #2.5 novella) would
			// otherwise read "3/3" or "4/3"
			const progress =
				sp.totalBooks != null && sp.readCount < sp.totalBooks
					? `${sp.readCount}/${sp.totalBooks} read`
					: `${sp.readCount} read`;
			recommendations.push({
				type: 'series',
				title: 'Continue Your Series',
				subtitle: `${sp.seriesTitle} (${progress})`,
				books: unreadBooks.map((b) => ({
					id: b.id,
					title: b.title,
					coverImageUrl: b.coverImageUrl,
					authorName: b.authorName,
					bookNum: b.bookNum
				}))
			});
		}
	}

	// 2. More from authors you love: primary authors of the viewer's finished books rated above 3
	const topAuthors = await db
		.select({
			authorId: authors.id,
			authorName: authors.name,
			avgRating: sql<number>`AVG(${vub.rating})`
		})
		.from(books)
		.innerJoin(vub, viewerJoin(userId))
		.innerJoin(authors, sql`${authors.id} = ${primaryAuthor('id')}`)
		.where(and(statusKeyIn(vub.statusId, ['READ']), gt(vub.rating, 3)))
		.groupBy(authors.id)
		.orderBy(desc(sql`AVG(${vub.rating})`))
		.limit(5);

	for (const author of topAuthors) {
		const unreadBooks = await db
			.select({
				id: books.id,
				title: books.title,
				coverImageUrl: books.coverImageUrl,
				seriesTitle: primarySeries('s.title'),
				bookNum: primarySeries('bs.bookNum')
			})
			.from(books)
			.leftJoin(vub, viewerJoin(userId))
			.where(and(sql`${primaryAuthor('id')} = ${author.authorId}`, stillToReadBy(), reachable(userId)))
			.limit(4);

		if (unreadBooks.length > 0) {
			recommendations.push({
				type: 'author',
				title: 'More From Authors You Love',
				subtitle: author.authorName || 'Unknown Author',
				books: unreadBooks.map((b) => ({
					id: b.id,
					title: b.title,
					coverImageUrl: b.coverImageUrl,
					authorName: author.authorName,
					seriesTitle: b.seriesTitle,
					bookNum: b.bookNum
				}))
			});
		}
	}

	// 3. More in genres you enjoy - find unread books in genres you've read a lot
	const topGenres = await db
		.select({
			genreId: genres.id,
			genreName: genres.name,
			bookCount: sql<number>`COUNT(*)`
		})
		.from(books)
		.innerJoin(vub, viewerJoin(userId))
		.innerJoin(genres, eq(books.genreId, genres.id))
		.where(statusKeyIn(vub.statusId, ['READ']))
		.groupBy(genres.id)
		.orderBy(desc(sql`COUNT(*)`))
		.limit(3);

	for (const genre of topGenres) {
		const unreadBooks = await db
			.select({
				id: books.id,
				title: books.title,
				coverImageUrl: books.coverImageUrl,
				authorName: primaryAuthor('name'),
				seriesTitle: primarySeries('s.title')
			})
			.from(books)
			.leftJoin(vub, viewerJoin(userId))
			.where(and(eq(books.genreId, genre.genreId), stillToReadBy(), reachable(userId)))
			.orderBy(desc(books.providerRating))
			.limit(4);

		if (unreadBooks.length > 0) {
			recommendations.push({
				type: 'genre',
				title: 'More In Genres You Enjoy',
				subtitle: genre.genreName || 'Unknown Genre',
				books: unreadBooks.map((b) => ({
					id: b.id,
					title: b.title,
					coverImageUrl: b.coverImageUrl,
					authorName: b.authorName,
					seriesTitle: b.seriesTitle
				}))
			});
		}
	}

	return recommendations;
}

/**
 * "You might also like" on the book page: reachable books sharing the genre or tags, ranked by
 * 3 for the genre plus 2 per shared tag, still-to-read before Read/DNF. Series mates and books by
 * the same authors are left out: the page lists those in strips of their own (nextReadsService).
 */
export async function getSimilarBooks(bookId: number, limit: number = 8, userId: number): Promise<StripBook[]> {
	const [source] = await db.select({ genreId: books.genreId }).from(books).where(eq(books.id, bookId)).limit(1);
	if (!source) return [];

	const tagIds = (await db.select({ tagId: bookTags.tagId }).from(bookTags).where(eq(bookTags.bookId, bookId))).map((t) => t.tagId);
	if (source.genreId === null && tagIds.length === 0) return [];

	const idList = (ids: number[]) => (ids.length > 0 ? sql.join(ids.map((id) => sql`${id}`), sql`, `) : sql`-1`);
	const sameGenre = source.genreId === null ? sql`0` : sql`(b.genreId = ${source.genreId})`;
	const sharedTags = sql`(SELECT COUNT(*) FROM booktags xt WHERE xt.bookId = b.id AND xt.tagId IN (${idList(tagIds)}))`;
	// Authors and series come from the junction tables only: books.authorId and books.seriesId are legacy
	const sharesSeries = sql`EXISTS (SELECT 1 FROM bookseries xs JOIN bookseries ys ON ys.seriesId = xs.seriesId WHERE xs.bookId = b.id AND ys.bookId = ${bookId})`;
	const sharesAuthor = sql`EXISTS (SELECT 1 FROM bookauthors xa JOIN bookauthors ya ON ya.authorId = xa.authorId WHERE xa.bookId = b.id AND ya.bookId = ${bookId})`;
	const done = statusKeyIn(sql`vub.statusId`, ['READ', 'DNF']);

	const rows = await db.all<{
		id: number;
		title: string;
		coverImageUrl: string | null;
		authorName: string | null;
		statusId: number | null;
		statusName: string | null;
		statusColor: string | null;
		statusIcon: string | null;
		isDone: number;
	}>(sql`
		SELECT
			b.id,
			b.title,
			b.coverImageUrl,
			${primaryAuthor('name', 'b')} as authorName,
			st.id as statusId,
			st.name as statusName,
			st.color as statusColor,
			st.icon as statusIcon,
			CASE WHEN ${done} THEN 1 ELSE 0 END as isDone
		FROM books b
		LEFT JOIN user_books vub ON vub.bookId = b.id AND vub.userId = ${userId}
		LEFT JOIN statuses st ON st.id = vub.statusId
		WHERE b.id != ${bookId}
		AND ${reachable(userId, 'b')}
		AND (${sameGenre} OR ${sharedTags} > 0)
		AND NOT ${sharesSeries}
		AND NOT ${sharesAuthor}
		ORDER BY isDone ASC, (CASE WHEN ${sameGenre} THEN 3 ELSE 0 END + 2 * ${sharedTags}) DESC, b.title COLLATE NOCASE
		LIMIT ${limit}
	`);

	return rows.map((r) => ({
		id: r.id,
		title: r.title,
		coverImageUrl: r.coverImageUrl,
		authorName: r.authorName,
		status: r.statusId === null || r.statusName === null ? null : { id: r.statusId, name: r.statusName, color: r.statusColor, icon: r.statusIcon },
		isDone: r.isDone === 1
	}));
}

/**
 * Add a recommended book to the viewer's own library as a wishlist item
 */
export async function addRecommendationToLibrary(data: {
	title: string;
	author: string;
	genre?: string;
}, userId: number): Promise<{ success: boolean; bookId?: number; error?: string }> {
	try {
		// Check if book already exists among the books the viewer can reach
		const existing = await db
			.select({ id: books.id })
			.from(books)
			.where(and(sql`LOWER(${books.title}) = LOWER(${data.title})`, reachable(userId)))
			.limit(1);

		if (existing.length > 0) {
			return { success: false, error: 'Book already in library', bookId: existing[0].id };
		}

		// Find or create author
		let authorId: number | null = null;
		if (data.author) {
			const existingAuthor = await db
				.select({ id: authors.id })
				.from(authors)
				.where(sql`LOWER(${authors.name}) = LOWER(${data.author})`)
				.limit(1);

			if (existingAuthor.length > 0) {
				authorId = existingAuthor[0].id;
			} else {
				const [newAuthor] = await db
					.insert(authors)
					.values({
						name: data.author,
						createdAt: new Date().toISOString(),
						updatedAt: new Date().toISOString()
					})
					.returning({ id: authors.id });
				authorId = newAuthor.id;
			}
		}

		// Find genre if provided
		let genreId: number | null = null;
		if (data.genre) {
			const existingGenre = await db
				.select({ id: genres.id })
				.from(genres)
				.where(sql`LOWER(${genres.name}) = LOWER(${data.genre})`)
				.limit(1);
			genreId = existingGenre[0]?.id || null;
		}

		const statusId = await getRecommendationStatusId();

		// Create the book in the user's own library; the status is their own reading record
		const [newBook] = await db
			.insert(books)
			.values({
				title: data.title,
				authorId,
				genreId,
				libraryType: 'personal',
				ownerId: userId,
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString()
			})
			.returning({ id: books.id });
		await writePersonal(userId, newBook.id, { statusId });

		// Link author via junction table
		if (authorId) {
			const now = new Date().toISOString();
			await db.insert(bookAuthors).values({
				bookId: newBook.id,
				authorId,
				isPrimary: true,
				displayOrder: 0,
				createdAt: now,
				updatedAt: now
			});
		}

		log.info('Added recommendation to library', { title: data.title, bookId: newBook.id });
		return { success: true, bookId: newBook.id };
	} catch (error) {
		log.error('Failed to add recommendation to library', { error });
		return { success: false, error: 'Failed to add book to library' };
	}
}
