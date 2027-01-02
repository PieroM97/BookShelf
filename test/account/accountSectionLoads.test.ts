import { describe, it, expect } from 'vitest';
import { load as accountRoot } from '../../src/routes/account/+page.server.ts';
import { load as profile } from '../../src/routes/account/profile/+page.server.ts';
import { load as security } from '../../src/routes/account/security/+page.server.ts';
import { load as appearance } from '../../src/routes/account/appearance/+page.server.ts';
import { load as notifications } from '../../src/routes/account/notifications/+page.server.ts';
import { load as devices } from '../../src/routes/account/devices/+page.server.ts';
import { load as services } from '../../src/routes/account/services/+page.server.ts';
import { load as sharing } from '../../src/routes/account/sharing/+page.server.ts';
import { load as oldTokens } from '../../src/routes/account/tokens/+page.server.ts';
import { load as oldWidgets } from '../../src/routes/account/widgets/+page.server.ts';
import { createToken } from '#lib/server/services/apiTokenService.ts';
import { createUser } from '../helpers/fixtures';

process.env.SESSION_SECRET = 'a-test-session-secret-that-is-long-enough-1234';

const ev = (user: { id: number; role: string } | null, search = '') =>
	({ locals: { user }, url: new URL(`http://x/account/x${search}`) }) as never;

async function thrown(run: () => unknown): Promise<{ status: number; location: string }> {
	try {
		await run();
	} catch (e) {
		return e as { status: number; location: string };
	}
	throw new Error('load did not throw');
}

describe('account area', () => {
	it('/account opens Profilo', async () => {
		expect(await thrown(() => accountRoot(ev({ id: 1, role: 'member' })))).toMatchObject({ status: 302, location: '/account/profile' });
	});

	it('Profilo sends signed-out visitors to /login and returns the user otherwise', async () => {
		expect(await thrown(() => profile(ev(null)))).toMatchObject({ status: 302, location: '/login' });
		const id = await createUser('profile-user');
		expect(((await profile(ev({ id, role: 'member' }))) as { user: { username: string } }).user.username).toBe('profile-user');
	});
});

describe('Sicurezza', () => {
	it('returns the user tokens and the OIDC linking outcome from the query', async () => {
		const id = await createUser('security-user');
		await createToken(id, 'script');
		const data = (await security(ev({ id, role: 'member' }, '?error=already_linked'))) as { tokens: { name: string }[]; linkingError: string | null };
		expect(data.tokens.map((t) => t.name)).toEqual(['script']);
		expect(data.linkingError).toBe('This identity is already linked to another account');
		expect(((await security(ev({ id, role: 'member' }, '?linked=true'))) as { justLinked: boolean }).justLinked).toBe(true);
	});

	it('sends signed-out visitors to /login', async () => {
		expect(await thrown(() => security(ev(null)))).toMatchObject({ status: 302, location: '/login' });
	});
});

describe('Aspetto e lettura', () => {
	it('returns the preferences and sends signed-out visitors to /login', async () => {
		expect(await thrown(() => appearance(ev(null)))).toMatchObject({ status: 302, location: '/login' });
		const id = await createUser('appearance-user');
		expect(((await appearance(ev({ id, role: 'member' }))) as { preferences: { theme: string } }).preferences.theme).toBe('system');
	});
});

describe('Notifiche', () => {
	it('hides the Audiobookshelf and Hardcover toggles from guests', async () => {
		const id = await createUser('notif-user');
		expect(await notifications(ev({ id, role: 'guest' }))).toMatchObject({ absAvailable: false, hardcoverAvailable: false });
		expect(await notifications(ev({ id, role: 'member' }))).toMatchObject({ hardcoverAvailable: true });
	});

	it('sends signed-out visitors to /login', async () => {
		expect(await thrown(() => notifications(ev(null)))).toMatchObject({ status: 302, location: '/login' });
	});
});

describe('Dispositivi', () => {
	it('sends signed-out visitors to /login', async () => {
		expect(await thrown(() => devices(ev(null)))).toMatchObject({ status: 302, location: '/login' });
	});
});

describe('Servizi collegati', () => {
	it('shows guests no service and members Hardcover (ABS is not set up in tests)', async () => {
		const id = await createUser('services-user');
		expect(await services(ev({ id, role: 'guest' }))).toMatchObject({ absCard: null, hardcoverCard: null });
		const member = (await services(ev({ id, role: 'member' }))) as { absCard: unknown; hardcoverCard: unknown };
		expect(member.absCard).toBeNull();
		expect(member.hardcoverCard).not.toBeNull();
	});

	it('sends signed-out visitors to /login', async () => {
		expect(await thrown(() => services(ev(null)))).toMatchObject({ status: 302, location: '/login' });
	});
});

describe('Condivisione', () => {
	it('lets members but not guests create widgets, and lists shares', async () => {
		const id = await createUser('sharing-user');
		expect(await sharing(ev({ id, role: 'guest' }))).toMatchObject({ canCreate: false });
		const member = (await sharing(ev({ id, role: 'member' }))) as { canCreate: boolean; librarySharing: { myShares: unknown[] } };
		expect(member.canCreate).toBe(true);
		expect(member.librarySharing.myShares).toEqual([]);
	});

	it('sends signed-out visitors to /login', async () => {
		expect(await thrown(() => sharing(ev(null)))).toMatchObject({ status: 302, location: '/login' });
	});
});

describe('old account pages', () => {
	it('send API tokens and widgets to their new sections', async () => {
		const user = { id: 1, role: 'member' };
		expect(await thrown(() => oldTokens(ev(user)))).toMatchObject({ status: 301, location: '/account/security#tokens' });
		expect(await thrown(() => oldWidgets(ev(user)))).toMatchObject({ status: 301, location: '/account/sharing#widgets' });
	});
});
