import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import JSZip from 'jszip';
import { eq } from 'drizzle-orm';
import { db, books, users } from '#lib/server/db/index.ts';
import { languageFromEpub, languageFromCbz, readEbookLanguage } from '#lib/server/services/ebookLanguageService.ts';
import { applyLanguageChanges, getLanguageProposals } from '#lib/server/services/languageService.ts';
import { seedDefaults, createUser, addBook, setState } from '../helpers/fixtures';

/** An EPUB whose package document has this metadata */
async function makeEpub(metadata: string): Promise<Buffer> {
	const zip = new JSZip();
	zip.file('mimetype', 'application/epub+zip');
	zip.file('META-INF/container.xml', `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`);
	zip.file('OEBPS/content.opf', `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/" version="3.0"><metadata>${metadata}</metadata><manifest/><spine/></package>`);
	return zip.generateAsync({ type: 'nodebuffer' });
}

async function makeCbz(comicInfo: string): Promise<Buffer> {
	const zip = new JSZip();
	zip.file('ComicInfo.xml', `<?xml version="1.0"?><ComicInfo>${comicInfo}</ComicInfo>`);
	zip.file('001.jpg', 'x');
	return zip.generateAsync({ type: 'nodebuffer' });
}

describe('language stated by the ebook file', () => {
	it('reads dc:language and the first ISBN among the identifiers of an EPUB', async () => {
		const epub = await makeEpub('<dc:identifier id="uid">urn:uuid:1234</dc:identifier><dc:identifier>urn:isbn:978-88-04-66829-9</dc:identifier><dc:language>it-IT</dc:language>');
		expect(await languageFromEpub(epub)).toEqual({ language: 'Italian', isbn: '9788804668299' });
	});

	it('ignores an undetermined language', async () => {
		expect(await languageFromEpub(await makeEpub('<dc:language>und</dc:language>'))).toEqual({ language: null, isbn: null });
	});

	it('reads LanguageISO and GTIN of a CBZ', async () => {
		expect(await languageFromCbz(await makeCbz('<LanguageISO>fr</LanguageISO><GTIN>9782800152851</GTIN>'))).toEqual({ language: 'French', isbn: '9782800152851' });
	});
});

describe('language review list', () => {
	const cwd = process.cwd();
	let root: string;
	let me: number;
	let other: number;
	const ids: Record<string, number> = {};

	async function book(title: string, fields: { language?: string | null; isbn13?: string; ebookPath?: string; ebookFormat?: string }, owner = me) {
		const id = await addBook({ title, ownerId: owner });
		await db.update(books).set({ language: null, ...fields }).where(eq(books.id, id));
		await setState(owner, id, { status: 'UNREAD' });
		return id;
	}

	beforeAll(async () => {
		await seedDefaults();
		root = mkdtempSync(join(tmpdir(), 'bookshelf-lang-'));
		mkdirSync(join(root, 'static/ebooks'), { recursive: true });
		writeFileSync(join(root, 'static/ebooks/rosa.epub'), await makeEpub('<dc:language>it</dc:language>'));
		writeFileSync(join(root, 'static/ebooks/wrong.epub'), await makeEpub('<dc:language>en</dc:language>'));
		writeFileSync(join(root, 'static/ebooks/isbn-only.epub'), await makeEpub('<dc:identifier>9782070612758</dc:identifier>'));
		process.chdir(root);

		me = await createUser('review-me');
		other = await createUser('review-other');
		await db.update(users).set({ role: 'admin' }).where(eq(users.id, me));
		// Imported as English, the file says Italian
		ids.fromFile = await book('Il nome della rosa', { language: 'English', ebookPath: 'rosa.epub', ebookFormat: 'epub' });
		// No file, ISBN 978-88: Italian
		ids.fromIsbn = await book('Se questo è un uomo', { language: 'English', isbn13: '9788806219352' });
		// No language at all, the file's ISBN is French
		ids.fileIsbn = await book('Le Petit Prince', { language: null, ebookPath: 'isbn-only.epub', ebookFormat: 'epub' });
		// The stored language matches one of the two sources: left alone
		ids.matchesIsbn = await book('Chosen Italian', { language: 'Italian', isbn13: '9788806219352', ebookPath: 'wrong.epub', ebookFormat: 'epub' });
		ids.matches = await book('Dune', { language: 'English', isbn13: '9780441013593' });
		// Nothing to go on
		ids.nothing = await book('Quaderno', { language: 'English' });
		// Someone else's book
		ids.notMine = await book('Altrui', { language: 'English', isbn13: '9788806219352' }, other);
	});

	afterAll(() => {
		process.chdir(cwd);
		rmSync(root, { recursive: true, force: true });
	});

	it('reads a stored ebook file, and nothing for a missing one or another format', async () => {
		expect((await readEbookLanguage('rosa.epub', 'epub')).language).toBe('Italian');
		expect(await readEbookLanguage('missing.epub', 'epub')).toEqual({ language: null, isbn: null });
		expect(await readEbookLanguage('rosa.epub', 'pdf')).toEqual({ language: null, isbn: null });
	});

	it('proposes the file language first, else the ISBN one, only where the stored language matches neither', async () => {
		const proposals = await getLanguageProposals({ id: me, role: 'admin' });
		expect(proposals.map((p) => [p.bookId, p.current, p.proposed])).toEqual([
			[ids.fromFile, 'English', 'Italian'],
			[ids.fileIsbn, null, 'French'],
			[ids.fromIsbn, 'English', 'Italian']
		]);
		expect(proposals.find((p) => p.bookId === ids.fromFile)).toMatchObject({ fileLanguage: 'Italian', isbn: null, isbnLanguage: null });
		expect(proposals.find((p) => p.bookId === ids.fileIsbn)).toMatchObject({ fileLanguage: null, isbn: '9782070612758', isbnLanguage: 'French' });
	});

	it('applies the confirmed languages on books the viewer may edit, and only known languages', async () => {
		const updated = await applyLanguageChanges({ id: other, role: 'member' }, [
			{ bookId: ids.fromIsbn, language: 'Italian' },
			{ bookId: ids.notMine, language: 'Klingon' }
		]);
		expect(updated).toBe(0);

		expect(await applyLanguageChanges({ id: me, role: 'admin' }, [
			{ bookId: ids.fromFile, language: 'Italian' },
			{ bookId: ids.fromIsbn, language: 'it' },
			{ bookId: ids.nothing, language: 'Klingon' }
		])).toBe(2);
		const [row] = await db.select({ language: books.language }).from(books).where(eq(books.id, ids.fromIsbn));
		expect(row.language).toBe('Italian');
		expect((await getLanguageProposals({ id: me, role: 'admin' })).map((p) => p.bookId)).toEqual([ids.fileIsbn]);
	});
});
