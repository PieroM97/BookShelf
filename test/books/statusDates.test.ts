import { describe, it, expect, beforeAll } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db, userBooks } from '#lib/server/db/index.ts';
import { applyStatusChange } from '#lib/server/services/statusService.ts';
import { seedDefaults, createUser, addBook, statusIdByKey, type StatusKey } from '../helpers/fixtures.ts';

let userId: number;

async function datesOf(bookId: number) {
	const [row] = await db
		.select({ startReadingDate: userBooks.startReadingDate, completedDate: userBooks.completedDate })
		.from(userBooks)
		.where(and(eq(userBooks.userId, userId), eq(userBooks.bookId, bookId)))
		.limit(1);
	return row;
}

async function move(bookId: number, key: StatusKey | null, dates?: { startReadingDate?: string | null; completedDate?: string | null }) {
	const statusId = key === null ? null : await statusIdByKey(key);
	await applyStatusChange([bookId], statusId, { source: 'book_edit', userId, dates, notify: false });
}

/** A book the user has read: Done, with both dates set */
async function readBook(title: string): Promise<number> {
	const bookId = await addBook({ title, ownerId: userId });
	await move(bookId, 'READ', { startReadingDate: '2026-12-01', completedDate: '2026-12-20' });
	return bookId;
}

beforeAll(async () => {
	await seedDefaults();
	userId = await createUser('reader');
});

describe('applyStatusChange reading dates', () => {
	it('clears both dates when a read book goes back to No Status', async () => {
		const bookId = await readBook('Back to none');
		await move(bookId, null);
		expect(await datesOf(bookId)).toEqual({ startReadingDate: null, completedDate: null });
	});

	it('clears both dates when a read book goes back to Unread', async () => {
		const bookId = await readBook('Back to unread');
		await move(bookId, 'UNREAD');
		expect(await datesOf(bookId)).toEqual({ startReadingDate: null, completedDate: null });
	});

	it('clears both dates on Next', async () => {
		const bookId = await readBook('Back to next');
		await move(bookId, 'NEXT');
		expect(await datesOf(bookId)).toEqual({ startReadingDate: null, completedDate: null });
	});

	it('keeps the start date but drops the finish date on Current, On Hold and DNF', async () => {
		for (const key of ['CURRENT', 'ON_HOLD', 'DNF'] as const) {
			const bookId = await readBook(`Back to ${key}`);
			await move(bookId, key);
			expect(await datesOf(bookId)).toEqual({ startReadingDate: '2026-12-01', completedDate: null });
		}
	});

	it('keeps dates sent with the change', async () => {
		const bookId = await readBook('Explicit dates');
		await move(bookId, 'UNREAD', { startReadingDate: '2026-11-01', completedDate: '2026-11-05' });
		expect(await datesOf(bookId)).toEqual({ startReadingDate: '2026-11-01', completedDate: '2026-11-05' });
	});

	it('still keeps both dates on Done', async () => {
		const bookId = await readBook('Stays done');
		expect(await datesOf(bookId)).toEqual({ startReadingDate: '2026-12-01', completedDate: '2026-12-20' });
	});
});
