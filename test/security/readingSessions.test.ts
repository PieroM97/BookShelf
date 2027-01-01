import { describe, it, expect, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, readingSessions } from '#lib/server/db/index.ts';
import { GET, POST } from '../../src/routes/api/reading-sessions/+server.ts';
import { PATCH, DELETE } from '../../src/routes/api/reading-sessions/[id]/+server.ts';
import { createUser, addBook } from '../helpers/fixtures';

type Event = Parameters<typeof POST>[0];

function localsFor(id: number) {
	return { user: { id, username: `u${id}`, email: `u${id}@test.local`, role: 'member', firstName: null, lastName: null, avatarPath: null } };
}

function event(url: string, userId: number | null, init?: RequestInit, params: Record<string, string> = {}): Event {
	return {
		url: new URL(url),
		request: new Request(url, init),
		params,
		locals: userId ? localsFor(userId) : { user: null }
	} as unknown as Event;
}

/** What SvelteKit's error() throws, or the response the handler returned */
async function statusOf(run: () => Response | Promise<Response>): Promise<number> {
	try {
		return (await run()).status;
	} catch (err) {
		if (typeof err === 'object' && err && 'status' in err) return (err as { status: number }).status;
		throw err;
	}
}

let alice: number;
let bob: number;
let aliceBook: number;
let aliceSession: number;

beforeAll(async () => {
	alice = await createUser('sessions-alice');
	bob = await createUser('sessions-bob');
	aliceBook = await addBook({ title: 'Alice private book', ownerId: alice });

	const res = await POST(
		event('http://x/api/reading-sessions', alice, { method: 'POST', body: JSON.stringify({ bookId: aliceBook, startProgress: 0 }) })
	);
	aliceSession = ((await res.json()) as { sessionId: number }).sessionId;
});

describe('POST /api/reading-sessions', () => {
	it('records the session for the signed-in reader', async () => {
		const [row] = await db.select().from(readingSessions).where(eq(readingSessions.id, aliceSession));
		expect(row.userId).toBe(alice);
	});

	it("refuses a session on a book the reader can't reach", async () => {
		const init = { method: 'POST', body: JSON.stringify({ bookId: aliceBook }) };
		expect(await statusOf(() => POST(event('http://x/api/reading-sessions', bob, init)))).toBe(404);
	});
});

describe('PATCH and DELETE /api/reading-sessions/[id]', () => {
	const patch = (userId: number) =>
		PATCH(
			event(`http://x/api/reading-sessions/${aliceSession}`, userId, { method: 'PATCH', body: JSON.stringify({ endProgress: 10 }) }, { id: String(aliceSession) }) as unknown as Parameters<typeof PATCH>[0]
		);
	const del = (userId: number) =>
		DELETE(event(`http://x/api/reading-sessions/${aliceSession}`, userId, { method: 'DELETE' }, { id: String(aliceSession) }) as unknown as Parameters<typeof DELETE>[0]);

	it("refuses another user's session", async () => {
		expect(await statusOf(() => patch(bob))).toBe(404);
		expect(await statusOf(() => del(bob))).toBe(404);

		const [row] = await db.select().from(readingSessions).where(eq(readingSessions.id, aliceSession));
		expect(row).toBeDefined();
		expect(row.endedAt).toBeNull();
	});

	it('lets the reader end their own session', async () => {
		expect(await statusOf(() => patch(alice))).toBe(200);
		const [row] = await db.select().from(readingSessions).where(eq(readingSessions.id, aliceSession));
		expect(row.endedAt).not.toBeNull();
	});
});

describe('GET /api/reading-sessions', () => {
	it("keeps recent sessions to the viewer's own", async () => {
		const mine = (await (await GET(event('http://x/api/reading-sessions?type=recent', alice))).json()) as unknown[];
		const theirs = (await (await GET(event('http://x/api/reading-sessions?type=recent', bob))).json()) as unknown[];
		expect(mine.length).toBe(1);
		expect(theirs).toEqual([]);
	});

	it("keeps stats to the viewer's own", async () => {
		const stats = (await (await GET(event('http://x/api/reading-sessions?type=stats&startDate=2000-01-01&endDate=2100-12-31', bob))).json()) as {
			totalSessions: number;
		};
		expect(stats.totalSessions).toBe(0);
	});

	it('refuses signed-out requests', async () => {
		expect(await statusOf(() => GET(event('http://x/api/reading-sessions?type=recent', null)))).toBe(401);
	});
});
