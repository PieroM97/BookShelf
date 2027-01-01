/**
 * Recommendation Service
 * AI-powered and rule-based book recommendations
 */

import { db } from '#lib/server/db/index.ts';
import { books, authors, series, genres, bookAuthors, bookSeries, settings } from '#lib/server/db/schema.ts';
import { eq, ne, desc, sql, and, isNull, isNotNull, notInArray, inArray, gt, type SQL, type AnyColumn } from 'drizzle-orm';
import { createLogger } from './loggerService';
import { getStatusByKey } from './statusService';
import { viewerBooks as vub, writePersonal } from './personalState';
import { reachableBookCond } from './libraryShareService';
import { primaryJunctionOrder } from './bookService';

/**
 * Everything here is one viewer's: taste comes from their own user_books rows (status, rating),
 * candidates are books they can reach (ownerless, public, their own, shared with them, or in their library). No
 * other member's rating or reading ever shapes a list or reaches an AI prompt.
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

export interface AIRecommendation {
	title: string;
	author: string;
	reason: string;
	inLibrary?: boolean;
	bookId?: number;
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
 * Get AI recommendation settings
 */
export async function getAISettings(): Promise<{
	enabled: boolean;
	apiKey: string | null;
	model: string;
}> {
	const keys = ['recommendations.ai.enabled', 'recommendations.ai.apiKey', 'recommendations.ai.model'];
	const result = await db.select().from(settings).where(inArray(settings.key, keys));

	const settingsMap = new Map(result.map((s) => [s.key, s.value]));

	return {
		enabled: settingsMap.get('recommendations.ai.enabled') === 'true',
		apiKey: settingsMap.get('recommendations.ai.apiKey') || null,
		model: settingsMap.get('recommendations.ai.model') || 'gpt-4o-mini'
	};
}

/**
 * Save AI settings
 */
export async function saveAISettings(data: {
	enabled?: boolean;
	apiKey?: string;
	model?: string;
}): Promise<void> {
	const now = new Date().toISOString();

	if (data.enabled !== undefined) {
		await db
			.insert(settings)
			.values({
				key: 'recommendations.ai.enabled',
				value: data.enabled ? 'true' : 'false',
				type: 'boolean',
				category: 'recommendations',
				label: 'Enable AI Recommendations',
				createdAt: now,
				updatedAt: now
			})
			.onConflictDoUpdate({
				target: settings.key,
				set: { value: data.enabled ? 'true' : 'false', updatedAt: now }
			});
	}

	if (data.apiKey !== undefined) {
		await db
			.insert(settings)
			.values({
				key: 'recommendations.ai.apiKey',
				value: data.apiKey,
				type: 'string',
				category: 'recommendations',
				label: 'OpenAI API Key',
				isSystem: true,
				createdAt: now,
				updatedAt: now
			})
			.onConflictDoUpdate({
				target: settings.key,
				set: { value: data.apiKey, updatedAt: now }
			});
	}

	if (data.model !== undefined) {
		await db
			.insert(settings)
			.values({
				key: 'recommendations.ai.model',
				value: data.model,
				type: 'string',
				category: 'recommendations',
				label: 'AI Model',
				createdAt: now,
				updatedAt: now
			})
			.onConflictDoUpdate({
				target: settings.key,
				set: { value: data.model, updatedAt: now }
			});
	}
}

/**
 * Test OpenAI API connection
 */
