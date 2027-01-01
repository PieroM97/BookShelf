import { writable } from 'svelte/store';
import { page } from '$app/state';

/**
 * "When did you finish it?": moving a book to Done asks for the day, or only the year, instead of
 * letting the server stamp today. The root layout shows the dialog for the open request.
 */
export interface FinishDateRequest {
	/** The book's title, when the caller knows it */
	title?: string;
	/** The answer: a YYYY-MM-DD date or a YYYY year, or null when the user cancels */
	resolve: (value: string | null) => void;
}

export const finishDateRequest = writable<FinishDateRequest | null>(null);

/** The Done status (key READ), from the statuses the root layout loads for the sidebar */
export function readStatusId(): number | null {
	const sidebar = page.data.sidebar as { statuses?: { id: number; key: string | null }[] } | undefined;
	return sidebar?.statuses?.find((s) => s.key === 'READ')?.id ?? null;
}

/** Ask when a book was finished: a date or a year, or null when the user cancels */
export function askFinishDate(title?: string): Promise<string | null> {
	return new Promise((resolve) => {
		finishDateRequest.update((open) => {
			// A new question replaces one left open, which counts as cancelled
			open?.resolve(null);
			return { title, resolve };
		});
	});
}

/** Close the dialog with its answer */
export function answerFinishDate(request: FinishDateRequest, value: string | null): void {
	finishDateRequest.update((open) => (open === request ? null : open));
	request.resolve(value);
}

/**
 * What a status change sends besides statusId: nothing for any status but Done; for Done the
 * finish date once the user has answered, or null when they cancelled and nothing should change
 */
export async function finishDateFor(statusId: number | null, title?: string): Promise<{ completedDate?: string } | null> {
	if (statusId === null || statusId !== readStatusId()) return {};
	const completedDate = await askFinishDate(title);
	return completedDate === null ? null : { completedDate };
}
