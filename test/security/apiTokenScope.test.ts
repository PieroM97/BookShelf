import { describe, it, expect, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, apiTokens } from '#lib/server/db/index.ts';
import { authenticateApiToken, createToken, tokenAllowsMethod } from '#lib/server/services/apiTokenService.ts';
import { POST } from '../../src/routes/api/tokens/+server.ts';
import { createUser } from '../helpers/fixtures';

let userId: number;

async function statusOf(run: () => Response | Promise<Response>): Promise<number> {
	try {
		return (await run()).status;
	} catch (err) {
		if (typeof err === 'object' && err && 'status' in err) return (err as { status: number }).status;
		throw err;
	}
}

function create(body: unknown) {
	return POST({
		request: new Request('http://x/api/tokens', { method: 'POST', body: JSON.stringify(body) }),
		locals: { user: { id: userId, role: 'member' } }
	} as unknown as Parameters<typeof POST>[0]);
}

beforeAll(async () => {
	userId = await createUser('token-scope');
});

describe('tokenAllowsMethod', () => {
	it('gives a token without permissions full access', () => {
		expect(tokenAllowsMethod(null, 'DELETE')).toBe(true);
	});

	it('lets a read-only token read and nothing else', () => {
		for (const m of ['GET', 'head', 'OPTIONS']) expect(tokenAllowsMethod(['read'], m)).toBe(true);
		for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) expect(tokenAllowsMethod(['read'], m)).toBe(false);
	});

	it('lets a write token do everything and an empty list nothing', () => {
		expect(tokenAllowsMethod(['write'], 'POST')).toBe(true);
		expect(tokenAllowsMethod([], 'GET')).toBe(false);
	});
});

describe('token permissions', () => {
	it('keeps the permissions a token was created with', async () => {
		const res = await create({ name: 'reader', permissions: ['read', 'read'] });
		const created = await res.json();
		expect(created.permissions).toEqual(['read']);
		const auth = await authenticateApiToken(created.token);
		expect(auth?.user.id).toBe(userId);
		expect(auth?.permissions).toEqual(['read']);
	});

	it('refuses unknown or empty permission lists', async () => {
		expect(await statusOf(() => create({ name: 'bad', permissions: ['admin'] }))).toBe(400);
		expect(await statusOf(() => create({ name: 'bad', permissions: [] }))).toBe(400);
		expect(await statusOf(() => create({ name: 'bad', permissions: 'read' }))).toBe(400);
	});

	it('treats unreadable stored permissions as no access, never full access', async () => {
		const result = await createToken(userId, 'corrupt', ['read'], null);
		expect(result.success).toBe(true);
		await db.update(apiTokens).set({ permissions: '{oops' }).where(eq(apiTokens.name, 'corrupt'));
		const auth = await authenticateApiToken(result.token!);
		expect(auth?.permissions).toEqual([]);
		expect(tokenAllowsMethod(auth!.permissions, 'GET')).toBe(false);
	});
});
