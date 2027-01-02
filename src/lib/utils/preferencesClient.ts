/**
 * Saving one account section's preferences from the browser. Each section sends only
 * its own fields, so a page opened earlier cannot overwrite what another section saved.
 */
import { toasts } from '#lib/stores/toast.ts';
import { t } from '#lib/i18n/index.ts';
import { pickFields } from '#lib/utils/accountSections.ts';
import type { UserPreferencesData } from '#lib/server/services/userPreferencesService.ts';

/** PATCHes the listed fields; returns the saved preferences, or null after telling the user why not */
export async function savePreferenceFields(
	prefs: UserPreferencesData,
	fields: readonly (keyof UserPreferencesData)[]
): Promise<UserPreferencesData | null> {
	try {
		const res = await fetch('/api/account/preferences', {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(pickFields(prefs, fields))
		});

		if (res.ok) {
			const result = await res.json();
			toasts.success(t('accountSettings.preferencesSaved'));
			return result.preferences as UserPreferencesData;
		}

		const result = await res.json().catch(() => null);
		toasts.error(result?.message || t('accountSettings.preferencesSaveFailed'));
		return null;
	} catch {
		toasts.error(t('account.errorOccurred'));
		return null;
	}
}
