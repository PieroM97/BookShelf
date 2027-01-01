import { describe, it, expect, beforeAll } from 'vitest';
import { randomBytes } from 'crypto';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { koreaderUsers } from '#lib/server/db/schema.ts';
import { authenticateKoreader, md5Hash, upsertKoreaderUser } from '#lib/server/services/koreaderService.ts';
import { rememberClientAddress } from '#lib/server/middleware/rateLimiter.ts';
import { GET as settingsGET } from '../../src/routes/api/koreader/settings/+server.ts';
import { GET as authGET } from '../../src/routes/api/koreader/users/auth/+server.ts';
import { createUser } from '../helpers/fixtures';

const PASSWORD = 'reader-secret-1';
let userId: number;

function koreaderRequest(key: string, ip = `client-${randomBytes(4).toString('hex')}`): Request {
	const request = new Request('http://x/api/koreader/users/auth', { headers: { 'x-auth-user': 'kindle-reader', 'x-auth-key': key } });
	rememberClientAddress(request, ip);
	return request;
}

beforeAll(async () => {
	userId = await createUser('koreader-owner');
	await upsertKoreaderUser(userId, 'kindle-reader', PASSWORD);
});

describe('KOReader credentials', () => {
	it('keeps no readable copy of the password', async () => {
		const row = await db.select().from(koreaderUsers).where(eq(koreaderUsers.userId, userId)).get();
		expect(row).toBeDefined();
		expect(Object.values(row!)).not.toContain(PASSWORD);
	});

	it('never sends the password back to the settings page', async () => {
		const res = await settingsGET({
			locals: { user: { id: userId, role: 'member' } }
		} as unknown as Parameters<typeof settingsGET>[0]);
		const body = await res.json();
		expect(body.configured).toBe(true);
		expect(JSON.stringify(body)).not.toContain(PASSWORD);
		expect(body).not.toHaveProperty('password');
	});
});

describe('KOReader sign-in', () => {
	it('accepts the MD5 of the password, in either case', async () => {
		expect(await authenticateKoreader(koreaderRequest(md5Hash(PASSWORD)))).toEqual({ ok: true, userId });
		expect((await authenticateKoreader(koreaderRequest(md5Hash(PASSWORD).toUpperCase()))).ok).toBe(true);
	});

	it('refuses a wrong key', async () => {
		const res = await authGET({ request: koreaderRequest(md5Hash('wrong')) } as unknown as Parameters<typeof authGET>[0]);
		expect(res.status).toBe(401);
	});

	it('stops answering an address after 20 wrong keys, even with the right one', async () => {
		const ip = `client-${randomBytes(4).toString('hex')}`;
		for (let i = 0; i < 21; i++) await authenticateKoreader(koreaderRequest(md5Hash(`guess-${i}`), ip));
		const res = await authGET({ request: koreaderRequest(md5Hash(PASSWORD), ip) } as unknown as Parameters<typeof authGET>[0]);
		expect(res.status).toBe(429);
		expect(res.headers.get('Retry-After')).toBe('900');
		// Another address is unaffected
		expect((await authenticateKoreader(koreaderRequest(md5Hash(PASSWORD)))).ok).toBe(true);
	});

	it('does not count successful syncs toward the limit', async () => {
		const ip = `client-${randomBytes(4).toString('hex')}`;
		for (let i = 0; i < 30; i++) expect((await authenticateKoreader(koreaderRequest(md5Hash(PASSWORD), ip))).ok).toBe(true);
	});
});
