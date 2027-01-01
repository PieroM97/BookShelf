import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve, relative, isAbsolute } from 'path';
import { resolvePathPattern, setSetting } from '#lib/server/services/settingsService.ts';
import { saveEbookFile, saveCoverImage } from '#lib/server/services/ebookMetadataService.ts';

const DEFAULT_PATTERN = '{author}/<{series}/>{title}';

let root: string;
let ebooksDir: string;
let coversDir: string;

beforeAll(async () => {
	root = mkdtempSync(join(tmpdir(), 'bookshelf-paths-'));
	ebooksDir = join(root, 'library', 'ebooks');
	coversDir = join(root, 'library', 'covers');
	await setSetting('storage.ebooks_path', ebooksDir);
	await setSetting('storage.covers_path', coversDir);
	await setSetting('storage.ebook_path_pattern', DEFAULT_PATTERN);
	await setSetting('storage.cover_path_pattern', DEFAULT_PATTERN);
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

function tempEbook(content: string): string {
	const file = join(root, `upload-${Math.random().toString(16).slice(2)}.epub`);
	writeFileSync(file, content);
	return file;
}

/** The file on disk behind a returned web path (/ebooks/... is served from the ebooks folder) */
function onDisk(base: string, webPath: string): string {
	return join(base, webPath.split('/').slice(2).join('/'));
}

function isInside(base: string, file: string): boolean {
	const rel = relative(resolve(base), resolve(file));
	return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

describe('resolvePathPattern', () => {
	it('never turns a metadata value into a ".." folder', () => {
		const resolved = resolvePathPattern(DEFAULT_PATTERN, { author: '..', series: '..', title: '...hidden' });
		expect(resolved.split('/')).not.toContain('..');
		expect(resolved).not.toMatch(/^\./);
	});
});

describe('saveEbookFile', () => {
	it('keeps two books with the same author and title as two files, each with its extension', async () => {
		const context = { author: 'Brandon Sanderson', title: 'The Way of Kings' };
		const first = await saveEbookFile(tempEbook('first'), 'twok.epub', context);
		const second = await saveEbookFile(tempEbook('second'), 'twok.epub', context);

		expect(first.path).not.toBe(second.path);
		expect(first.path).toMatch(/^\/ebooks\/brandon_sanderson\/the_way_of_kings.*\.epub$/);
		expect(readFileSync(onDisk(ebooksDir, first.path), 'utf8')).toBe('first');
		expect(readFileSync(onDisk(ebooksDir, second.path), 'utf8')).toBe('second');
	});

	it('stays inside the ebooks folder whatever the author and series say', async () => {
		const saved = await saveEbookFile(tempEbook('x'), 'x.epub', { author: '..', series: '..', title: 'escape' });
		const file = onDisk(ebooksDir, saved.path);
		expect(existsSync(file)).toBe(true);
		expect(isInside(ebooksDir, file)).toBe(true);
		expect(existsSync(join(root, 'escape.epub'))).toBe(false);
	});
});

describe('saveCoverImage', () => {
	it('gives covers an extension and never overwrites one', async () => {
		const context = { author: 'Ursula K. Le Guin', title: 'The Dispossessed' };
		const first = await saveCoverImage(Buffer.from('one'), 'image/png', context);
		const second = await saveCoverImage(Buffer.from('two'), 'image/png', context);

		expect(first).not.toBe(second);
		expect(first).toMatch(/\.png$/);
		expect(readFileSync(onDisk(coversDir, first), 'utf8')).toBe('one');
		expect(readFileSync(onDisk(coversDir, second), 'utf8')).toBe('two');
	});
});
