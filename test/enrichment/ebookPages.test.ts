import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import JSZip from 'jszip';
import { CHARS_PER_PAGE, estimateEbookPages, pagesFromEpub, pagesFromPdf } from '#lib/server/services/ebookPageCountService.ts';

const chapter = (body: string, head = '<title>Chapter</title>') => `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head>${head}</head>
<body>
${body}
</body></html>`;

/** An EPUB with its OPF in OEBPS/ and its chapters in OEBPS/text/ */
async function makeEpub(o: { chapters: string[]; nav?: string; ncx?: string }): Promise<Buffer> {
	const zip = new JSZip();
	zip.file('mimetype', 'application/epub+zip');
	zip.file('META-INF/container.xml', `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`);
	const items = o.chapters.map((_, i) => `<item id="ch${i}" href="text/ch%20${i}.xhtml" media-type="application/xhtml+xml"/>`);
	if (o.nav) items.push('<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>');
	if (o.ncx) items.push('<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>');
	zip.file('OEBPS/content.opf', `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata/><manifest>${items.join('')}</manifest><spine${o.ncx ? ' toc="ncx"' : ''}>${o.chapters.map((_, i) => `<itemref idref="ch${i}"/>`).join('')}</spine></package>`);
	o.chapters.forEach((c, i) => zip.file(`OEBPS/text/ch ${i}.xhtml`, c));
	if (o.nav) zip.file('OEBPS/nav.xhtml', o.nav);
	if (o.ncx) zip.file('OEBPS/toc.ncx', o.ncx);
	return zip.generateAsync({ type: 'nodebuffer' });
}

function navWithPageList(pages: number): string {
	const toc = '<nav epub:type="toc"><ol><li><a href="text/ch%200.xhtml">One</a></li><li><a href="text/ch%200.xhtml#two">Two</a></li></ol></nav>';
	const list = Array.from({ length: pages }, (_, i) => `<li><a href="text/ch%200.xhtml#p${i + 1}">${i + 1}</a></li>`).join('');
	return chapter(`${toc}<nav epub:type="page-list" hidden=""><ol>${list}</ol></nav>`);
}

function ncxWithPageList(pages: number): string {
	const targets = Array.from({ length: pages }, (_, i) => `<pageTarget id="p${i + 1}" type="normal" value="${i + 1}" playOrder="${i + 1}"><navLabel><text>${i + 1}</text></navLabel><content src="text/ch%200.xhtml#p${i + 1}"/></pageTarget>`).join('');
	return `<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><navMap><navPoint id="n1" playOrder="1"><navLabel><text>One</text></navLabel><content src="text/ch%200.xhtml"/></navPoint></navMap><pageList><navLabel><text>Pages</text></navLabel>${targets}</pageList></ncx>`;
}

/** A PDF with this many blank pages and a correct cross-reference table */
function minimalPdf(pages: number): Buffer {
	const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${3 + i} 0 R`).join(' ')}] /Count ${pages} >>`];
	for (let i = 0; i < pages; i++) objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>');
	let out = '%PDF-1.4\n';
	const offsets: number[] = [];
	objects.forEach((o, i) => {
		offsets.push(Buffer.byteLength(out, 'latin1'));
		out += `${i + 1} 0 obj\n${o}\nendobj\n`;
	});
	const xref = Buffer.byteLength(out, 'latin1');
	out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
	out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
	return Buffer.from(out, 'latin1');
}

describe('pagesFromEpub', () => {
	it('counts the printed pages of an EPUB 3 page list, not the table of contents', async () => {
		expect(await pagesFromEpub(await makeEpub({ chapters: [chapter(`<p>${'a'.repeat(100)}</p>`)], nav: navWithPageList(250) }))).toBe(250);
	});

	it('counts the printed pages of an EPUB 2 NCX page list', async () => {
		expect(await pagesFromEpub(await makeEpub({ chapters: [chapter(`<p>${'a'.repeat(100)}</p>`)], ncx: ncxWithPageList(120) }))).toBe(120);
	});

	it('estimates from the text of the spine when there is no page list, leaving out the head, styles and scripts', async () => {
		const head = `<title>Chapter one</title><style>${'c'.repeat(18000)}</style>`;
		const one = chapter(`<p>${'a'.repeat(9000)}</p>\n<script>${'s'.repeat(9000)}</script>\n<p>${'a'.repeat(8999)}</p>`, head);
		const two = chapter(`<p>${'b'.repeat(8999)}&amp;</p>`);
		// 9000 + one space + 8999, then 8999 + the entity as one character
		expect(await pagesFromEpub(await makeEpub({ chapters: [one, two] }))).toBe(Math.round(27000 / CHARS_PER_PAGE));
	});

	it('ignores a page list too short to be real and estimates instead', async () => {
		expect(await pagesFromEpub(await makeEpub({ chapters: [chapter(`<p>${'a'.repeat(CHARS_PER_PAGE * 20)}</p>`)], nav: navWithPageList(3) }))).toBe(20);
	});

	it('gives at least one page for a very short text', async () => {
		expect(await pagesFromEpub(await makeEpub({ chapters: [chapter('<p>Fin.</p>')] }))).toBe(1);
	});

	it('gives nothing for an EPUB with no text', async () => {
		expect(await pagesFromEpub(await makeEpub({ chapters: [chapter('<img src="../images/p1.jpg" alt=""/>')] }))).toBeNull();
	});

	it('rejects a file that is not an EPUB', async () => {
		await expect(pagesFromEpub(Buffer.from('not a zip'))).rejects.toThrow();
	});
});

describe('pagesFromPdf', () => {
	it('gives the number of pages of the PDF', async () => {
		expect(await pagesFromPdf(minimalPdf(3))).toBe(3);
	});
});

describe('estimateEbookPages', () => {
	const cwd = process.cwd();
	let root: string;

	beforeAll(async () => {
		root = mkdtempSync(join(tmpdir(), 'bookshelf-pages-'));
		mkdirSync(join(root, 'static/ebooks/Zola'), { recursive: true });
		writeFileSync(join(root, 'static/ebooks/Zola/Germinal.epub'), await makeEpub({ chapters: [chapter(`<p>${'a'.repeat(CHARS_PER_PAGE * 40)}</p>`)] }));
		writeFileSync(join(root, 'static/ebooks/scan.pdf'), minimalPdf(5));
		writeFileSync(join(root, 'static/ebooks/broken.epub'), 'not a zip');
		process.chdir(root);
	});

	afterAll(() => {
		process.chdir(cwd);
		rmSync(root, { recursive: true, force: true });
	});

	it('reads an EPUB in the ebooks folder', async () => {
		expect(await estimateEbookPages('Zola/Germinal.epub', 'epub')).toEqual({ status: 'found', value: 40 });
	});

	it('reads a PDF, whatever the case of the format', async () => {
		expect(await estimateEbookPages('/ebooks/scan.pdf', 'PDF')).toEqual({ status: 'found', value: 5 });
	});

	it('fails on a missing or unreadable file, so it is tried again later', async () => {
		expect((await estimateEbookPages('Zola/Nana.epub', 'epub')).status).toBe('failed');
		expect((await estimateEbookPages('broken.epub', 'epub')).status).toBe('failed');
	});

	it('finds nothing for a format it cannot count', async () => {
		expect(await estimateEbookPages('Zola/Germinal.epub', 'mobi')).toEqual({ status: 'no_match' });
	});
});
