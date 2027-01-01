import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { deleteBook } from '#lib/server/services/bookService.ts';
import { deleteDecision, partitionBooks } from '#lib/server/services/libraryShareService.ts';
import { removeBookFromUserLibrary } from '#lib/server/services/userBookService.ts';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}

	const body = await request.json();
	const { bookIds } = body;

	if (!Array.isArray(bookIds) || bookIds.length === 0) {
		throw error(400, 'bookIds must be a non-empty array');
	}

	// Per book, as the single DELETE decides: public books are deleted by the catalog managers and
	// removed from the caller's own library for anyone else holding them; a personal book needs
	// ownership or a full share. Everything else, another member's personal book included whatever
	// the caller's role, is skipped and reported, its files left on disk
	const user = locals.user;
	const decisions = new Map<number, 'delete' | 'remove' | 'deny'>();
	const { allowed, skipped } = await partitionBooks(bookIds, async (book) => {
		const d = await deleteDecision(user, book);
		decisions.set(book.id, d);
		return d !== 'deny';
	});
	const removed = allowed.filter((id) => decisions.get(id) === 'remove');
	const toDelete = allowed.filter((id) => decisions.get(id) === 'delete');

	for (const id of removed) await removeBookFromUserLibrary(user.id, id);

	const removedNote = removed.length > 0 ? `; ${removed.length} public book(s) removed from your library` : '';
	const skippedNote = skipped.length > 0 ? `; ${skipped.length} skipped (no permission or not found)` : '';
	const report = {
		success: true,
		deleted: toDelete.length,
		removed,
		skipped,
		message: `Deleted ${toDelete.length} book(s)${removedNote}${skippedNote}`
	};
	if (toDelete.length === 0) return json(report);

	// The same delete as a single book: related rows, Audiobookshelf tombstone, series status and
	// the files no other book uses (before, files were matched by name only and Audiobookshelf
	// items came back on the next sync)
	for (const id of toDelete) await deleteBook(id);

	return json(report);
};
