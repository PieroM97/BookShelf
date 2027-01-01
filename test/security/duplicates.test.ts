import { describe, it, expect, beforeAll } from 'vitest';
import { GET } from '../../src/routes/api/books/duplicates/+server.ts';
import { createUser, addBook } from '../helpers/fixtures';

let alice: number;
let bob: number;

async function matches(userId: number, role: string, query: Record<string, string>): Promise<string[]> {
	const url = new URL(`http://x/api/books/duplicates?${new URLSearchParams(query)}`);
	const res = await GET({ url, locals: { user: { id: userId, role } } } as unknown as Parameters<typeof GET>[0]);
	return ((await res.json()).matches as { title: string }[]).map((m) => m.title);
}

beforeAll(async () => {
	alice = await createUser('dupes-alice');
	bob = await createUser('dupes-bob');
	await addBook({ title: 'Quillfeather Private Diaries', ownerId: alice });
	await addBook({ title: 'Quillfeather Public Almanac', ownerId: null });
	await addBook({ title: 'Hyphenated Isbn Atlas', ownerId: alice, isbn13: '978-0-306-40615-7' });
	await addBook({ title: 'Old Isbn Ten Primer', ownerId: alice, isbn10: '0-8044-2957-x' });
});

describe('duplicate search', () => {
	it("never shows a member the titles in someone else's private library", async () => {
		const found = await matches(bob, 'member', { title: 'Quillfeather Private Diaries' });
		expect(found).not.toContain('Quillfeather Private Diaries');
	});

	it('still finds public books and your own', async () => {
		expect(await matches(bob, 'member', { title: 'Quillfeather Public Almanac' })).toContain('Quillfeather Public Almanac');
		expect(await matches(alice, 'member', { title: 'Quillfeather Private Diaries' })).toContain('Quillfeather Private Diaries');
	});

	it('lets admins check the whole catalog', async () => {
		expect(await matches(bob, 'admin', { title: 'Quillfeather Private Diaries' })).toContain('Quillfeather Private Diaries');
	});
});

describe('duplicate search by ISBN (barcode scanner)', () => {
	it('matches an ISBN-13 stored with hyphens', async () => {
		expect(await matches(alice, 'member', { isbn13: '9780306406157' })).toEqual(['Hyphenated Isbn Atlas']);
	});

	it('matches a book that only has the ISBN-10 of the same edition', async () => {
		expect(await matches(alice, 'member', { isbn13: '9780804429573' })).toEqual(['Old Isbn Ten Primer']);
	});

	it("still hides someone else's private book", async () => {
		expect(await matches(bob, 'member', { isbn13: '9780306406157' })).toEqual([]);
	});
});
