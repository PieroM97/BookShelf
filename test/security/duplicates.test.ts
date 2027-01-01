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
