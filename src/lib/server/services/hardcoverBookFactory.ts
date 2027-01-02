/**
 * Hardcover library sync: a BookShelf book for a Hardcover book the user has and BookShelf lacks.
 * A personal book owned by the user, in their library with no status; the run then sets the status,
 * rating and dates through the usual paths.
 */

import { createBook } from './bookService';
import { findOrCreateAuthorByName } from './authorService';
import { findOrCreateSeriesByTitle } from './seriesService';
import { downloadCoverImage } from './coverService';
import { createLogger } from './loggerService';
import type { HcBookDetails } from './hardcoverLibrary';

const log = createLogger('hardcover-sync');

export async function createBookFromHardcover(
	userId: number,
	hc: HcBookDetails,
	deps: { downloadCover?: (url: string) => Promise<string | null> } = {}
): Promise<number> {
	const authorIds: number[] = [];
	for (const name of hc.authors) {
		const id = await findOrCreateAuthorByName(name);
		if (id !== null && !authorIds.includes(id)) authorIds.push(id);
	}

	let coverImageUrl: string | null = null;
	if (hc.coverUrl) {
		try {
			coverImageUrl = await (deps.downloadCover ?? downloadCoverImage)(hc.coverUrl);
		} catch (e) {
			log.warn('Hardcover cover download failed', { hcBookId: hc.hcBookId, error: e instanceof Error ? e.message : String(e) });
		}
	}

	const book = await createBook({
		title: hc.title,
		isbn13: hc.isbn13,
		isbn10: hc.isbn10,
		asin: hc.asin,
		summary: hc.description || null,
		publishYear: hc.year,
		pageCount: hc.pages,
		coverImageUrl,
		originalCoverUrl: hc.coverUrl,
		authors: authorIds.map((id, i) => ({ id, role: 'Author', isPrimary: i === 0 })),
		series: hc.series ? [{ id: await findOrCreateSeriesByTitle(hc.series.name), bookNum: hc.series.position ?? undefined }] : [],
		ownerId: userId,
		libraryType: 'personal',
		statusId: null
	});
	return book.id;
}
