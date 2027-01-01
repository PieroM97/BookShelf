import { invalidateAll } from '$app/navigation';
import { toasts } from '#lib/stores/toast.ts';
import { t } from '#lib/i18n/index.ts';

/** The book fields the grid overlay and the list rows change in place */
export type QuickEditField = 'rating' | 'statusId' | 'formatId' | 'genreId';

const FIELD_LABELS = {
	rating: 'books.fieldRating',
	statusId: 'books.fieldStatus',
	formatId: 'books.fieldFormat',
	genreId: 'books.fieldGenre'
} as const;

/**
 * Save one field of a book from a list or grid, toast the outcome, and resolve once the page data
 * has reloaded, so the caller can show its own pending value until then
 */
export async function quickEditBook(bookId: number, field: QuickEditField, value: number | null): Promise<void> {
	const label = t(FIELD_LABELS[field]);
	try {
		const res = await fetch(`/api/books/${bookId}`, {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ [field]: value })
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
}
