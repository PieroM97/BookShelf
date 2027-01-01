/**
 * Ebook downloads stream the file (byte for byte, with the right length) instead of reading it
 * whole, and the bulk tag/author routes write all-or-nothing in one transaction.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { mkdirSync, writeFileSync, rmSync } from 'fs';
import path from 'path';
import { randomBytes } from 'crypto';
import { eq, inArray, sql } from 'drizzle-orm';
import { db, books, bookTags, bookAuthors, tags } from '#lib/server/db/index.ts';
import { GET as ebookFile } from '../../src/routes/ebooks/[...path]/+server.ts';
import { GET as opdsDownload } from '../../src/routes/opds/download/[id]/+server.ts';
import { POST as bulkTags } from '../../src/routes/api/books/bulk/tags/+server.ts';
import { POST as bulkAuthors } from '../../src/routes/api/books/bulk/authors/+server.ts';
import { seedDefaults, createUser, createAuthor, addBook } from '../helpers/fixtures.ts';

const tag = randomBytes(4).toString('hex');
const folder = `test-${tag}`;
const data = randomBytes(300 * 1024);
let ownerId: number;
let locals: { user: { id: number; username: string; role: string } };

beforeAll(async () => {
	await seedDefaults();
	ownerId = await createUser(`streams-${tag}`);
	locals = { user: { id: ownerId, username: `streams-${tag}`, role: 'member' } };
	mkdirSync(path.join('static/ebooks', folder), { recursive: true });
	writeFileSync(path.join('static/ebooks', folder, 'book.epub'), data);
});

afterAll(() => {
	rmSync(path.join('static/ebooks', folder), { recursive: true, force: true });
});

afterEach(() => {
	db.run(sql.raw('DROP TRIGGER IF EXISTS temp.fail_write'));
});

type Handler<E> = (event: E) => Response | Promise<Response>;
function call<E>(handler: Handler<E>, event: object): Promise<Response> {
	return Promise.resolve(handler(event as unknown as E));
}

describe('ebook downloads', () => {
	it('/ebooks/... streams the whole file', async () => {
		const id = await addBook({ title: `Stream ${tag}`, ownerId });
		await db.update(books).set({ ebookPath: `/ebooks/${folder}/book.epub`, ebookFormat: 'epub' }).where(eq(books.id, id));

		const res = await call(ebookFile, { params: { path: `${folder}/book.epub` }, locals });
		expect(res.status).toBe(200);
		expect(res.headers.get('Content-Length')).toBe(String(data.length));
		expect(res.body).toBeInstanceOf(ReadableStream);
		expect(Buffer.from(await res.arrayBuffer()).equals(data)).toBe(true);
	});

	it('/opds/download streams the whole file', async () => {
		const id = await addBook({ title: `OPDS ${tag}`, ownerId });
		await db.update(books).set({ ebookPath: `/ebooks/${folder}/book.epub`, ebookFormat: 'epub' }).where(eq(books.id, id));

		const res = await call(opdsDownload, { params: { id: String(id) }, locals });
		expect(res.status).toBe(200);
		expect(res.headers.get('Content-Type')).toBe('application/epub+zip');
		expect(Buffer.from(await res.arrayBuffer()).equals(data)).toBe(true);
	});
});

describe('bulk routes', () => {
	async function twoBooks(): Promise<number[]> {
		return [await addBook({ title: `Bulk A ${tag}`, ownerId }), await addBook({ title: `Bulk B ${tag}`, ownerId })];
	}

	async function newTag(name: string): Promise<number> {
		const now = new Date().toISOString();
		const [row] = await db.insert(tags).values({ name: `${name}-${tag}`, createdAt: now, updatedAt: now }).returning({ id: tags.id });
		return row.id;
	}

	const post = (body: object) => ({ request: new Request('http://x', { method: 'POST', body: JSON.stringify(body) }), locals });

	it('adds tags to every book, skipping links that already exist', async () => {
		const ids = await twoBooks();
		const [t1, t2] = [await newTag('one'), await newTag('two')];
		const now = new Date().toISOString();
		await db.insert(bookTags).values({ bookId: ids[0], tagId: t1, createdAt: now, updatedAt: now });

		const res = await call(bulkTags, post({ bookIds: ids, tagIds: [t1, t2], action: 'add' }));
		expect(res.status).toBe(200);
		const links = await db.select({ bookId: bookTags.bookId, tagId: bookTags.tagId }).from(bookTags).where(inArray(bookTags.bookId, ids));
		expect(links).toHaveLength(4);

		await call(bulkTags, post({ bookIds: ids, tagIds: [t1], action: 'remove' }));
		const left = await db.select({ tagId: bookTags.tagId }).from(bookTags).where(inArray(bookTags.bookId, ids));
		expect(left.map((r) => r.tagId)).toEqual([t2, t2]);
	});

	it('adds no tag at all when one insert fails', async () => {
		const ids = await twoBooks();
		const t = await newTag('atomic');
		db.run(sql.raw(`CREATE TEMP TRIGGER fail_write BEFORE INSERT ON booktags WHEN NEW.bookId = ${ids[1]} BEGIN SELECT RAISE(ABORT, 'injected failure'); END`));

		await expect(call(bulkTags, post({ bookIds: ids, tagIds: [t], action: 'add' }))).rejects.toThrow(/injected failure/);
		expect(await db.select().from(bookTags).where(inArray(bookTags.bookId, ids))).toEqual([]);
	});

	it('adds an author as primary only where a book has none, and counts what changed', async () => {
		const ids = await twoBooks();
		const [first, added] = [await createAuthor(`First ${tag}`), await createAuthor(`Added ${tag}`)];
		const now = new Date().toISOString();
		await db.insert(bookAuthors).values({ bookId: ids[0], authorId: first, isPrimary: true, displayOrder: 0, createdAt: now, updatedAt: now });

		const res = await call(bulkAuthors, post({ bookIds: ids, authorId: added, action: 'add' }));
		expect(((await res.json()) as { updated: number }).updated).toBe(2);
		const rows = await db.select({ bookId: bookAuthors.bookId, isPrimary: bookAuthors.isPrimary, displayOrder: bookAuthors.displayOrder })
			.from(bookAuthors).where(eq(bookAuthors.authorId, added));
		expect(rows.find((r) => r.bookId === ids[0])).toMatchObject({ isPrimary: false, displayOrder: 1 });
		expect(rows.find((r) => r.bookId === ids[1])).toMatchObject({ isPrimary: true, displayOrder: 0 });

		// Adding again changes nothing; removing counts the books that had it
		expect(((await (await call(bulkAuthors, post({ bookIds: ids, authorId: added, action: 'add' }))).json()) as { updated: number }).updated).toBe(0);
		expect(((await (await call(bulkAuthors, post({ bookIds: ids, authorId: added, action: 'remove' }))).json()) as { updated: number }).updated).toBe(2);
		expect(((await (await call(bulkAuthors, post({ bookIds: ids, action: 'clear' }))).json()) as { updated: number }).updated).toBe(1);
	});
});
