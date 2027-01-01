/**
 * The KOReader partial MD5 is read from the sampled blocks of a file (no whole-file read) and must
 * equal the buffer version for files shorter than, across and past the sample offsets.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { randomBytes } from 'crypto';
import { computeKoreaderMd5, koreaderMd5OfFile, computeFileKoreaderMd5, writeUpload } from '#lib/server/services/ebookService.ts';

const dir = mkdtempSync(path.join(tmpdir(), 'bookshelf-hash-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('koreaderMd5OfFile', () => {
	for (const size of [0, 1, 1023, 1024, 1500, 4096 + 10, 70_000, 1_048_576 + 512, 3 * 1024 * 1024]) {
		it(`matches the buffer hash for ${size} bytes`, async () => {
			const data = randomBytes(size);
			const file = path.join(dir, `f-${size}.bin`);
			writeFileSync(file, data);
			expect(await koreaderMd5OfFile(file)).toBe(computeKoreaderMd5(data));
		});
	}

	it('keeps the known hash of an empty file', () => {
		expect(computeKoreaderMd5(Buffer.alloc(0))).toBe('d41d8cd98f00b204e9800998ecf8427e');
	});

	it('gives null for a missing file', async () => {
		expect(await computeFileKoreaderMd5(path.join(dir, 'missing.epub'))).toBeNull();
	});
});

describe('writeUpload', () => {
	it('streams an uploaded file to disk byte for byte, never over an existing file', async () => {
		const data = randomBytes(256 * 1024);
		const target = path.join(dir, 'upload.epub');
		await writeUpload(new File([data], 'book.epub'), target);
		expect(await koreaderMd5OfFile(target)).toBe(computeKoreaderMd5(data));
		await expect(writeUpload(new File([data], 'book.epub'), target)).rejects.toThrow(/EEXIST/);
	});
});
