import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { gzipSync } from 'zlib';
import { execFileSync } from 'child_process';
import {
	ArchiveError,
	classifyEntry,
	createTarGzWriter,
	entrySegments,
	readTarGz
} from '#lib/server/services/backupArchive.ts';

let dir: string;
beforeAll(() => {
	dir = mkdtempSync(join(tmpdir(), 'bookshelf-archive-'));
});
afterAll(() => {
	rmSync(dir, { recursive: true, force: true });
});

let n = 0;
const tmp = (name = 'a.tar.gz') => join(dir, `${n++}-${name}`);

async function readAll(path: string): Promise<{ name: string; type: string; data: Buffer }[]> {
	const out: { name: string; type: string; data: Buffer }[] = [];
	for await (const entry of readTarGz(path)) {
		const chunks: Buffer[] = [];
		for await (const c of entry.body()) chunks.push(c);
		out.push({ name: entry.name, type: entry.type, data: Buffer.concat(chunks) });
	}
	return out;
}

/** A raw ustar header, for entries the writer never makes (links, devices, broken checksums) */
function rawHeader(name: string, type: string, size = 0, opts: { linkname?: string; badChecksum?: boolean } = {}): Buffer {
	const h = Buffer.alloc(512);
	h.write(name, 0, 100, 'utf8');
	h.write('0000644\0', 100);
	h.write('0000000\0', 108);
	h.write('0000000\0', 116);
	h.write(`${size.toString(8).padStart(11, '0')}\0`, 124);
	h.write('00000000000\0', 136);
	h.fill(0x20, 148, 156);
	h.write(type, 156, 1, 'latin1');
	if (opts.linkname) h.write(opts.linkname, 157, 100, 'utf8');
	h.write('ustar\0', 257);
	h.write('00', 263);
	let sum = 0;
	for (const b of h) sum += b;
	h.write(`${(sum + (opts.badChecksum ? 1 : 0)).toString(8).padStart(6, '0')}\0 `, 148, 8, 'latin1');
	return h;
}

function rawArchive(...parts: Buffer[]): string {
	const path = tmp();
	writeFileSync(path, gzipSync(Buffer.concat([...parts, Buffer.alloc(1024)])));
	return path;
}

describe('backup archive round trip', () => {
	it('reads back every folder and file it wrote, long and non-ASCII names included', async () => {
		const src = join(dir, 'source.bin');
		const big = Buffer.alloc(70_000);
		for (let i = 0; i < big.length; i++) big[i] = i % 251;
		writeFileSync(src, big);

		const longName = `covers/${'deep-folder/'.repeat(12)}cover-with-a-very-long-file-name.jpg`;
		const path = tmp();
		const w = createTarGzWriter(path);
		await w.addFile('manifest.json', { data: Buffer.from('{"a":1}') });
		await w.addDirectory('covers');
		await w.addFile('covers/empty.jpg', { data: Buffer.alloc(0) });
		await w.addFile(longName, { path: src });
		await w.addFile('photos/Brontë – Émile.jpg', { data: Buffer.from('photo') });
		await w.finish();

		const entries = await readAll(path);
		expect(entries.map((e) => [e.name, e.type])).toEqual([
			['manifest.json', 'file'],
			['covers/', 'directory'],
			['covers/empty.jpg', 'file'],
			[longName, 'file'],
			['photos/Brontë – Émile.jpg', 'file']
		]);
		expect(entries[0].data.toString()).toBe('{"a":1}');
		expect(entries[2].data.length).toBe(0);
		expect(entries[3].data.equals(big)).toBe(true);
		expect(entries[4].data.toString()).toBe('photo');
	});

	it('writes an archive the system tar lists with the same names', async () => {
		let tarAvailable = true;
		try {
			execFileSync('tar', ['--version'], { stdio: 'ignore' });
		} catch {
			tarAvailable = false;
		}
		if (!tarAvailable) return;

		const longName = `ebooks/${'Author Name/'.repeat(10)}A Book Title That Goes On And On.epub`;
		const path = tmp();
		const w = createTarGzWriter(path);
		await w.addFile('manifest.json', { data: Buffer.from('{}') });
		await w.addFile(longName, { data: Buffer.from('epub') });
		await w.addFile('photos/Émile.jpg', { data: Buffer.from('p') });
		await w.finish();

		const listed = execFileSync('tar', ['-tzf', path], { encoding: 'utf8' }).trim().split('\n');
		expect(listed).toEqual(['manifest.json', longName, 'photos/Émile.jpg']);
	});

	it('skips the bytes of an entry the reader leaves unread', async () => {
		const path = tmp();
		const w = createTarGzWriter(path);
		await w.addFile('covers/one.jpg', { data: Buffer.alloc(1500, 1) });
		await w.addFile('covers/two.jpg', { data: Buffer.from('two') });
		await w.finish();

		const names: string[] = [];
		let second = '';
		for await (const entry of readTarGz(path)) {
			names.push(entry.name);
			if (entry.name.endsWith('two.jpg')) for await (const c of entry.body()) second += c.toString();
		}
		expect(names).toEqual(['covers/one.jpg', 'covers/two.jpg']);
		expect(second).toBe('two');
	});

	it('never overwrites an existing file', async () => {
		const path = tmp();
		writeFileSync(path, 'keep me');
		const w = createTarGzWriter(path);
		await expect(w.finish()).rejects.toThrow();
		expect(readFileSync(path, 'utf8')).toBe('keep me');
	});
});

