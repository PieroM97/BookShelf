import { describe, it, expect } from 'vitest';
import { PATCH } from '../../src/routes/api/account/preferences/+server.ts';
import { getUserPreferences, DEFAULT_DASHBOARD_CONFIG } from '#lib/server/services/userPreferencesService.ts';
import { APPEARANCE_FIELDS, pickFields } from '#lib/utils/accountSections.ts';
import { createUser } from '../helpers/fixtures';

const patch = (id: number, body: unknown) =>
	PATCH({
		request: new Request('http://x/api/account/preferences', { method: 'PATCH', body: JSON.stringify(body) }),
		locals: { user: { id, role: 'member' } }
	} as never);

describe('saving one preference section', () => {
	it('leaves the notifications and the home layout as they are', async () => {
		const id = await createUser('patch-user');
		const layout = { ...DEFAULT_DASHBOARD_CONFIG, sections: DEFAULT_DASHBOARD_CONFIG.sections.slice(1) };
		await patch(id, { ntfyTopic: 'keep-me', dashboardConfig: layout });

		// A page opened before those saves still holds the old values for them
		const loadedEarlier = { ...(await getUserPreferences(id)), dashboardConfig: null, ntfyTopic: null };
		await patch(id, pickFields({ ...loadedEarlier, theme: 'dark' }, APPEARANCE_FIELDS));

		const after = await getUserPreferences(id);
		expect(after.theme).toBe('dark');
		expect(after.ntfyTopic).toBe('keep-me');
		expect(after.dashboardConfig).toEqual(layout);
	});
});
