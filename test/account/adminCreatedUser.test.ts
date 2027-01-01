import { describe, it, expect } from 'vitest';
import { POST as createUserRoute } from '../../src/routes/api/admin/users/+server.ts';
import { POST as loginRoute } from '../../src/routes/api/auth/login/+server.ts';
import { getSetting } from '#lib/server/services/settingsService.ts';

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

describe('a user an admin creates', () => {
	it('can sign in straight away while email verification is required for signups', async () => {
		expect(await getSetting('registration.require_email_verification')).toBe('true');

		const created = await statusOf(() =>
			createUserRoute({
				request: new Request('http://x/api/admin/users', {
					method: 'POST',
					body: JSON.stringify({
						username: 'made-by-admin',
						email: 'Made.By.Admin@example.com',
						password: 'long-enough-pw',
						role: 'member'
					})
				}),
				locals: { user: { id: 1, role: 'admin' } }
			} as unknown as Parameters<typeof createUserRoute>[0])
		);
		expect(created).toBe(201);

		const login = await statusOf(() =>
			loginRoute({
				request: new Request('http://x/api/auth/login', {
					method: 'POST',
					headers: { 'x-forwarded-for': '203.0.113.7' },
					body: JSON.stringify({ email: 'made.by.admin@example.com', password: 'long-enough-pw' })
				}),
				cookies: cookieJar()
			} as unknown as Parameters<typeof loginRoute>[0])
		);
		expect(login).toBe(200);
	});
});
