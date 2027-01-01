import { describe, it, expect, afterEach } from 'vitest';
import { existsSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { randomBytes } from 'crypto';
import { eq } from 'drizzle-orm';
import { db, books } from '#lib/server/db/index.ts';
import { upsertKoboSettings } from '#lib/server/services/koboService.ts';
import { resolveInside, isSafeCoverUrl } from '#lib/server/utils/safePath.ts';
import { GET as koboThumbnail } from '../../src/routes/api/kobo/[token]/v1/books/[imageId]/thumbnail/[width]/[height]/[...rest]/+server.ts';
import { PUT as putBookdropSettings } from '../../src/routes/api/bookdrop/settings/+server.ts';
import { POST as postImportEbooks, DELETE as deleteImportEbooks } from '../../src/routes/api/import/ebooks/+server.ts';
import { createUser } from '../helpers/fixtures';

/** What SvelteKit's error() throws, or the response the handler returned */
async function statusOf(run: () => Response | Promise<Response>): Promise<number> {
	try {
		return (await run()).status;
	} catch (err) {
		if (typeof err === 'object' && err && 'status' in err) return (err as { status: number }).status;
		throw err;
	}
}

function localsFor(id: number, role: string) {
	return { user: { id, username: `u${id}`, email: `u${id}@test.local`, role, firstName: null, lastName: null, avatarPath: null } };
}

describe('resolveInside', () => {
	const base = resolve('/srv/covers');

	it('keeps paths inside the base folder', () => {
		expect(resolveInside(base, 'a.jpg')).toBe(join(base, 'a.jpg'));
		expect(resolveInside(base, 'sub/dir/a.jpg')).toBe(join(base, 'sub/dir/a.jpg'));
		expect(resolveInside(base, 'sub/../a.jpg')).toBe(join(base, 'a.jpg'));
		expect(resolveInside(base, '..cover.jpg')).toBe(join(base, '..cover.jpg'));
	});

	it('refuses paths that leave the base folder', () => {
		expect(resolveInside(base, '../etc/passwd')).toBeNull();
		expect(resolveInside(base, '../../../proc/self/environ')).toBeNull();
		expect(resolveInside(base, 'sub/../../x')).toBeNull();
		expect(resolveInside(base, '/etc/passwd')).toBeNull();
		expect(resolveInside(base, '..')).toBeNull();
		expect(resolveInside(base, '')).toBeNull();
		expect(resolveInside(base, 'a\0.jpg')).toBeNull();
	});
});

describe('isSafeCoverUrl', () => {
	it('accepts stored covers and web addresses', () => {
		expect(isSafeCoverUrl('/covers/abc.jpg')).toBe(true);
		expect(isSafeCoverUrl('/covers/Author/Title/cover.png')).toBe(true);
		expect(isSafeCoverUrl('https://covers.openlibrary.org/b/id/1-L.jpg')).toBe(true);
		expect(isSafeCoverUrl('http://example.com/c.jpg')).toBe(true);
	});

	it('refuses anything that could name another file', () => {
		expect(isSafeCoverUrl('../../../proc/self/environ')).toBe(false);
		expect(isSafeCoverUrl('/covers/../../data/bookshelf.sqlite')).toBe(false);
		expect(isSafeCoverUrl('/covers/a/..\\..\\x')).toBe(false);
		expect(isSafeCoverUrl('/etc/passwd')).toBe(false);
		expect(isSafeCoverUrl('file:///etc/passwd')).toBe(false);
		expect(isSafeCoverUrl('javascript:alert(1)')).toBe(false);
		expect(isSafeCoverUrl('/covers/a\0.jpg')).toBe(false);
	});
});

describe('Kobo thumbnail', () => {
	it('does not serve files outside the covers folder', async () => {
		const u = await createUser('kobo-traversal');
		const { token } = await upsertKoboSettings(u);
		const now = new Date().toISOString();
		const [book] = await db
			.insert(books)
			.values({ title: 'x', ownerId: u, coverImageUrl: '../../package.json', createdAt: now, updatedAt: now })
			.returning({ id: books.id });

		const event = {
			params: { token, imageId: String(book.id), width: '1', height: '1', rest: 'false/image.jpg' },
			fetch
		} as unknown as Parameters<typeof koboThumbnail>[0];

		expect(await statusOf(() => koboThumbnail(event))).toBe(404);
		await db.delete(books).where(eq(books.id, book.id));
	});
});

describe('PUT /api/bookdrop/settings', () => {
	const body = JSON.stringify({ folderPath: '/', enabled: false, afterSkip: 'delete' });
	const eventFor = (id: number, role: string) =>
		({
			request: new Request('http://x/api/bookdrop/settings', { method: 'PUT', body }),
			locals: localsFor(id, role)
		}) as unknown as Parameters<typeof putBookdropSettings>[0];

	it('refuses members, who could otherwise point it at any server folder', async () => {
		const u = await createUser('bookdrop-member');
		expect(await statusOf(() => putBookdropSettings(eventFor(u, 'member')))).toBe(403);
	});

	it('refuses guests', async () => {
		const u = await createUser('bookdrop-guest');
		expect(await statusOf(() => putBookdropSettings(eventFor(u, 'guest')))).toBe(403);
	});

	it('lets admins save the folder', async () => {
		const u = await createUser('bookdrop-admin');
		expect(await statusOf(() => putBookdropSettings(eventFor(u, 'admin')))).toBe(200);
	});
});

describe('POST /api/import/ebooks', () => {
	let sessionIds: string[] = [];
	let strays: string[] = [];
	afterEach(async () => {
		for (const sessionId of sessionIds) {
			const url = new URL(`http://x/api/import/ebooks?sessionId=${sessionId}`);
			await deleteImportEbooks({ url, locals: localsFor(1, 'admin') } as unknown as Parameters<typeof deleteImportEbooks>[0]);
		}
		for (const file of strays) if (existsSync(file)) rmSync(file);
		sessionIds = [];
		strays = [];
	});

	it('keeps the uploaded file inside the upload folder whatever its name', async () => {
		const u = await createUser('import-traversal');
		const name = `bookshelf-traversal-${randomBytes(6).toString('hex')}.mobi`; // read by filename only, so it is kept
		const escaped = join(tmpdir(), name);
		strays.push(escaped, join('/tmp', name));

		// Three "..": the old temp name "<hex>_<uploaded name>" turned the first into a "<hex>_.."
		// folder, the next two climbed from /tmp/bookshelf-uploads up to /tmp
		const form = new FormData();
		form.append('files', new File([Buffer.from('not really an ebook')], `../../../${name}`));
		const request = new Request('http://x/api/import/ebooks', { method: 'POST', body: form });

		const res = await postImportEbooks({ request, locals: localsFor(u, 'admin') } as unknown as Parameters<typeof postImportEbooks>[0]);
		const { sessionId, books: preview } = (await res.json()) as { sessionId: string; books: { originalFilename: string }[] };
		sessionIds.push(sessionId);

		expect(res.status).toBe(200);
		expect(preview[0].originalFilename).toBe(`../../../${name}`);
		expect(existsSync(join('/tmp', name))).toBe(false);
		expect(existsSync(escaped)).toBe(false);
	});
});
