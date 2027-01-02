/**
 * System Settings, one page per section under /admin/settings/[section]: which setting
 * categories each section shows, its label, and the per-section save and discard.
 */
import type { MessageKey } from '#lib/i18n/index.ts';

export const ADMIN_SETTINGS_SECTIONS = [
	'general',
	'storage',
	'metadata',
	'opds',
	'import',
	'registration',
	'email',
	'notifications',
	'integrations',
	'backups',
	'ui'
] as const;

export type AdminSettingsSection = (typeof ADMIN_SETTINGS_SECTIONS)[number];

export function isAdminSettingsSection(value: string): value is AdminSettingsSection {
	return (ADMIN_SETTINGS_SECTIONS as readonly string[]).includes(value);
}

/** Categories `auth` (OIDC page) and `backup` (backup panel) belong to no section */
export const SECTION_CATEGORIES: Record<AdminSettingsSection, readonly string[]> = {
	general: ['library', 'display'],
	storage: ['storage'],
	metadata: ['metadata'],
	opds: ['opds'],
	import: ['import'],
	registration: ['registration'],
	email: ['email'],
	notifications: ['notifications'],
	integrations: ['integrations'],
	backups: [],
	ui: ['ui']
};

export const SECTION_LABEL_KEYS: Record<AdminSettingsSection, MessageKey> = {
	general: 'adminSettings.general',
	storage: 'adminSettings.storage',
	metadata: 'adminSettings.metadata',
	opds: 'settings.opds',
	import: 'adminSettings.import',
	registration: 'settings.registration',
	email: 'settings.email',
	notifications: 'settings.pushNotifications',
	integrations: 'adminSettings.integrations',
	backups: 'adminSettings.backups',
	ui: 'settings.interface'
};

function inSection(section: AdminSettingsSection, key: string, categoryOfKey: Record<string, string>): boolean {
	return SECTION_CATEGORIES[section].includes(categoryOfKey[key]);
}

/** The keys of one section whose edited value differs from the saved one */
export function sectionChanges(
	section: AdminSettingsSection,
	edited: Record<string, string>,
	saved: Record<string, string>,
	categoryOfKey: Record<string, string>
): Record<string, string> {
	const changes: Record<string, string> = {};
	for (const [key, value] of Object.entries(edited)) {
		if (inSection(section, key, categoryOfKey) && value !== saved[key]) changes[key] = value;
	}
	return changes;
}

/** The edits with one section put back to its saved values; the other sections' edits stay */
export function discardSectionChanges(
	section: AdminSettingsSection,
	edited: Record<string, string>,
	saved: Record<string, string>,
	categoryOfKey: Record<string, string>
): Record<string, string> {
	const result = { ...edited };
	for (const key of Object.keys(result)) {
		if (inSection(section, key, categoryOfKey) && key in saved) result[key] = saved[key];
	}
	return result;
}