export async function testAIConnection(apiKey: string): Promise<{ success: boolean; error?: string }> {
	try {
		const response = await fetch('https://api.openai.com/v1/chat/completions', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${apiKey}`
			},
			body: JSON.stringify({
				model: 'gpt-4o-mini',
				messages: [{ role: 'user', content: 'Say "OK" if you can read this.' }],
				max_tokens: 10
			})
		});

		if (!response.ok) {
			const error = await response.json();
			return { success: false, error: error.error?.message || 'API request failed' };
		}

		return { success: true };
	} catch (error) {
		return { success: false, error: error instanceof Error ? error.message : 'Connection failed' };
	}
}

/**
 * Get top rated books for AI context
 */
async function getTopRatedBooks(userId: number, limit: number = 20) {
	const result = await db
		.select({
			id: books.id,
			title: books.title,
			rating: vub.rating,
			authorName: primaryAuthor('name'),
			genreName: genres.name
		})
		.from(books)
		.innerJoin(vub, viewerJoin(userId))
		.leftJoin(genres, eq(books.genreId, genres.id))
		.where(statusKeyIn(vub.statusId, ['READ']))
		.orderBy(desc(vub.rating), desc(vub.completedDate))
		.limit(limit);

	return result;
}

/**
 * Get AI-powered recommendations
 */
export async function getAIRecommendations(
	userId: number,
	limit: number = 10
): Promise<{ recommendations: AIRecommendation[]; model: string; basedOnBooks: number } | { error: string }> {
	const aiSettings = await getAISettings();

	if (!aiSettings.enabled) {
		return { error: 'AI recommendations are disabled' };
	}

	if (!aiSettings.apiKey) {
		return { error: 'OpenAI API key not configured' };
	}

	// Get user's top rated books for context
	const topBooks = await getTopRatedBooks(userId, 20);

	if (topBooks.length < 3) {
		return { error: 'Need at least 3 read books for AI recommendations' };
	}

	// Build context for the prompt
	const bookContext = topBooks
		.map((b) => {
			const parts = [`"${b.title}" by ${b.authorName || 'Unknown'}`];
			if (b.genreName) parts.push(`(${b.genreName})`);
			if (b.rating) parts.push(`- ${b.rating}/5 stars`);
			return parts.join(' ');
		})
		.join('\n- ');

	const prompt = `Based on these books I've enjoyed reading (sorted by rating and recency):
- ${bookContext}

Please recommend ${limit} books I might enjoy that are NOT already in the list above. For each recommendation, provide:
1. Title (exact, searchable title)
2. Author name
3. A brief reason why I might like it based on my reading history

Format your response as a JSON array with objects containing: title, author, reason

Example format:
[{"title": "Book Title", "author": "Author Name", "reason": "Short reason..."}]`;

	try {
		const response = await fetch('https://api.openai.com/v1/chat/completions', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${aiSettings.apiKey}`
			},
			body: JSON.stringify({
				model: aiSettings.model,
				messages: [
					{
						role: 'system',
						content:
							'You are a helpful book recommendation assistant. Always respond with valid JSON arrays only, no extra text.'
					},
					{ role: 'user', content: prompt }
				],
				temperature: 0.7,
				max_tokens: 2000
			})
		});

		if (!response.ok) {
			const error = await response.json();
			log.error('OpenAI API error', error);
			return { error: error.error?.message || 'Failed to get recommendations' };
		}

		const data = await response.json();
		const content = data.choices[0]?.message?.content || '[]';

		// Parse JSON response (handle potential extra text)
		let recommendations: AIRecommendation[];
		try {
			// Try direct parse first
			recommendations = JSON.parse(content);
		} catch {
			// Try to extract JSON from response
			const jsonMatch = content.match(/\[[\s\S]*\]/);
			if (jsonMatch) {
				recommendations = JSON.parse(jsonMatch[0]);
			} else {
				log.error('Failed to parse AI response', { content });
				return { error: 'Failed to parse AI response' };
			}
		}

		// Check if recommended books exist in library (a title match only among books the viewer could Add)
		const enrichedRecommendations = await Promise.all(
			recommendations.map(async (rec) => {
				const existingBook = await db
					.select({ id: books.id })
					.from(books)
					.where(and(sql`LOWER(${books.title}) = LOWER(${rec.title})`, reachable(userId)))
					.limit(1);

				return {
					...rec,
					inLibrary: existingBook.length > 0,
					bookId: existingBook[0]?.id
				};
			})
		);

		return {
			recommendations: enrichedRecommendations,
			model: aiSettings.model,
			basedOnBooks: topBooks.length
		};
	} catch (error) {
		log.error('AI recommendation error', { error });
		return { error: error instanceof Error ? error.message : 'Failed to get recommendations' };
	}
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
			const progress = sp.totalBooks != null ? `${sp.readCount}/${sp.totalBooks} read` : `${sp.readCount} read`;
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
 * Get books similar to a specific book
 * Based on shared authors, series, genres, and tags
 */
