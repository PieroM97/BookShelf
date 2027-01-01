/**
 * Replacing a book cover from the clipboard: an image copied from anywhere, or a link to one
 */

export type PastedCover =
	| { kind: 'image'; file: File; sourceUrl: string | null }
	| { kind: 'url'; url: string };

export interface StoredCover {
	coverPath: string;
	sourceUrl: string | null;
}

function httpUrl(value: string | null | undefined): string | null {
	const text = value?.trim();
	if (!text || /\s/.test(text)) return null;
	try {
		const url = new URL(text);
		return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
	} catch {
		return null;
	}
}

// "Copy image" in a browser also puts an <img> tag on the clipboard: its address is the image's source
function imageSourceFromHtml(html: string): string | null {
	if (!html) return null;
	const img = new DOMParser().parseFromString(html, 'text/html').querySelector('img');
	return httpUrl(img?.getAttribute('src'));
}

/**
 * What a paste holds that could become a cover, or null when it holds neither an image nor a link
 */
export function readPastedCover(clipboard: DataTransfer | null): PastedCover | null {
	if (!clipboard) return null;
	const html = clipboard.getData('text/html');

	for (const item of Array.from(clipboard.items)) {
		if (item.kind === 'file' && item.type.startsWith('image/')) {
			const file = item.getAsFile();
			if (file) return { kind: 'image', file, sourceUrl: imageSourceFromHtml(html) };
		}
	}

	const url = httpUrl(clipboard.getData('text/plain')) ?? imageSourceFromHtml(html);
	return url ? { kind: 'url', url } : null;
}

/**
 * Whether a paste is meant for the field it landed in rather than for the page
 */
export function isTextEntryTarget(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	if (target.isContentEditable) return true;
	if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
	if (target instanceof HTMLInputElement) {
		return !['button', 'checkbox', 'radio', 'range', 'color', 'file', 'submit', 'reset', 'image'].includes(target.type);
	}
	return false;
}

/** The paste shortcut as the user's keyboard labels it */
export function pasteShortcut(): string {
	if (typeof navigator === 'undefined') return 'Ctrl+V';
	return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘V' : 'Ctrl+V';
}

async function failure(res: Response, fallback: string): Promise<Error> {
	const body = await res.json().catch(() => null) as { message?: string } | null;
	return new Error(body?.message || fallback);
}

/**
 * Save the pasted image, or download the pasted link, as a cover file for the book
 */
export async function storePastedCover(cover: PastedCover, bookId: number): Promise<StoredCover> {
	if (cover.kind === 'image') {
		const form = new FormData();
		form.append('cover', cover.file);
		form.append('bookId', String(bookId));
		const res = await fetch('/api/covers/upload', { method: 'POST', body: form });
		if (!res.ok) throw await failure(res, 'Could not save the pasted image');
		const data = await res.json() as { coverPath: string };
		return { coverPath: data.coverPath, sourceUrl: cover.sourceUrl };
	}

	const res = await fetch('/api/covers/download', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ url: cover.url, bookId })
	});
	if (!res.ok) throw await failure(res, 'Could not download an image from that link');
	const data = await res.json() as { coverPath: string };
	return { coverPath: data.coverPath, sourceUrl: cover.url };
}
