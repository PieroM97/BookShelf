import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { eq } from 'drizzle-orm';
import { db, authors, bookAuthors, books } from '#lib/server/db/index.ts';
import { setSetting } from '#lib/server/services/settingsService.ts';
import { findDuplicateAuthors, findOrCreateAuthorByName } from '#lib/server/services/authorService.ts';
import { addToQueue, importQueueItem } from '#lib/server/services/bookdropService.ts';
import { createAuthor, createUser, seedDefaults } from '../helpers/fixtures';

let root: string;

beforeAll(async () => {
	await seedDefaults();
	root = mkdtempSync(join(tmpdir(), 'author-matching-'));
	await setSetting('storage.ebooks_path', join(root, 'ebooks'));
	await setSetting('storage.covers_path', join(root, 'covers'));
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

async function authorCount(): Promise<number> {
	return (await db.select({ id: authors.id }).from(authors)).length;
}

describe('author matching by person name', () => {
	it('reuses an author written surname first', async () => {
		const canfora = await createAuthor('Luciano Canfora');
		const before = await authorCount();

		expect(await findOrCreateAuthorByName('Canfora Luciano')).toBe(canfora);
		expect(await authorCount()).toBe(before);
	});

	it('reuses an author written without accents', async () => {
		const zola = await createAuthor('Émile Zola');

		expect(await findOrCreateAuthorByName('EMILE ZOLA')).toBe(zola);
	});

	it('gives a BookDrop import the author already there under another spelling', async () => {
		const marquez = await createAuthor('Gabriel García Márquez');
		const user = await createUser('author-matching-bookdrop');
		const file = join(root, 'cent-anni.pdf');
		writeFileSync(file, 'cent anni di solitudine');
		const item = await addToQueue(file, 'cent-anni.pdf', user, 'watched_folder');
		const before = await authorCount();

		const { bookId } = await importQueueItem(item.id, { authorName: 'Marquez, Gabriel Garcia' });

		const [book] = await db.select({ authorId: books.authorId }).from(books).where(eq(books.id, bookId));
		const links = await db.select({ authorId: bookAuthors.authorId }).from(bookAuthors).where(eq(bookAuthors.bookId, bookId));
		expect(book.authorId).toBe(marquez);
		expect(links.map((l) => l.authorId)).toEqual([marquez]);
		expect(await authorCount()).toBe(before);
	});

	it('lists authors differing only by accents or name order as duplicates', async () => {
		const steinbeck = await createAuthor('John Steinbeck');
		const reversed = await createAuthor('Steinbeck John');
		const bronte = await createAuthor('Emily Brontë');
		const plain = await createAuthor('Bronte Emily');

		const groups = (await findDuplicateAuthors()).map((g) => g.authors.map((a) => a.id).sort((a, b) => a - b));

		expect(groups).toContainEqual([steinbeck, reversed]);
		expect(groups).toContainEqual([bronte, plain]);
	});
});
