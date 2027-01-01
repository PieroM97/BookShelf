import { describe, it, expect, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, sessions, users } from '#lib/server/db/index.ts';
import { deleteUserSessions, hashPassword } from '#lib/server/services/authService.ts';
import { changePassword, deleteUser } from '#lib/server/services/userService.ts';
import { createUser } from '../helpers/fixtures';

let counter = 0;
async function sessionFor(userId: number, extra: Record<string, unknown> = {}): Promise<string> {
	const sid = `test-session-${userId}-${++counter}`;
	const now = new Date().toISOString();
	await db.insert(sessions).values({
		sid,
		expires: new Date(Date.now() + 86_400_000).toISOString(),
		data: JSON.stringify({ userId, ...extra }),
		createdAt: now,
		updatedAt: now
	});
	return sid;
}

const alive = async (sid: string) => !!(await db.select().from(sessions).where(eq(sessions.sid, sid)).get());

describe('deleteUserSessions', () => {
	let one: number;
	let ten: number;

	beforeAll(async () => {
		// Ids whose digits overlap, the case the old LIKE '%"userId":1%' got wrong
		one = await createUser('revoke-one');
		ten = await createUser('revoke-ten');
	});

	it('removes only the sessions of that exact user', async () => {
		const mine = await sessionFor(one, { oidcProviderId: 3 });
		const lookalike = await sessionFor(Number(`${one}0`));
		const other = await sessionFor(ten);
		expect(await deleteUserSessions(one)).toBe(1);
		expect(await alive(mine)).toBe(false);
		expect(await alive(lookalike)).toBe(true);
		expect(await alive(other)).toBe(true);
	});

	it('keeps the session that asked', async () => {
		const here = await sessionFor(ten);
		const elsewhere = await sessionFor(ten);
		expect(await deleteUserSessions(ten, here)).toBeGreaterThanOrEqual(1);
		expect(await alive(here)).toBe(true);
		expect(await alive(elsewhere)).toBe(false);
	});

	it('skips a session row with unreadable data instead of failing', async () => {
		const now = new Date().toISOString();
		await db.insert(sessions).values({ sid: 'broken-session', expires: now, data: '{not json', createdAt: now, updatedAt: now });
		await expect(deleteUserSessions(one)).resolves.toBe(0);
		expect(await alive('broken-session')).toBe(true);
	});
});

describe('password change', () => {
	it('signs out every other browser of the account', async () => {
		const id = await createUser('revoke-changer');
		await db.update(users).set({ password: await hashPassword('old-password-1') }).where(eq(users.id, id));
		const here = await sessionFor(id);
		const stolen = await sessionFor(id);

		const result = await changePassword(id, 'old-password-1', 'new-password-2', here);
		expect(result).toEqual({ success: true, signedOut: 1 });
		expect(await alive(here)).toBe(true);
		expect(await alive(stolen)).toBe(false);
	});

	it('leaves sessions alone when the current password is wrong', async () => {
		const id = await createUser('revoke-wrong');
		await db.update(users).set({ password: await hashPassword('old-password-1') }).where(eq(users.id, id));
		const other = await sessionFor(id);
		expect((await changePassword(id, 'nope', 'new-password-2')).success).toBe(false);
		expect(await alive(other)).toBe(true);
	});
});

describe('deleteUser', () => {
	it("does not sign out users whose id starts with the deleted user's id", async () => {
		const victim = await createUser('revoke-deleted');
		const bystander = await sessionFor(Number(`${victim}1`));
		await sessionFor(victim);
		expect((await deleteUser(victim)).success).toBe(true);
		expect(await alive(bystander)).toBe(true);
	});
});

describe('admin sets a password', () => {
	async function patch(adminId: number, targetId: number, body: Record<string, unknown>, sid?: string) {
		const { PATCH } = await import('../../src/routes/api/admin/users/[id]/+server.ts');
		const request = new Request(`http://x/api/admin/users/${targetId}`, { method: 'PATCH', body: JSON.stringify(body) });
		return PATCH({
			params: { id: String(targetId) },
			request,
			cookies: { get: (name: string) => (name === 'session' ? sid : undefined) },
			locals: { user: { id: adminId, role: 'admin', username: 'admin' } }
		} as unknown as Parameters<typeof PATCH>[0]);
	}

	it('signs the member out everywhere', async () => {
		const admin = await createUser('revoke-admin');
		const member = await createUser('revoke-member');
		const memberSession = await sessionFor(member);
		expect((await patch(admin, member, { password: 'brand-new-pass' })).status).toBe(200);
		expect(await alive(memberSession)).toBe(false);
	});

	it('lets an admin edit their own account, keeping this browser', async () => {
		const admin = await createUser('revoke-self-admin');
		const here = await sessionFor(admin);
		const elsewhere = await sessionFor(admin);
		expect((await patch(admin, admin, { firstName: 'Ada', password: 'brand-new-pass' }, here)).status).toBe(200);
		expect(await alive(here)).toBe(true);
		expect(await alive(elsewhere)).toBe(false);
	});
});