export async function getSimilarBooks(bookId: number, limit: number = 8, userId: number): Promise<{
	id: number;
	title: string;
	coverImageUrl: string | null;
	authorName: string | null;
	rating: number | null;
}[]> {
	// Get the source book's metadata
	const sourceBook = await db
		.select({
			id: books.id,
			authorId: books.authorId,
			seriesId: books.seriesId,
			genreId: books.genreId
		})
		.from(books)
		.where(eq(books.id, bookId))
		.limit(1);

	if (sourceBook.length === 0) {
		return [];
	}

	const source = sourceBook[0];

	// Get all authors for this book (from junction table)
	const bookAuthorIds = await db
		.select({ authorId: bookAuthors.authorId })
		.from(bookAuthors)
		.where(eq(bookAuthors.bookId, bookId));

	const authorIds = bookAuthorIds.map(ba => ba.authorId).filter((id): id is number => id !== null);
	if (source.authorId && !authorIds.includes(source.authorId)) {
		authorIds.push(source.authorId);
	}

	// Get all series for this book (from junction table)
	const bookSeriesIds = await db
		.select({ seriesId: bookSeries.seriesId })
		.from(bookSeries)
		.where(eq(bookSeries.bookId, bookId));

	const seriesIds = bookSeriesIds.map(bs => bs.seriesId).filter((id): id is number => id !== null);
	if (source.seriesId && !seriesIds.includes(source.seriesId)) {
		seriesIds.push(source.seriesId);
	}

	// Build a score-based query for similar books
	// Priority: Same series > Same author > Same genre
	const similarBooks = await db.all<{
		id: number;
		title: string;
		coverImageUrl: string | null;
		authorName: string | null;
		rating: number | null;
		relevanceScore: number;
	}>(sql`
		SELECT DISTINCT
			b.id,
			b.title,
			b.coverImageUrl,
			a.name as authorName,
			vub.rating,
			(
				CASE WHEN b.seriesId IN (${seriesIds.length > 0 ? sql.join(seriesIds.map(id => sql`${id}`), sql`, `) : sql`-1`}) THEN 10 ELSE 0 END +
				CASE WHEN b.authorId IN (${authorIds.length > 0 ? sql.join(authorIds.map(id => sql`${id}`), sql`, `) : sql`-1`}) THEN 5 ELSE 0 END +
				CASE WHEN b.genreId = ${source.genreId} AND ${source.genreId} IS NOT NULL THEN 3 ELSE 0 END +
				CASE WHEN vub.rating >= 4 THEN 2 ELSE 0 END
			) as relevanceScore
		FROM books b
		LEFT JOIN authors a ON b.authorId = a.id
		LEFT JOIN user_books vub ON vub.bookId = b.id AND vub.userId = ${userId}
		WHERE b.id != ${bookId}
		AND ${reachable(userId, 'b')}
		AND (
			b.seriesId IN (${seriesIds.length > 0 ? sql.join(seriesIds.map(id => sql`${id}`), sql`, `) : sql`-1`})
			OR b.authorId IN (${authorIds.length > 0 ? sql.join(authorIds.map(id => sql`${id}`), sql`, `) : sql`-1`})
			OR (b.genreId = ${source.genreId} AND ${source.genreId} IS NOT NULL)
		)
		ORDER BY relevanceScore DESC, vub.rating DESC NULLS LAST
		LIMIT ${limit}
	`);

	return similarBooks.map(b => ({
		id: b.id,
		title: b.title,
		coverImageUrl: b.coverImageUrl,
		authorName: b.authorName,
		rating: b.rating
	}));
}

/**
 * Get AI recommendations based on a specific book
 */
