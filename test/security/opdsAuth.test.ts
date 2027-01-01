import { describe, it, expect, afterEach } from 'vitest';
import { randomBytes } from 'crypto';
import { eq } from 'drizzle-orm';
import { db, users } from '#lib/server/db/index.ts';
import { hashPassword } from '#lib/server/services/authService.ts';
import { createToken } from '#lib/server/services/apiTokenService.ts';
import { setSetting } from '#lib/server/services/settingsService.ts';
import { LOCAL_LOGIN_DISABLED_KEY } from '#lib/server/services/localLoginService.ts';
import { authenticateOpds } from '#lib/server/services/opdsAuthService.ts';
import { rememberClientAddress } from '#lib/server/middleware/rateLimiter.ts';

const PASSWORD = 'correct horse: battery staple';

async function createReader(name: string, extra: Partial<typeof users.$inferInsert> = {}): Promise<{ id: number; email: string }> {
	const email = `${name}@test.local`;
	const [row] = await db
		.insert(users)
		.values({ username: name, email, password: await hashPassword(PASSWORD), role: 'member', emailVerified: true, ...extra })
		.returning({ id: users.id });
	return { id: row.id, email };
}

/** Each test comes from its own address, so the per-IP limit of one test never blocks another */
function opdsRequest(email: string, password: string, ip = `client-${randomBytes(4).toString('hex')}`): Request {
	const basic = Buffer.from(`${email}:${password}`, 'utf8').toString('base64');
	const request = new Request('http://x/opds', { headers: { Authorization: `Basic ${basic}` } });
	rememberClientAddress(request, ip); // what the hook does for every request
	return request;
}

afterEach(async () => {
	await setSetting(LOCAL_LOGIN_DISABLED_KEY, 'false');
	await setSetting('registration.require_email_verification', 'true'); // the default
});

describe('OPDS Basic Auth', () => {
	it('signs in with the right password, colons included', async () => {
		const reader = await createReader('opds-ok');
		expect((await authenticateOpds(opdsRequest(reader.email, PASSWORD)))?.id).toBe(reader.id);
	});

	it('counts wrong passwords toward the account lockout', async () => {
		const reader = await createReader('opds-lockout');
		for (let i = 0; i < 5; i++) {
			expect(await authenticateOpds(opdsRequest(reader.email, 'wrong'))).toBeNull();
		}
		const [row] = await db.select().from(users).where(eq(users.id, reader.id));
		expect(row.lockoutUntil).not.toBeNull();
		expect(await authenticateOpds(opdsRequest(reader.email, PASSWORD))).toBeNull();
	});

	it('blocks an address after too many failures, before any password check', async () => {
		const reader = await createReader('opds-limit');
		const ip = `client-${randomBytes(4).toString('hex')}`;
		// Spread over made-up accounts so no account lockout is involved
		for (let i = 0; i < 11; i++) {
			await authenticateOpds(opdsRequest(`nobody-${i}@test.local`, 'wrong', ip));
		}
		expect(await authenticateOpds(opdsRequest(reader.email, PASSWORD, ip))).toBeNull();
		expect((await authenticateOpds(opdsRequest(reader.email, PASSWORD)))?.id).toBe(reader.id);
	});

	it('refuses passwords while password sign-in is off, but takes an API token', async () => {
		const reader = await createReader('opds-sso');
		const { token } = await createToken(reader.id, 'e-reader');
		await setSetting(LOCAL_LOGIN_DISABLED_KEY, 'true');

		expect(await authenticateOpds(opdsRequest(reader.email, PASSWORD))).toBeNull();
		expect((await authenticateOpds(opdsRequest('any-name', token!)))?.id).toBe(reader.id);
	});

	it('refuses accounts waiting for approval or rejected', async () => {
		const pending = await createReader('opds-pending', { approvalStatus: 'pending' });
		const rejected = await createReader('opds-rejected', { approvalStatus: 'rejected' });
		expect(await authenticateOpds(opdsRequest(pending.email, PASSWORD))).toBeNull();
		expect(await authenticateOpds(opdsRequest(rejected.email, PASSWORD))).toBeNull();
	});

	it('refuses unverified emails when verification is required', async () => {
		const reader = await createReader('opds-unverified', { emailVerified: false });
		await setSetting('registration.require_email_verification', 'true');
		expect(await authenticateOpds(opdsRequest(reader.email, PASSWORD))).toBeNull();
	});
});
