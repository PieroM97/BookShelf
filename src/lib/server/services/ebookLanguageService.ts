/**
 * The language and ISBN an ebook file states about itself: EPUB dc:language and dc:identifier,
 * CBZ ComicInfo.xml LanguageISO and GTIN. Read for the Languages page's review list, so results
 * stay in memory per file (path, size and change time): a second check reads nothing again.
 */
import { readFile, stat } from 'fs/promises';
import JSZip from 'jszip';
import { getEbookPath } from './ebookService';
import { isKnownLanguage, isbnAs13, normalizeLanguage } from '#lib/utils/languages.ts';

export interface EbookLanguageInfo {
	/** A language this app knows ('Italian'); null when the file states none, or 'und' and the like */
	language: string | null;
	/** The first ISBN the file carries, as 13 digits */
	isbn: string | null;
}

const NOTHING: EbookLanguageInfo = { language: null, isbn: null };
const cache = new Map<string, { key: string; info: EbookLanguageInfo }>();

function knownLanguage(value: string | undefined): string | null {
	const language = normalizeLanguage(value ? decodeEntities(value) : null);
	return isKnownLanguage(language) ? language : null;
}

function decodeEntities(value: string): string {
	return value.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim();
}

async function zipText(zip: JSZip, path: string): Promise<string | null> {
	const file = zip.file(path);
	return file ? file.async('string') : null;
}

/** dc:language and the first ISBN among the dc:identifier values of an EPUB's package document */
export async function languageFromEpub(data: Buffer): Promise<EbookLanguageInfo> {
	const zip = await JSZip.loadAsync(data);
	const container = await zipText(zip, 'META-INF/container.xml');
	const opfPath = container ? /<rootfile\b[^>]*\sfull-path\s*=\s*["']([^"']+)["']/i.exec(container)?.[1] : undefined;
	const opf = opfPath ? await zipText(zip, opfPath) : null;
	if (!opf) return NOTHING;

	const language = knownLanguage(/<dc:language\b[^>]*>([^<]+)<\/dc:language>/i.exec(opf)?.[1]);
	let isbn: string | null = null;
	for (const m of opf.matchAll(/<dc:identifier\b[^>]*>([^<]+)<\/dc:identifier>/gi)) {
		isbn = isbnAs13(decodeEntities(m[1]).replace(/^urn:isbn:/i, ''));
		if (isbn) break;
	}
	return { language, isbn };
}

/** LanguageISO and GTIN of a CBZ's ComicInfo.xml */
export async function languageFromCbz(data: Buffer): Promise<EbookLanguageInfo> {
	const zip = await JSZip.loadAsync(data);
	const entry = Object.values(zip.files).find((f) => f.name.toLowerCase().endsWith('comicinfo.xml'));
	const xml = entry ? await entry.async('string') : null;
	if (!xml) return NOTHING;
	return {
		language: knownLanguage(/<LanguageISO>([^<]+)<\/LanguageISO>/i.exec(xml)?.[1]),
		isbn: isbnAs13(/<GTIN>([^<]+)<\/GTIN>/i.exec(xml)?.[1])
	};
}

/** What the stored ebook file says; nothing for other formats and for missing or unreadable files */
export async function readEbookLanguage(ebookPath: string, format: string | null): Promise<EbookLanguageInfo> {
	const kind = (format || ebookPath.split('.').pop() || '').toLowerCase();
	if (kind !== 'epub' && kind !== 'cbz') return NOTHING;
	const file = getEbookPath(ebookPath);
	if (!file) return NOTHING;
	try {
		const { size, mtimeMs } = await stat(file);
		const key = `${size}:${mtimeMs}`;
		const cached = cache.get(file);
		if (cached?.key === key) return cached.info;
		const data = await readFile(file);
		const info = kind === 'epub' ? await languageFromEpub(data) : await languageFromCbz(data);
		cache.set(file, { key, info });
		return info;
	} catch {
		return NOTHING;
	}
}