export async function getAIRecommendationsForBook(
	bookId: number,
	userId: number,
	limit: number = 5
): Promise<{ recommendations: AIRecommendation[]; model: string } | { error: string }> {
	const aiSettings = await getAISettings();

	if (!aiSettings.enabled) {
		return { error: 'AI recommendations are disabled. Enable them in Admin Settings.' };
	}

	if (!aiSettings.apiKey) {
		return { error: 'OpenAI API key not configured. Set it in Admin Settings.' };
	}

	// Get the book with all its details
	const bookResult = await db
		.select({
			id: books.id,
			title: books.title,
			authorName: authors.name,
			seriesTitle: series.title,
			bookNum: books.bookNum,
			genreName: genres.name,
			summary: books.summary,
			rating: vub.rating
		})
		.from(books)
		.leftJoin(vub, viewerJoin(userId))
		.leftJoin(authors, eq(books.authorId, authors.id))
		.leftJoin(series, eq(books.seriesId, series.id))
		.leftJoin(genres, eq(books.genreId, genres.id))
		.where(eq(books.id, bookId))
		.limit(1);

	if (bookResult.length === 0) {
		return { error: 'Book not found' };
	}

	const book = bookResult[0];

	// Get all authors for this book
	const bookAuthorRows = await db
		.select({ name: authors.name, role: bookAuthors.role })
		.from(bookAuthors)
		.innerJoin(authors, eq(bookAuthors.authorId, authors.id))
		.where(eq(bookAuthors.bookId, bookId));

	const authorNames = bookAuthorRows.length > 0
		? bookAuthorRows.map(a => a.name).join(', ')
		: book.authorName || 'Unknown Author';

	// Get all series for this book
	const bookSeriesRows = await db
		.select({ title: series.title, bookNum: bookSeries.bookNum })
		.from(bookSeries)
		.innerJoin(series, eq(bookSeries.seriesId, series.id))
		.where(eq(bookSeries.bookId, bookId));

	const seriesInfo = bookSeriesRows.length > 0
		? bookSeriesRows.map(s => `${s.title}${s.bookNum ? ` #${s.bookNum}` : ''}`).join(', ')
		: book.seriesTitle
			? `${book.seriesTitle}${book.bookNum ? ` #${book.bookNum}` : ''}`
			: null;

	// Build context for the prompt
	let bookContext = `"${book.title}" by ${authorNames}`;
	if (seriesInfo) bookContext += `\nSeries: ${seriesInfo}`;
	if (book.genreName) bookContext += `\nGenre: ${book.genreName}`;
	if (book.summary) {
		// Truncate summary to avoid token limits
		const shortSummary = book.summary.length > 500
			? book.summary.substring(0, 500) + '...'
			: book.summary;
		bookContext += `\nSummary: ${shortSummary}`;
	}

	const prompt = `I just finished reading this book:

${bookContext}

Please recommend ${limit} similar books I might enjoy. Consider:
- The author's writing style and other works
- The series if applicable (similar series in the genre)
- The themes, tone, and genre
- Books that fans of this book typically enjoy

For each recommendation, provide:
1. Title (exact, searchable title)
2. Author name
3. A brief reason why someone who liked the book above would enjoy this one

Format your response as a JSON array with objects containing: title, author, reason

Example format:
[{"title": "Book Title", "author": "Author Name", "reason": "Short reason..."}]`;

	try {
		const response = await fetch('https://api.openai.com/v1/chat/completions', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${aiSettings.apiKey}`
			},
			body: JSON.stringify({
				model: aiSettings.model,
				messages: [
					{
						role: 'system',
						content:
							'You are a knowledgeable book recommendation assistant. Always respond with valid JSON arrays only, no extra text. Recommend well-known, real books that are actually similar to the given book.'
					},
					{ role: 'user', content: prompt }
				],
				temperature: 0.7,
				max_tokens: 1500
			})
		});

		if (!response.ok) {
			const error = await response.json();
			log.error('OpenAI API error for book recommendation', error);
			return { error: error.error?.message || 'Failed to get recommendations' };
		}

		const data = await response.json();
		const content = data.choices[0]?.message?.content || '[]';

		// Parse JSON response
		let recommendations: AIRecommendation[];
		try {
			recommendations = JSON.parse(content);
		} catch {
			const jsonMatch = content.match(/\[[\s\S]*\]/);
			if (jsonMatch) {
				recommendations = JSON.parse(jsonMatch[0]);
			} else {
				log.error('Failed to parse AI response for book', { content });
				return { error: 'Failed to parse AI response' };
			}
		}

		// Check if recommended books exist in library (a title match only among books the viewer could Add)
		const enrichedRecommendations = await Promise.all(
			recommendations.map(async (rec) => {
				const existingBook = await db
					.select({ id: books.id })
					.from(books)
					.where(and(sql`LOWER(${books.title}) = LOWER(${rec.title})`, reachable(userId)))
					.limit(1);

				return {
					...rec,
					inLibrary: existingBook.length > 0,
					bookId: existingBook[0]?.id
				};
			})
		);

		return {
			recommendations: enrichedRecommendations,
			model: aiSettings.model
		};
	} catch (error) {
		log.error('AI book recommendation error', { error, bookId });
		return { error: error instanceof Error ? error.message : 'Failed to get recommendations' };
	}
}

/**
 * Add AI recommendation to library as wishlist item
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

		log.info('Added AI recommendation to library', { title: data.title, bookId: newBook.id });
		return { success: true, bookId: newBook.id };
	} catch (error) {
		log.error('Failed to add recommendation to library', { error });
		return { success: false, error: 'Failed to add book to library' };
	}
}
