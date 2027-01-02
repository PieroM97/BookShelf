import { describe, it, expect } from 'vitest';
import { load as settingsRoot } from '../../src/routes/admin/settings/+page.server.ts';
import { load as settingsSection } from '../../src/routes/admin/settings/[section]/+page.server.ts';

const ev = (user: { id: number; role: string } | null, section = 'general') =>
	({ locals: { user }, params: { section }, url: new URL(`http://x/admin/settings/${section}`) }) as never;

async function thrown(run: () => unknown): Promise<{ status: number; location?: string }> {
	try {
		await run();
	} catch (e) {
		return e as { status: number; location?: string };
	}
	throw new Error('load did not throw');
}

describe('System Settings pages', () => {
	it('/admin/settings opens General', async () => {
		expect(await thrown(() => settingsRoot(ev({ id: 1, role: 'admin' })))).toMatchObject({ status: 302, location: '/admin/settings/general' });
	});

	it('keeps signed-out visitors and non-admins out', async () => {
		expect(await thrown(() => settingsSection(ev(null, 'storage')))).toMatchObject({ status: 302, location: '/login' });
		expect(await thrown(() => settingsSection(ev({ id: 1, role: 'member' }, 'storage')))).toMatchObject({ status: 302, location: '/' });
	});

	it('answers 404 for a section that does not exist', async () => {
		expect(await thrown(() => settingsSection(ev({ id: 1, role: 'admin' }, 'nope')))).toMatchObject({ status: 404 });
		expect(await thrown(() => settingsSection(ev({ id: 1, role: 'admin' }, 'oidc')))).toMatchObject({ status: 404 });
	});

	it('returns the section with the settings', async () => {
		const data = (await settingsSection(ev({ id: 1, role: 'admin' }, 'storage'))) as { section: string; settings: Record<string, unknown[]> };
		expect(data.section).toBe('storage');
		expect(Array.isArray(data.settings.storage)).toBe(true);
	});
});
