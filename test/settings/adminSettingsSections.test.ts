import { describe, it, expect } from 'vitest';
import {
	ADMIN_SETTINGS_SECTIONS,
	SECTION_CATEGORIES,
	SECTION_LABEL_KEYS,
	isAdminSettingsSection,
	sectionChanges,
	discardSectionChanges
} from '#lib/utils/adminSettingsSections.ts';
import { en } from '#lib/i18n/messages.ts';

const cat = { 'library.a': 'library', 'display.b': 'display', 'storage.c': 'storage' };
const saved = { 'library.a': '1', 'display.b': '2', 'storage.c': '3' };
const edited = { 'library.a': 'x', 'display.b': '2', 'storage.c': 'y' };

describe('System Settings sections', () => {
	it("sends only the open section's changed keys", () => {
		expect(sectionChanges('general', edited, saved, cat)).toEqual({ 'library.a': 'x' });
		expect(sectionChanges('storage', edited, saved, cat)).toEqual({ 'storage.c': 'y' });
		expect(sectionChanges('general', saved, saved, cat)).toEqual({});
		expect(sectionChanges('backups', edited, saved, cat)).toEqual({});
	});

	it("discards one section and keeps the others' edits", () => {
		const before = { ...edited };
		expect(discardSectionChanges('general', edited, saved, cat)).toEqual({ 'library.a': '1', 'display.b': '2', 'storage.c': 'y' });
		expect(edited).toEqual(before);
	});

	it('knows its sections', () => {
		expect(ADMIN_SETTINGS_SECTIONS).toHaveLength(11);
		expect(isAdminSettingsSection('storage')).toBe(true);
		expect(isAdminSettingsSection('oidc')).toBe(false);
		expect(isAdminSettingsSection('__proto__')).toBe(false);
	});

	it('maps sections to the categories of the old tabs', () => {
		expect(SECTION_CATEGORIES.general).toEqual(['library', 'display']);
		expect(SECTION_CATEGORIES.backups).toEqual([]);
		expect(SECTION_CATEGORIES.integrations).toEqual(['integrations']);
		const all = Object.values(SECTION_CATEGORIES).flat();
		expect(all).not.toContain('auth');
		expect(all).not.toContain('backup');
	});

	it('labels every section with an existing key', () => {
		for (const key of Object.values(SECTION_LABEL_KEYS)) expect(en).toHaveProperty([key]);
		expect(Object.keys(SECTION_LABEL_KEYS).sort()).toEqual([...ADMIN_SETTINGS_SECTIONS].sort());
	});
});