describe('entry names', () => {
	it.each([
		['../evil.txt'],
		['covers/../../etc/passwd'],
		['covers/a/../../../b'],
		['/etc/passwd'],
		['covers/./a.jpg'],
		['covers//a.jpg'],
		['covers\\..\\..\\a.jpg'],
		['covers/a\0.jpg']
	])('refuses %j', (name) => {
		expect(() => entrySegments(name)).toThrow(ArchiveError);
		expect(() => classifyEntry(name, 'file')).toThrow(ArchiveError);
	});

	it('places names of the backup layout and refuses everything else', () => {
		expect(classifyEntry('manifest.json', 'file')).toEqual({ kind: 'manifest' });
		expect(classifyEntry('./database.sqlite', 'file')).toEqual({ kind: 'database' });
		expect(classifyEntry('covers/', 'directory')).toEqual({ kind: 'section', section: 'covers', path: '' });
		expect(classifyEntry('ebooks/Author/Book.epub', 'file')).toEqual({ kind: 'section', section: 'ebooks', path: 'Author/Book.epub' });
		expect(classifyEntry('./', 'directory')).toBeNull();

		expect(() => classifyEntry('notes.txt', 'file')).toThrow(/not part of a BookShelf backup/);
		expect(() => classifyEntry('audiobooks/a.mp3', 'file')).toThrow(ArchiveError);
		expect(() => classifyEntry('covers', 'file')).toThrow(/must be a folder/);
		expect(() => classifyEntry('manifest.json/x', 'file')).toThrow(ArchiveError);
		expect(() => classifyEntry('covers/.bookshelf-restore-staging/x.jpg', 'file')).toThrow(/reserved/);
	});
});

describe('refused archives', () => {
	it('refuses a symbolic link', async () => {
		const path = rawArchive(rawHeader('covers/link.jpg', '2', 0, { linkname: '/etc/passwd' }));
		await expect(readAll(path)).rejects.toThrow(/symbolic link/);
	});

	it('refuses a hard link', async () => {
		const path = rawArchive(rawHeader('covers/link.jpg', '1', 0, { linkname: '../../etc/passwd' }));
		await expect(readAll(path)).rejects.toThrow(/hard link/);
	});

	it('refuses a device file', async () => {
		const path = rawArchive(rawHeader('covers/dev', '3'));
		await expect(readAll(path)).rejects.toThrow(ArchiveError);
	});

	it('refuses a damaged header', async () => {
		const path = rawArchive(rawHeader('covers/a.jpg', '0', 0, { badChecksum: true }));
		await expect(readAll(path)).rejects.toThrow(/checksum/);
	});

	it('refuses a file that is not gzip', async () => {
		const path = tmp('plain.tar.gz');
		writeFileSync(path, 'this is not an archive at all, just text that goes on for a while');
		await expect(readAll(path)).rejects.toThrow(ArchiveError);
	});

	it('refuses a cut-short archive', async () => {
		const full = tmp();
		const w = createTarGzWriter(full);
		await w.addFile('covers/a.jpg', { data: Buffer.alloc(5000, 7) });
		await w.finish();
		const cut = tmp();
		const bytes = readFileSync(full);
		writeFileSync(cut, bytes.subarray(0, Math.floor(bytes.length / 2)));
		await expect(readAll(cut)).rejects.toThrow(ArchiveError);
		expect(existsSync(cut)).toBe(true);
	});
});
