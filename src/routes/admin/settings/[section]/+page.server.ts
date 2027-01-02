import type { PageServerLoad } from './$types';
import { error, redirect } from '@sveltejs/kit';
import { getAllSettings, getSetting, SECRET_SETTING_KEYS, SERVER_MANAGED_SETTING_KEYS, type SettingKey } from '#lib/server/services/settingsService.ts';
import { getEmailConfigStatus } from '#lib/server/services/emailService.ts';
import { getStatuses } from '#lib/server/services/statusService.ts';
import { getSyncOverview } from '#lib/server/services/absSyncService.ts';
import { getRefreshOverview } from '#lib/server/services/audibleSuggestService.ts';
import { db, users } from '#lib/server/db/index.ts';
import { asc, inArray } from 'drizzle-orm';
import { isAdminSettingsSection } from '#lib/utils/adminSettingsSections.ts';

export const load: PageServerLoad = async ({ locals, params }) => {
	// Admin only, like the OIDC page
	if (!locals.user) {
		throw redirect(302, '/login');
	}
	if (locals.user.role !== 'admin') {
		throw redirect(302, '/');
	}
	// One page per section; the SSO entry is the static /admin/settings/oidc page
	const section = params.section;
	if (!isAdminSettingsSection(section)) {
		throw error(404, 'Not found');
	}

	// Secrets and server-managed values never enter the editable form
	const hidden = new Set<string>([...SECRET_SETTING_KEYS, ...SERVER_MANAGED_SETTING_KEYS]);
	const settings = (await getAllSettings()).filter((s) => !hidden.has(s.key as SettingKey));

	// Group settings by category
	const grouped: Record<string, typeof settings> = {};
	for (const setting of settings) {
		if (!grouped[setting.category]) {
			grouped[setting.category] = [];
		}
		grouped[setting.category].push(setting);
	}

	// Get email configuration status
	const emailStatus = await getEmailConfigStatus();

	// Get statuses for default status dropdown
	const statuses = await getStatuses(locals.user?.id);

	// Audiobookshelf: only report whether a key is stored, never the key itself
	const absStatus = {
		apiKeySet: !!(await getSetting('integration.abs_api_key')).trim(),
		sync: await getSyncOverview(),
		// Sync owner choices: books the sync creates belong to an admin or librarian
		ownerChoices: await db.select({ id: users.id, username: users.username, role: users.role })
			.from(users)
			.where(inArray(users.role, ['admin', 'librarian']))
			.orderBy(asc(users.username))
	};

	return {
		section,
		settings: grouped,
		absStatus,
		audibleSuggest: await getRefreshOverview(),
		emailStatus,
		statuses,
		localLoginDisabled: (await getSetting('auth.disable_local_login')) === 'true',
		isAdmin: locals.user?.role === 'admin'
	};
};
