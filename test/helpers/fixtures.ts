/**
 * Test data built through the app's own services, so books are stored the way
 * POST /api/books stores them (authors and series in the junction tables only).
 */
import { eq } from 'drizzle-orm';
import { db, users, authors, series, genres, statuses } from '#lib/server/db/index.ts';
import { initializeDefaultData } from '#lib/server/services/setupService.ts';
import { createBook } from '#lib/server/services/bookService.ts';
import { writePersonal } from '#lib/server/services/personalState.ts';

export type StatusKey = 'UNREAD' | 'READ' | 'CURRENT' | 'NEXT' | 'ON_HOLD' | 'DNF';

const now = () => new Date().toISOString();

/** Default statuses, genres and formats, as a fresh install has them */
export async function seedDefaults(): Promise<void> {
	const result = await initializeDefaultData();
	if (!result.success) throw new Error(`initializeDefaultData failed: ${result.error}`);
}

export async function createUser(username: string): Promise<number> {
	const [row] = await db
		.insert(users)
		.values({ username, email: `${username}@test.local`, password: 'x', role: 'member' })
		.returning({ id: users.id });
	return row.id;
}

export async function createAuthor(name: string): Promise<number> {
	const [row] = await db.insert(authors).values({ name, createdAt: now(), updatedAt: now() }).returning({ id: authors.id });
	return row.id;
}

export async function createSeries(title: string, numBooks: number | null = null): Promise<number> {
	const [row] = await db
		.insert(series)
		.values({ title, numBooks, createdAt: now(), updatedAt: now() })
		.returning({ id: series.id });
	return row.id;
}

export async function createGenre(name: string): Promise<number> {
	const [row] = await db.insert(genres).values({ name, createdAt: now(), updatedAt: now() }).returning({ id: genres.id });
	return row.id;
}

/** A book created through createBook; ownerId null makes it a public library book. The first author is the primary. */
export async function addBook(opts: {
	title: string;
	ownerId: number | null;
	authorIds?: number[];
	series?: { id: number; bookNum?: number }[];
	genreId?: number;
	isbn13?: string;
	isbn10?: string;
}): Promise<number> {
	const book = await createBook({
		title: opts.title,
		isbn13: opts.isbn13 ?? null,
		isbn10: opts.isbn10 ?? null,
		ownerId: opts.ownerId ?? undefined,
		libraryType: opts.ownerId === null ? 'public' : 'personal',
		genreId: opts.genreId ?? null,
		authors: (opts.authorIds ?? []).map((id) => ({ id })),
		series: opts.series ?? []
	});
	return book.id;
}

export async function statusIdByKey(key: StatusKey): Promise<number> {
	const [row] = await db.select({ id: statuses.id }).from(statuses).where(eq(statuses.key, key)).limit(1);
	if (!row) throw new Error(`No status with key ${key}`);
	return row.id;
}

/** The user's own reading state for a book (their user_books row) */
export async function setState(
	userId: number,
	bookId: number,
	state: { status?: StatusKey | null; rating?: number | null }
): Promise<void> {
	const statusId = state.status === undefined ? undefined : state.status === null ? null : await statusIdByKey(state.status);
	await writePersonal(userId, bookId, { statusId, rating: state.rating });
}
