/**
 * The book page's strips for choosing what to read next: the book's series (with the volumes the
 * viewer is missing, from the saved Audible list), the primary author's other books, and books
 * like it. Saved data only: nothing here calls Audible.
 */

import type { AudibleSuggestion, BookCardData, NextReads, SeriesStrip, SeriesStripItem, StripBook } from '#lib/types/index.ts';
import { getSeriesWithBooks } from './seriesService';
import { getAuthorWithBooks } from './authorService';
import { getSeriesSuggestions } from './audibleSuggestService';
import { getSimilarBooks } from './recommendationService';
import { getStatusByKey } from './statusService';

/** The series strips the page shows; a book in more series than this keeps to its first ones */
const MAX_SERIES_STRIPS = 2;
const AUTHOR_STRIP_LIMIT = 10;
const SIMILAR_LIMIT = 8;
/** Series numbers closer than this are the same volume (3 and 3.0000001 from a float column) */
const SEQ_EPSILON = 1e-6;

/**
 * Orders the library's volumes and the missing ones by number (unnumbered last, library first on a
 * tie), drops a missing volume whose number the library already holds and omnibus ranges, and
 * finds the first volume after this book that is missing or still to read.
 */
export function buildSeriesStrip(
	owned: { book: StripBook; num: number | null }[],
	missing: AudibleSuggestion[],
	currentBookId: number
): Pick<SeriesStrip, 'items' | 'nextIndex'> {
	const ownedNums = owned.map((o) => o.num).filter((n): n is number => n !== null);
	const items: SeriesStripItem[] = [
		...owned.map((o): SeriesStripItem => ({ kind: 'owned', num: o.num, book: o.book, isCurrent: o.book.id === currentBookId })),
		...missing
			.filter((m) => !m.isRange)
			.filter((m) => m.sequence === null || !ownedNums.some((n) => Math.abs(n - (m.sequence as number)) < SEQ_EPSILON))
			.map((m): SeriesStripItem => ({ kind: 'missing', num: m.sequence, suggestion: m }))
	];
	const rank = (i: SeriesStripItem) => (i.kind === 'owned' ? 0 : 1);
	items.sort((x, y) => {
		if (x.num === null || y.num === null) return x.num === y.num ? rank(x) - rank(y) : x.num === null ? 1 : -1;
		return x.num - y.num || rank(x) - rank(y);
	});

	const current = items.findIndex((i) => i.kind === 'owned' && i.isCurrent);
	let nextIndex: number | null = null;
	if (current >= 0) {
		const found = items.findIndex((i, idx) => idx > current && (i.kind === 'missing' || !i.book.isDone));
		nextIndex = found >= 0 ? found : null;
	}
	return { items, nextIndex };
}

function toStripBook(b: BookCardData, doneIds: Set<number>): StripBook {
	return {
		id: b.id,
		title: b.title,
		coverImageUrl: b.coverImageUrl ?? null,
		authorName: b.authorName ?? null,
		status: b.status ?? null,
		isDone: b.status ? doneIds.has(b.status.id) : false
	};
}

/**
 * The strips for one book and viewer. Candidates use member reach whatever the viewer's role, as
 * recommendations do: an admin's strips hold what they could Add, not every member's private copy.
 */
export async function getNextReads(
	book: { id: number; series: { id: number; title: string }[]; authors: { id: number; name: string }[] },
	userId: number
): Promise<NextReads> {
	const viewer = { id: userId, role: 'member' };
	const [read, dnf] = await Promise.all([getStatusByKey('READ'), getStatusByKey('DNF')]);
	const doneIds = new Set([read?.id, dnf?.id].filter((id): id is number => id !== undefined));

	const seriesRefs = book.series.slice(0, MAX_SERIES_STRIPS);
	const primaryAuthor = book.authors[0] ?? null;

	const [seriesData, authorData, similar] = await Promise.all([
		Promise.all(
			seriesRefs.map(async (s) => {
				const [withBooks, audible] = await Promise.all([getSeriesWithBooks(s.id, viewer), getSeriesSuggestions(s.id, userId)]);
				return { ref: s, books: withBooks?.books ?? [], missing: audible?.state === 'ready' ? audible.suggestions : [] };
			})
		),
		primaryAuthor ? getAuthorWithBooks(primaryAuthor.id, viewer) : Promise.resolve(null),
		getSimilarBooks(book.id, SIMILAR_LIMIT, userId)
	]);

	const series: SeriesStrip[] = seriesData
		.map(({ ref, books, missing }) => ({
			seriesId: ref.id,
			title: ref.title,
			...buildSeriesStrip(
				books.map((b) => ({ book: toStripBook(b, doneIds), num: b.bookNum ?? null })),
				missing,
				book.id
			)
		}))
		// A strip holding only this book offers nothing to choose
		.filter((s) => s.items.some((i) => i.kind === 'missing' || !i.isCurrent));

	const shown = new Set<number>([book.id]);
	for (const s of series) for (const i of s.items) if (i.kind === 'owned') shown.add(i.book.id);

	let author: NextReads['author'] = null;
	if (primaryAuthor && authorData) {
		const rest = authorData.books.filter((b) => !shown.has(b.id)).map((b) => toStripBook(b, doneIds));
		// Still to read first; the title order getAuthorWithBooks gives stays within each group
		const books = [...rest.filter((b) => !b.isDone), ...rest.filter((b) => b.isDone)].slice(0, AUTHOR_STRIP_LIMIT);
		if (books.length > 0) author = { id: primaryAuthor.id, name: primaryAuthor.name, books };
	}

	return { series, author, similar };
}
