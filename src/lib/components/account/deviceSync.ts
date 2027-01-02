/** Small helpers shared by the Kobo and KOReader cards */
import { toasts } from '#lib/stores/toast.ts';
import { t, currentLocale } from '#lib/i18n/index.ts';

// Format relative time for recent activity
export function formatRelativeTime(dateStr: string | null, timestamp: number | null): string {
	let date: Date;
	if (dateStr) {
		date = new Date(dateStr);
	} else if (timestamp) {
		date = new Date(timestamp * 1000);
	} else {
		return t('accountSettings.unknown');
	}

	const now = new Date();
	const diffMs = now.getTime() - date.getTime();
	const diffMins = Math.floor(diffMs / 60000);
	const diffHours = Math.floor(diffMs / 3600000);
	const diffDays = Math.floor(diffMs / 86400000);

	if (diffMins < 1) return t('account.justNow');
	if (diffMins < 60) return t('account.minutesAgo', { count: diffMins });
	if (diffHours < 24) return t('account.hoursAgo', { count: diffHours });
	if (diffDays < 7) return t('account.daysAgo', { count: diffDays });
	return date.toLocaleDateString(currentLocale());
}

// Copy to clipboard
export async function copyToClipboard(text: string, label: string) {
	try {
		await navigator.clipboard.writeText(text);
		toasts.success(t('accountSettings.copiedToClipboard', { label }));
	} catch {
		toasts.error(t('account.copyFailed'));
	}
}
