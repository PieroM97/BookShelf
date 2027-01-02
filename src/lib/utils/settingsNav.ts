/**
 * The settings area's sidebar: its headings and entries, which page is on screen, and
 * which pages count as settings (the root layout swaps the library sidebar for this one).
 */
import type { MessageKey } from '#lib/i18n/index.ts';
import { ACCOUNT_SECTIONS, sectionForPath } from '#lib/utils/accountSections.ts';
import { SECTION_LABEL_KEYS, type AdminSettingsSection } from '#lib/utils/adminSettingsSections.ts';

export type SettingsGroupId = 'account' | 'users' | 'library' | 'services' | 'system';

export interface SettingsNavEntry {
	id: string;
	href: string;
	labelKey: MessageKey;
}

export interface SettingsNavGroup {
	id: SettingsGroupId;
	labelKey: MessageKey;
	adminOnly: boolean;
	entries: readonly SettingsNavEntry[];
}

function page(id: string, href: string, labelKey: MessageKey): SettingsNavEntry {
	return { id, href, labelKey };
}

/** An entry for one System Settings section; its id defaults to the section's */
function section(name: AdminSettingsSection, id: string = name): SettingsNavEntry {
	return { id, href: `/admin/settings/${name}`, labelKey: SECTION_LABEL_KEYS[name] };
}

export const SETTINGS_GROUPS: readonly SettingsNavGroup[] = [
	{
		id: 'account',
		labelKey: 'settings.groupAccount',
		adminOnly: false,
		entries: ACCOUNT_SECTIONS.map((s) => page(s.id, s.path, s.labelKey))
	},
	{
		id: 'users',
		labelKey: 'settings.groupUsers',
		adminOnly: true,
		entries: [
			page('users', '/admin/users', 'nav.users'),
			page('invites', '/admin/invite-codes', 'nav.inviteCodes'),
			section('registration'),
			page('sso', '/admin/settings/oidc', 'settings.sso'),
			section('email')
		]
	},
	{
		id: 'library',
		labelKey: 'settings.groupLibrary',
		adminOnly: true,
		entries: [
			section('general'),
			section('storage'),
			section('metadata'),
			section('import'),
			page('bookdrop', '/admin/bookdrop', 'nav.bookdrop'),
			page('mediaSources', '/admin/media-sources', 'nav.mediaSources'),
			page('dataCleanup', '/admin/data-cleanup', 'nav.dataCleanup')
		]
	},
	{
		id: 'services',
		labelKey: 'settings.groupServices',
		adminOnly: true,
		entries: [
			section('opds'),
			section('integrations'),
			page('absSync', '/admin/abs', 'top.absSync'),
			section('notifications', 'pushNotifications'),
			page('widgets', '/admin/widgets', 'top.widgets')
		]
	},
	{
		id: 'system',
		labelKey: 'settings.groupSystem',
		adminOnly: true,
		entries: [
			section('backups'),
			section('ui', 'interface'),
			page('console', '/admin/console', 'top.console'),
			page('diagnostics', '/admin/diagnostics', 'nav.diagnostics'),
			page('changelog', '/admin/changelog', 'changelog.title')
		]
	}
];

export function settingsGroupsFor(role: string | undefined): readonly SettingsNavGroup[] {
	return role === 'admin' ? SETTINGS_GROUPS : SETTINGS_GROUPS.filter((g) => !g.adminOnly);
}

function within(pathname: string, base: string): boolean {
	return pathname === base || pathname.startsWith(`${base}/`);
}

export function isSettingsPath(pathname: string): boolean {
	return within(pathname, '/account') || within(pathname, '/admin');
}

export function activeSettingsEntry(pathname: string): string | null {
	if (within(pathname, '/account')) return sectionForPath(pathname);
	for (const group of SETTINGS_GROUPS) {
		for (const entry of group.entries) {
			if (within(pathname, entry.href)) return entry.id;
		}
	}
	return null;
}

/** Where "back to books" leads after visiting this page, or null for a settings page */
export function libraryReturnPath(url: URL): string | null {
	return isSettingsPath(url.pathname) ? null : url.pathname + url.search;
}
