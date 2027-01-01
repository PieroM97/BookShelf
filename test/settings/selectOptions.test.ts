import { describe, it, expect } from 'vitest';
import { DEFAULT_SETTINGS, getAllSettings } from '#lib/server/services/settingsService.ts';

describe('select-type settings', () => {
	it('are sent with their options, so the admin page can draw a dropdown', async () => {
		const all = await getAllSettings();
		const selects = all.filter((s) => s.type === 'select');

		expect(selects.map((s) => s.key).sort()).toEqual(
			Object.entries(DEFAULT_SETTINGS)
				.filter(([, meta]) => meta.type === 'select')
				.map(([key]) => key)
				.sort()
		);
		for (const s of selects) {
			expect(s.options?.length, s.key).toBeGreaterThan(0);
		}
		expect(all.find((s) => s.key === 'registration.default_role')?.options?.map((o) => o.value)).toEqual([
			'member',
			'viewer',
			'guest'
		]);
	});

	it('other settings carry no options', async () => {
		const all = await getAllSettings();
		expect(all.filter((s) => s.type !== 'select' && s.options !== undefined)).toEqual([]);
	});
});
