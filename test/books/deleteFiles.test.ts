import { describe, it, expect, afterAll } from 'vitest';
import { mkdirSync, writeFileSync, existsSync, rmSync } from 'fs';
import path from 'path';
import { randomBytes } from 'crypto';
import { eq } from 'drizzle-orm';
import { db, books } from '#lib/server/db/index.ts';
import { deleteBook } from '#lib/server/services/bookService.ts';
import { addBook } from '../helpers/fixtures';

const tag = randomBytes(4).toString('hex');
const created: string[] = [];

function file(dir: string, rel: string): string {
	const full = path.join(dir, rel);
	mkdirSync(path.dirname(full), { recursive: true });
	writeFileSync(full, 'x');
	created.push(full);
	return full;
}

async function bookWith(files: { coverImageUrl?: string; ebookPath?: string }): Promise<number> {
	const id = await addBook({ title: `Files ${tag} ${Math.random()}`, ownerId: null });
	await db.update(books).set(files).where(eq(books.id, id));
	return id;
}

afterAll(() => {
	for (const f of created) rmSync(f, { force: true });
	rmSync(path.join('static/ebooks', `test-${tag}`), { recursive: true, force: true });
});

describe('deleting a book', () => {
	it('removes its uploaded cover and its ebook, also in a subfolder', async () => {
		const cover = file('static/covers', `test-${tag}-a.jpg`);
		const ebook = file('static/ebooks', `test-${tag}/Author/Title.epub`);
		const id = await bookWith({ coverImageUrl: `/covers/test-${tag}-a.jpg`, ebookPath: `/ebooks/test-${tag}/Author/Title.epub` });

		expect(await deleteBook(id)).toBe(true);
		expect(existsSync(cover)).toBe(false);
		expect(existsSync(ebook)).toBe(false);
	});

	it('keeps a file another book still uses', async () => {
		const cover = file('static/covers', `test-${tag}-shared.jpg`);
		const first = await bookWith({ coverImageUrl: `/covers/test-${tag}-shared.jpg` });
		await bookWith({ coverImageUrl: `/covers/test-${tag}-shared.jpg` });

		await deleteBook(first);
		expect(existsSync(cover)).toBe(true);
	});

	it('never follows a stored path out of its folder', async () => {
		const outside = file('.', `test-${tag}-outside.txt`);
		const id = await bookWith({ coverImageUrl: `/covers/../../test-${tag}-outside.txt`, ebookPath: `../test-${tag}-outside.txt` });
		await deleteBook(id);
		expect(existsSync(outside)).toBe(true);
	});
});
