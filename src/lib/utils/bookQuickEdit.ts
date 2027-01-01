import { invalidateAll } from '$app/navigation';
import { toasts } from '#lib/stores/toast.ts';
import { t } from '#lib/i18n/index.ts';
import { finishDateFor } from '#lib/stores/finishDate.ts';
import type { BookSeriesEntry } from '#lib/utils/bookSeriesEdit.ts';

/** The book fields the grid overlay and the list rows change in place, with the value each takes */
export type QuickEditValues = {
	rating: number | null;
	statusId: number | null;
	formatId: number | null;
	genreId: number | null;
	/** The whole series list, primary first */
	series: BookSeriesEntry[];
};
export type QuickEditField = keyof QuickEditValues;
export type QuickEditFn = <F extends QuickEditField>(bookId: number, field: F, value: QuickEditValues[F]) => Promise<void>;

const FIELD_LABELS = {
	rating: 'books.fieldRating',
	statusId: 'books.fieldStatus',
	formatId: 'books.fieldFormat',
	genreId: 'books.fieldGenre',
	series: 'books.fieldSeries'
} as const;

/**
 * Save one field of a book from a list or grid, toast the outcome, and resolve once the page data
 * has reloaded, so the caller can show its own pending value until then
 */
export const quickEditBook: QuickEditFn = async (bookId, field, value) => {
	const label = t(FIELD_LABELS[field]);
	// Done asks when the book was finished; cancelling leaves the status as it was
	const finish = field === 'statusId' ? await finishDateFor(value as number | null) : {};
	if (!finish) return;
	try {
		const res = await fetch(`/api/books/${bookId}`, {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ [field]: value, ...finish })
		});
		if (res.ok) {
			toasts.success(t('books.fieldUpdated', { field: label }));
			await invalidateAll();
			return;
		}
		let message: string | null = null;
		try {
			message = ((await res.json()) as { message?: string } | null)?.message ?? null;
		} catch {
			// non-JSON error body
		}
		toasts.error(message || t('books.fieldUpdateFailedHttp', { field: label, status: res.status }));
	} catch {
		toasts.error(t('books.fieldUpdateFailed', { field: label }));
	}
};
