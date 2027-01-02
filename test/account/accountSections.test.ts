import { describe, it, expect } from 'vitest';
import {
	ACCOUNT_SECTIONS,
	accountHref,
	sectionForPath,
	legacySettingsTarget,
	goToPickedSection,
	APPEARANCE_FIELDS,
	NOTIFICATION_FIELDS,
	pickFields,
	hasUnsavedChanges
} from '#lib/utils/accountSections.ts';
import { getUserPreferences } from '#lib/server/services/userPreferencesService.ts';
import { createUser } from '../helpers/fixtures';

describe('account sections', () => {
	it('lists the seven sections in sidebar order', () => {
		expect(ACCOUNT_SECTIONS.map((s) => s.path)).toEqual([
			'/account/profile',
			'/account/security',
			'/account/appearance',
			'/account/notifications',
			'/account/devices',
			'/account/services',
			'/account/sharing'
		]);
	});

	it('builds links with an optional anchor', () => {
		expect(accountHref('services', 'hardcover')).toBe('/account/services#hardcover');
		expect(accountHref('security')).toBe('/account/security');
	});

	it('knows which section a path belongs to', () => {
		expect(sectionForPath('/account/devices')).toBe('devices');
		expect(sectionForPath('/account/hardcover')).toBe('services');
		expect(sectionForPath('/account/settings')).toBeNull();
		expect(sectionForPath('/books')).toBeNull();
	});
});

describe('legacySettingsTarget', () => {
	it.each([
		['#hardcover', '', '/account/services#hardcover'],
		['#audiobookshelf', '', '/account/services#audiobookshelf'],
		['', '?linked=true', '/account/security?linked=true#sign-ins'],
		['', '?error=oidc_group_denied&provider=authentik', '/account/security?error=oidc_group_denied&provider=authentik#sign-ins'],
		['', '', '/account/appearance'],
		['#nope', '?foo=1', '/account/appearance']
	])('%s %s → %s', (hash, search, target) => {
		expect(legacySettingsTarget(hash, search)).toBe(target);
	});
});

describe('preference fields', () => {
	it('split the preference cards between the two sections, nothing else', () => {
		expect(APPEARANCE_FIELDS).toEqual([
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
		]);
		expect(NOTIFICATION_FIELDS).toEqual([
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
		]);
	});

	it('pick and compare only the listed fields', async () => {
		const saved = await getUserPreferences(await createUser('fields-user'));
		expect(Object.keys(pickFields(saved, APPEARANCE_FIELDS)).sort()).toEqual([...APPEARANCE_FIELDS].sort());
		const edited = { ...saved, ntfyTopic: 'changed' };
		expect(hasUnsavedChanges(edited, saved, APPEARANCE_FIELDS)).toBe(false);
		expect(hasUnsavedChanges(edited, saved, NOTIFICATION_FIELDS)).toBe(true);
	});
});

describe('goToPickedSection', () => {
	it('puts the picker back on the current section when the navigation is cancelled', async () => {
		const select = { value: '/account/notifications' };
		await goToPickedSection(select, async () => {}, () => '/account/appearance');
		expect(select.value).toBe('/account/appearance');
	});

	it('leaves the picker on the new section when the navigation completes', async () => {
		let current = '/account/appearance';
		const select = { value: '/account/notifications' };
		await goToPickedSection(select, async (path) => { current = path; }, () => current);
		expect(select.value).toBe('/account/notifications');
	});
});
