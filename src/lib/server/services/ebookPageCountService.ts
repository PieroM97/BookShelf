/**
 * Page counts read from a book's own ebook file, for books that have none (imported EPUBs carry
 * no page count, so the home page's pages read and average pages left them out).
 *
 * EPUB: the printed pages of its page list when it has one, else an estimate from the text of its
 * spine at CHARS_PER_PAGE characters a page. PDF and CBZ: their real pages.
 */
import { readFile } from 'fs/promises';
import { posix } from 'path';
import JSZip from 'jszip';
import { getEbookPath } from './ebookService';
import { getCbzMetadata } from './cbzService';
import { describeLookupError, type LookupResult } from './lookupResult';

/** Characters (spaces included) on a printed paperback page */
export const CHARS_PER_PAGE = 1800;
/** A page list shorter than this is a stub (a few anchors), not the printed pages */
const MIN_PAGE_LIST = 10;

function attr(tag: string, name: string): string | null {
	const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag);
	return m ? (m[2] ?? m[3]) : null;
}

/** A zip path from an href relative to `dir` ('' for the root): URL-decoded, fragment dropped */
function resolveHref(dir: string, href: string): string {
	const bare = href.split('#')[0];
	let decoded = bare;
	try {
		decoded = decodeURIComponent(bare);
	} catch {
		// keep it as written
	}
	return posix.normalize(posix.join(dir, decoded)).replace(/^\/+/, '');
}

async function zipText(zip: JSZip, path: string): Promise<string | null> {
	const file = zip.file(path);
	return file ? file.async('string') : null;
}

/** Entries of the EPUB 3 nav page-list or the EPUB 2 NCX pageList; 0 when there is none */
function pageListLength(doc: string): number {
	const nav = /<nav\b[^>]*epub:type\s*=\s*["'][^"']*\bpage-list\b[^"']*["'][^>]*>([\s\S]*?)<\/nav>/i.exec(doc);
	if (nav) return (nav[1].match(/<li\b/gi) ?? []).length;
	const ncx = /<pageList\b[^>]*>([\s\S]*?)<\/pageList>/i.exec(doc);
	if (ncx) return (ncx[1].match(/<pageTarget\b/gi) ?? []).length;
	return 0;
}

/** Characters of text in an XHTML document: no head, styles, scripts or markup; spaces collapsed */
function textLength(xhtml: string): number {
	return xhtml
		.replace(/<head\b[\s\S]*?<\/head>/gi, ' ')
		.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
		.replace(/<!--[\s\S]*?-->/g, ' ')
		.replace(/<[^>]*>/g, ' ')
		.replace(/&[#\w]+;/g, 'x')
		.replace(/\s+/g, ' ')
		.trim().length;
}

/** Pages of an EPUB; null when it has no page list and no text (pictures only) */
export async function pagesFromEpub(data: Buffer): Promise<number | null> {
	const zip = await JSZip.loadAsync(data);
	const container = await zipText(zip, 'META-INF/container.xml');
	const rootfile = container ? /<rootfile\b[^>]*>/i.exec(container)?.[0] : undefined;
	const opfPath = rootfile ? attr(rootfile, 'full-path') : null;
	const opf = opfPath ? await zipText(zip, opfPath) : null;
	if (!opfPath || !opf) throw new Error('EPUB has no package document');
	const dir = posix.dirname(opfPath) === '.' ? '' : posix.dirname(opfPath);

	const manifest = new Map<string, { path: string; mediaType: string; properties: string }>();
	for (const tag of opf.match(/<item\b[^>]*>/gi) ?? []) {
		const id = attr(tag, 'id');
		const href = attr(tag, 'href');
		if (id && href) manifest.set(id, { path: resolveHref(dir, href), mediaType: attr(tag, 'media-type') ?? '', properties: attr(tag, 'properties') ?? '' });
	}

	// The printed pages, when the publisher kept them
	for (const item of manifest.values()) {
		if (!/\bnav\b/.test(item.properties) && item.mediaType !== 'application/x-dtbncx+xml') continue;
		const doc = await zipText(zip, item.path);
		const pages = doc ? pageListLength(doc) : 0;
		if (pages >= MIN_PAGE_LIST) return pages;
	}

	let chars = 0;
	for (const ref of opf.match(/<itemref\b[^>]*>/gi) ?? []) {
		const idref = attr(ref, 'idref');
		const item = idref ? manifest.get(idref) : undefined;
		if (!item || !/html/i.test(item.mediaType)) continue;
		const doc = await zipText(zip, item.path);
		if (doc) chars += textLength(doc);
	}
	return chars > 0 ? Math.max(1, Math.round(chars / CHARS_PER_PAGE)) : null;
}

/** Pages of a PDF */
export async function pagesFromPdf(data: Buffer): Promise<number | null> {
	const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
	const task = pdfjs.getDocument({ data: new Uint8Array(data), disableFontFace: true, verbosity: 0 });
	try {
		const doc = await task.promise;
		return doc.numPages > 0 ? doc.numPages : null;
	} finally {
		await task.destroy();
	}
}

/**
 * Pages of the ebook file stored as `ebookPath`. found: the count; no_match: a format with no
 * pages to count, or no text; failed: the file is missing or unreadable (it may come back).
 */
export async function estimateEbookPages(ebookPath: string, format: string | null): Promise<LookupResult<number>> {
	const kind = (format ?? '').toLowerCase();
	if (kind !== 'epub' && kind !== 'pdf' && kind !== 'cbz') return { status: 'no_match' };
	const file = getEbookPath(ebookPath);
	if (!file) return { status: 'failed', error: 'ebook file not found' };
	try {
		let pages: number | null;
		if (kind === 'cbz') {
			const meta = await getCbzMetadata(ebookPath);
			if (!meta) return { status: 'failed', error: 'CBZ could not be read' };
			pages = meta.totalPages > 0 ? meta.totalPages : null;
		} else {
			const data = await readFile(file);
			pages = kind === 'epub' ? await pagesFromEpub(data) : await pagesFromPdf(data);
		}
		return pages ? { status: 'found', value: pages } : { status: 'no_match' };
	} catch (err) {
		return { status: 'failed', error: describeLookupError(err) };
	}
}
