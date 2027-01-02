import { describe, it, expect } from 'vitest';
import {
	SETTINGS_GROUPS,
	settingsGroupsFor,
	isSettingsPath,
	activeSettingsEntry,
	libraryReturnPath
} from '#lib/utils/settingsNav.ts';
import { en } from '#lib/i18n/messages.ts';

describe('settings navigation', () => {
	it('lists the entries under their headings, in order', () => {
		expect(SETTINGS_GROUPS.map((g) => g.id)).toEqual(['account', 'users', 'library', 'services', 'system']);
		expect(SETTINGS_GROUPS.flatMap((g) => g.entries.map((e) => e.href))).toEqual([
			'/account/profile',
			'/account/security',
			'/account/appearance',
			'/account/notifications',
			'/account/devices',
			'/account/services',
			'/account/sharing',
			'/admin/users',
			'/admin/invite-codes',
			'/admin/settings/registration',
			'/admin/settings/oidc',
			'/admin/settings/email',
			'/admin/settings/general',
			'/admin/settings/storage',
			'/admin/settings/metadata',
			'/admin/settings/import',
			'/admin/bookdrop',
			'/admin/media-sources',
			'/admin/data-cleanup',
			'/admin/settings/opds',
			'/admin/settings/integrations',
			'/admin/abs',
			'/admin/settings/notifications',
			'/admin/widgets',
			'/admin/settings/backups',
			'/admin/settings/ui',
			'/admin/console',
			'/admin/diagnostics',
			'/admin/changelog'
		]);
	});

	it('gives every entry a unique id and an existing label', () => {
		const entries = SETTINGS_GROUPS.flatMap((g) => g.entries);
		expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
		for (const key of [...SETTINGS_GROUPS.map((g) => g.labelKey), ...entries.map((e) => e.labelKey)]) {
			expect(en).toHaveProperty([key]);
		}
	});

	it('shows the admin headings to admins only', () => {
		expect(settingsGroupsFor('admin').map((g) => g.id)).toEqual(['account', 'users', 'library', 'services', 'system']);
		for (const role of ['librarian', 'member', 'viewer', 'guest', undefined]) {
			expect(settingsGroupsFor(role).map((g) => g.id)).toEqual(['account']);
		}
	});

	it('knows which pages belong to the settings area', () => {
		for (const path of ['/account', '/account/profile', '/admin', '/admin/users', '/admin/settings/storage']) {
			expect(isSettingsPath(path), path).toBe(true);
		}
		for (const path of ['/', '/books', '/accounts', '/administrator', '/library']) {
			expect(isSettingsPath(path), path).toBe(false);
		}
	});

	it('highlights the entry of the page on screen', () => {
		expect(activeSettingsEntry('/account/hardcover')).toBe('services');
		expect(activeSettingsEntry('/admin/settings/oidc')).toBe('sso');
		expect(activeSettingsEntry('/admin/settings/storage')).toBe('storage');
		expect(activeSettingsEntry('/admin/settings/notifications')).toBe('pushNotifications');
		expect(activeSettingsEntry('/admin/users')).toBe('users');
		expect(activeSettingsEntry('/admin/settings')).toBeNull();
		expect(activeSettingsEntry('/books')).toBeNull();
	});

	it('remembers library pages, not settings pages, as the way back', () => {
		expect(libraryReturnPath(new URL('http://x/books?genre=3'))).toBe('/books?genre=3');
		expect(libraryReturnPath(new URL('http://x/'))).toBe('/');
		expect(libraryReturnPath(new URL('http://x/account/profile'))).toBeNull();
		expect(libraryReturnPath(new URL('http://x/admin/users'))).toBeNull();
	});
});
