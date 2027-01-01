import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { and, eq } from 'drizzle-orm';
import { db, books, formats, userBooks } from '#lib/server/db/index.ts';
import { setSetting } from '#lib/server/services/settingsService.ts';
import { addToQueue, importAllPending, importQueueItem, saveSettings } from '#lib/server/services/bookdropService.ts';
import { createUser, seedDefaults, statusIdByKey } from '../helpers/fixtures';

let root: string;
let count = 0;

beforeAll(async () => {
	await seedDefaults();
	root = mkdtempSync(join(tmpdir(), 'bookdrop-import-'));
	await setSetting('storage.ebooks_path', join(root, 'ebooks'));
	await setSetting('storage.covers_path', join(root, 'covers'));
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

/** A file dropped in the user's watched folder, already in the queue */
async function dropped(userId: number): Promise<number> {
	count++;
	const name = `dropped-${count}.pdf`;
	const file = join(root, name);
	writeFileSync(file, `book number ${count}`);
	const item = await addToQueue(file, name, userId, 'watched_folder');
	return item.id;
}

async function statusOf(userId: number, bookId: number): Promise<number | null | undefined> {
	const [row] = await db
		.select({ statusId: userBooks.statusId })
		.from(userBooks)
		.where(and(eq(userBooks.userId, userId), eq(userBooks.bookId, bookId)));
	return row?.statusId;
}

async function formatOf(bookId: number): Promise<number | null> {
	const [row] = await db.select({ formatId: books.formatId }).from(books).where(eq(books.id, bookId));
	return row.formatId;
}

async function formatId(name: string): Promise<number> {
	const [row] = await db.select({ id: formats.id }).from(formats).where(eq(formats.name, name));
	return row.id;
}

describe('BookDrop import defaults', () => {
	it('gives an imported book the default status from the BookDrop settings', async () => {
		const admin = await createUser('bookdrop-status');
		const read = await statusIdByKey('READ');
		await saveSettings({ defaultStatusId: read }, admin);

		const { bookId } = await importQueueItem(await dropped(admin));

		expect(await statusOf(admin, bookId)).toBe(read);
	});

	it('lets the status picked for one book win over the default', async () => {
		const admin = await createUser('bookdrop-picked');
		await saveSettings({ defaultStatusId: await statusIdByKey('READ') }, admin);
		const current = await statusIdByKey('CURRENT');

		const { bookId } = await importQueueItem(await dropped(admin), { statusId: current });

		expect(await statusOf(admin, bookId)).toBe(current);
	});

	it('without a default status leaves a shared book out of the importer\'s own list', async () => {
		const admin = await createUser('bookdrop-nodefault');
		await saveSettings({ defaultStatusId: null }, admin);

		const { bookId } = await importQueueItem(await dropped(admin));

		expect(await statusOf(admin, bookId)).toBeUndefined();
	});

	it('gives an imported book the default format from the BookDrop settings', async () => {
		const admin = await createUser('bookdrop-format');
		const ebook = await formatId('Ebook');
		await saveSettings({ defaultFormatId: ebook }, admin);

		const { bookId } = await importQueueItem(await dropped(admin));

		expect(await formatOf(bookId)).toBe(ebook);
	});
});

describe('BookDrop import all', () => {
	it('imports every pending book, not only the first 100', async () => {
		const admin = await createUser('bookdrop-many');
		for (let i = 0; i < 105; i++) await dropped(admin);

		expect(await importAllPending(admin)).toEqual({ success: 105, failed: 0 });
	});

	it('gives every book of an import all the default status', async () => {
		const admin = await createUser('bookdrop-all-status');
		const read = await statusIdByKey('READ');
		await saveSettings({ defaultStatusId: read }, admin);
		await dropped(admin);
		await dropped(admin);

		await importAllPending(admin);

		const rows = await db.select({ statusId: userBooks.statusId }).from(userBooks).where(eq(userBooks.userId, admin));
		expect(rows.map((r) => r.statusId)).toEqual([read, read]);
	});
});
