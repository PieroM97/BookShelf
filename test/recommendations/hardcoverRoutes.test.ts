import { describe, it, expect, beforeAll } from 'vitest';
import { db, hardcoverSimilar } from '#lib/server/db/index.ts';
import { setSettings } from '#lib/server/services/settingsService.ts';
import { GET } from '../../src/routes/api/books/[id]/suggestions/hardcover/+server.ts';
import { POST } from '../../src/routes/api/books/[id]/suggestions/hardcover/add/+server.ts';
import { seedDefaults, createUser, addBook } from '../helpers/fixtures';

type GetEvent = Parameters<typeof GET>[0];
type PostEvent = Parameters<typeof POST>[0];

let n = 0;
const newUser = () => createUser(`hcroute${++n}`);

function localsFor(id: number | null, role = 'member') {
	return id === null
		? { user: null }
		: { user: { id, username: `u${id}`, email: `u${id}@test.local`, role, firstName: null, lastName: null, avatarPath: null } };
}

const getEvent = (id: string, userId: number | null) => ({ params: { id }, locals: localsFor(userId) }) as unknown as GetEvent;
const postEvent = (id: string, userId: number | null, body: string, role = 'member') =>
	({ params: { id }, locals: localsFor(userId, role), request: new Request('http://x', { method: 'POST', body }) }) as unknown as PostEvent;

/** What SvelteKit's error() throws, or the response the handler returned */
async function statusOf(run: () => Response | Promise<Response>): Promise<number> {
	try {
		return (await run()).status;
	} catch (err) {
		if (typeof err === 'object' && err && 'status' in err) return (err as { status: number }).status;
		throw err;
	}
}

const saved = (id: number, title: string) => ({
	id,
	slug: `s-${id}`,
	title,
	altTitles: [],
	authors: [`Writer ${id}`],
	year: 1999,
	description: null,
	coverUrl: null,
	isbn13: null,
	isbn10: null,
	seriesName: null,
	seriesPosition: null,
	score: 5
});

/** A book with a fresh saved Hardcover list, so no request leaves the test */
async function bookWithList(owner: number, items = [saved(70, 'Seventy')]) {
	const b = await addBook({ title: `Route src ${++n}`, ownerId: owner });
	await db.insert(hardcoverSimilar).values({ bookId: b, hardcoverBookId: 1, outcome: 'ok', suggestions: JSON.stringify(items), fetchedAt: new Date().toISOString() });
	return b;
}

beforeAll(async () => {
	await seedDefaults();
	await setSettings({ 'metadata.hardcover_enabled': 'true', 'metadata.hardcover_api_key': 'tok' });
});

describe('GET /api/books/[id]/suggestions/hardcover', () => {
	it('answers 401 signed out, 400 for a non-numeric id, 404 for a book the viewer cannot see', async () => {
		const u = await newUser();
		const other = await newUser();
		const hidden = await bookWithList(other);
		expect(await statusOf(() => GET(getEvent(String(hidden), null)))).toBe(401);
		expect(await statusOf(() => GET(getEvent('abc', u)))).toBe(400);
		expect(await statusOf(() => GET(getEvent(String(hidden), u)))).toBe(404);
	});

	it('answers 200 with the viewer’s list', async () => {
		const u = await newUser();
		const b = await bookWithList(u);
		const res = await GET(getEvent(String(b), u));
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual([{ hardcoverId: 70, title: 'Seventy', authors: ['Writer 70'], coverUrl: null, year: 1999, url: 'https://hardcover.app/books/s-70' }]);
	});
});

describe('POST /api/books/[id]/suggestions/hardcover/add', () => {
	it('answers 401 signed out and 403 without ADD_BOOKS', async () => {
		const u = await newUser();
		const b = await bookWithList(u);
		expect(await statusOf(() => POST(postEvent(String(b), null, '{"hardcoverId":70}')))).toBe(401);
		expect(await statusOf(() => POST(postEvent(String(b), u, '{"hardcoverId":70}', 'viewer')))).toBe(403);
	});

	it.each([
		['invalid JSON', '{'],
		['a missing id', '{}'],
		['a non-integer id', '{"hardcoverId":"70"}'],
		['a negative id', '{"hardcoverId":-1}'],
		['an extra field', '{"hardcoverId":70,"title":"X"}'],
		['an array', '[70]']
	])('answers 400 for %s', async (_label, body) => {
		const u = await newUser();
		const b = await bookWithList(u);
		expect(await statusOf(() => POST(postEvent(String(b), u, body)))).toBe(400);
	});

	it('answers 404 for a book the viewer cannot see and for an id not in the list', async () => {
		const u = await newUser();
		const other = await newUser();
		const hidden = await bookWithList(other);
		const mine = await bookWithList(u);
		expect(await statusOf(() => POST(postEvent(String(hidden), u, '{"hardcoverId":70}')))).toBe(404);
		expect(await statusOf(() => POST(postEvent(String(mine), u, '{"hardcoverId":71}')))).toBe(404);
	});

	it('answers 201 when it adds the book, then 200 with the same book', async () => {
		const u = await newUser();
		const b = await bookWithList(u, [saved(72, 'Seventy-two')]);
		const first = await POST(postEvent(String(b), u, '{"hardcoverId":72}'));
		expect(first.status).toBe(201);
		const created = await first.json();
		expect(created).toMatchObject({ created: true, book: { title: 'Seventy-two' } });
		const again = await POST(postEvent(String(b), u, '{"hardcoverId":72}'));
		expect(again.status).toBe(200);
		expect(await again.json()).toEqual({ created: false, book: created.book });
	});
});
