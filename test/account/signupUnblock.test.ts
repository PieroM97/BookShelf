import { describe, it, expect, beforeAll } from 'vitest';
import { POST as signupRoute, GET as signupInfoRoute } from '../../src/routes/api/auth/signup/+server.ts';
import { POST as loginRoute } from '../../src/routes/api/auth/login/+server.ts';
import { PATCH as adminUserRoute } from '../../src/routes/api/admin/users/[id]/+server.ts';
import { POST as approvalsRoute } from '../../src/routes/api/admin/pending-approvals/+server.ts';
import { getUsers } from '#lib/server/services/userService.ts';
import { setSetting } from '#lib/server/services/settingsService.ts';

const EMAIL = 'signed.up@example.com';
const PASSWORD = 'long-enough-pw';
const admin = { user: { id: 1, role: 'admin' } };

async function statusOf(run: () => Response | Promise<Response>): Promise<number> {
	try {
		return (await run()).status;
	} catch (err) {
		if (typeof err === 'object' && err && 'status' in err) return (err as { status: number }).status;
		throw err;
	}
}

function cookieJar() {
	const jar = new Map<string, string>();
	return {
		get: (name: string) => jar.get(name),
		set: (name: string, value: string) => void jar.set(name, value),
		delete: (name: string) => void jar.delete(name),
		getAll: () => [...jar].map(([name, value]) => ({ name, value }))
	};
}

function login() {
	return statusOf(() =>
		loginRoute({
			request: new Request('http://x/api/auth/login', {
				method: 'POST',
				headers: { 'x-forwarded-for': '203.0.113.9' },
				body: JSON.stringify({ email: EMAIL, password: PASSWORD })
			}),
			cookies: cookieJar()
		} as unknown as Parameters<typeof loginRoute>[0])
	);
}

function patchUser(id: number, body: unknown, locals: unknown = admin) {
	return statusOf(() =>
		adminUserRoute({
			params: { id: String(id) },
			request: new Request(`http://x/api/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
			locals,
			cookies: cookieJar()
		} as unknown as Parameters<typeof adminUserRoute>[0])
	);
}

async function signedUpUser() {
	const { users } = await getUsers({ search: 'signed-up' });
	return users[0];
}

beforeAll(async () => {
	// pomme's registration settings: public signup, email verification and admin approval, no SMTP
	await setSetting('registration.allow_signup', 'true');
	await setSetting('registration.require_admin_approval', 'true');

	const status = await statusOf(() =>
		signupRoute({
			request: new Request('http://x/api/auth/signup', {
				method: 'POST',
				headers: { 'x-forwarded-for': '203.0.113.9' },
				body: JSON.stringify({ username: 'signed-up', email: EMAIL, password: PASSWORD })
			}),
			url: new URL('http://x/api/auth/signup')
		} as unknown as Parameters<typeof signupRoute>[0])
	);
	expect(status).toBe(200);
});

describe('an account made on the signup page, with no email server', () => {
	it('says no email server is set up', async () => {
		const res = await signupInfoRoute({} as Parameters<typeof signupInfoRoute>[0]);
		expect((await res.json()).emailConfigured).toBe(false);
	});

	it('shows admins that its email is unverified and it awaits approval', async () => {
		const user = await signedUpUser();
		expect(user.emailVerified).toBe(false);
		expect(user.approvalStatus).toBe('pending');
	});

	it('only an admin can mark its email verified', async () => {
		const user = await signedUpUser();
		expect(await patchUser(user.id, { action: 'verifyEmail' }, { user: { id: 2, role: 'member' } })).toBe(403);
		expect((await signedUpUser()).emailVerified).toBe(false);
	});

	it('signs in once an admin verifies its email and approves it', async () => {
		const user = await signedUpUser();
		expect(await login()).toBe(403);

		expect(await patchUser(user.id, { action: 'verifyEmail' })).toBe(200);
		expect((await signedUpUser()).emailVerified).toBe(true);

		const approved = await statusOf(() =>
			approvalsRoute({
				request: new Request('http://x/api/admin/pending-approvals', {
					method: 'POST',
					body: JSON.stringify({ userId: user.id, action: 'approve' })
				}),
				locals: admin
			} as unknown as Parameters<typeof approvalsRoute>[0])
		);
		expect(approved).toBe(200);
		expect((await signedUpUser()).approvalStatus).toBe('approved');

		expect(await login()).toBe(200);
	});
});
