/**
 * The account area: its sections, where old account links lead now, and which
 * preference fields each preference section owns. Shared by the pages and the server.
 */
import type { MessageKey } from '#lib/i18n/index.ts';
import type { UserPreferencesData } from '#lib/server/services/userPreferencesService.ts';

export type AccountSectionId = 'profile' | 'security' | 'appearance' | 'notifications' | 'devices' | 'services' | 'sharing';

export interface AccountSection {
	id: AccountSectionId;
	path: string;
	labelKey: MessageKey;
}

export const ACCOUNT_SECTIONS: readonly AccountSection[] = [
	{ id: 'profile', path: '/account/profile', labelKey: 'account.navProfile' },
	{ id: 'security', path: '/account/security', labelKey: 'account.navSecurity' },
	{ id: 'appearance', path: '/account/appearance', labelKey: 'account.navAppearance' },
	{ id: 'notifications', path: '/account/notifications', labelKey: 'account.navNotifications' },
	{ id: 'devices', path: '/account/devices', labelKey: 'account.navDevices' },
	{ id: 'services', path: '/account/services', labelKey: 'account.navServices' },
	{ id: 'sharing', path: '/account/sharing', labelKey: 'account.navSharing' }
];

/** Pages that live outside a section's path but belong to it */
const EXTRA_PATHS: Record<string, AccountSectionId> = {
	'/account/hardcover': 'services'
};

export function accountHref(id: AccountSectionId, anchor?: string): string {
	const section = ACCOUNT_SECTIONS.find((s) => s.id === id);
	const path = section ? section.path : '/account';
	return anchor ? `${path}#${anchor}` : path;
}

export function sectionForPath(pathname: string): AccountSectionId | null {
	for (const section of ACCOUNT_SECTIONS) {
		if (pathname === section.path || pathname.startsWith(`${section.path}/`)) return section.id;
	}
	for (const [path, id] of Object.entries(EXTRA_PATHS)) {
		if (pathname === path || pathname.startsWith(`${path}/`)) return id;
	}
	return null;
}

/**
 * Go to the section picked in the narrow-screen picker. If the navigation is cancelled
 * (unsaved changes), the picker goes back to the section still on screen.
 */
export async function goToPickedSection(
	select: { value: string },
	go: (path: string) => Promise<unknown>,
	currentPath: () => string
): Promise<void> {
	if (!select.value) return;
	try {
		await go(select.value);
	} finally {
		select.value = currentPath();
	}
}

/** Where a link to the old /account/settings page leads now */
export function legacySettingsTarget(hash: string, search: string): string {
	const params = new URLSearchParams(search);
	if (params.has('linked') || params.has('error')) {
		return `/account/security${search.startsWith('?') ? search : `?${search}`}#sign-ins`;
	}
	if (hash === '#hardcover' || hash === '#audiobookshelf') {
		return accountHref('services', hash.slice(1));
	}
	return accountHref('appearance');
}

type PreferenceField = keyof UserPreferencesData;

export const APPEARANCE_FIELDS: readonly PreferenceField[] = [
	'theme',
	'accentColor',
	'defaultBooksView',
	'defaultBooksSort',
	'defaultBooksSortOrder',
	'booksPerPage',
	'readerFontFamily',
	'readerFontSize',
	'readerLineHeight',
	'readerTheme'
];

export const NOTIFICATION_FIELDS: readonly PreferenceField[] = [
	'goalReminders',
	'emailNotifications',
	'ntfyTopic',
	'ntfyEnabled',
	'notifyBookAdded',
	'notifyBookCompleted',
	'notifyGoalReached',
	'notifySeriesCompleted',
	'notifyAbsConnection',
	'notifyHardcoverConnection'
];

export function pickFields(prefs: UserPreferencesData, fields: readonly PreferenceField[]): Partial<UserPreferencesData> {
	const picked: Partial<Record<PreferenceField, unknown>> = {};
	for (const field of fields) picked[field] = prefs[field];
	return picked as Partial<UserPreferencesData>;
}

export function hasUnsavedChanges(
	current: UserPreferencesData,
	saved: UserPreferencesData,
	fields: readonly PreferenceField[]
): boolean {
	return fields.some((field) => JSON.stringify(current[field]) !== JSON.stringify(saved[field]));
}
