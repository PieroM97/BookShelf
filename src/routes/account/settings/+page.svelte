<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import {
		Settings,
		Palette,
		Layout,
		BookOpen,
		Bell,
		RotateCcw,
		Save,
		Loader2,
		Check,
		Sun,
		Moon,
		Monitor,
		Grid,
		List,
		Table,
		Shield,
		Link,
		Unlink,
		ExternalLink,
		Users,
		UserPlus,
		Trash2,
		Eye,
		Edit,
		KeyRound,
		AlertCircle,
		Tablet,
		Copy,
		RefreshCw,
		Clock,
		Info,
		BookOpen as BookIcon,
		Smartphone,
		Power,
		Tag
	} from '@lucide/svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import AbsAccountCard from '#lib/components/audiobook/AbsAccountCard.svelte';
	import HardcoverAccountCard from '#lib/components/account/HardcoverAccountCard.svelte';
	import { t, tp, currentLocale } from '#lib/i18n/index.ts';
	import { theme as themeStore, type Theme } from '#lib/stores/theme.ts';

	let { data } = $props();

	let preferences = $state({ ...data.preferences });

	// Library sharing state
	let showShareModal = $state(false);
	let selectedUserId = $state<number | null>(null);
	let selectedPermission = $state<'read' | 'read_write' | 'full'>('read');
	let sharingInProgress = $state(false);
	let removingShareId = $state<number | null>(null);

	const permissionLabels: Record<string, { label: string; description: string; icon: typeof Eye }> = $derived({
		read: { label: t('accountSettings.permRead'), description: t('accountSettings.permReadDesc'), icon: Eye },
		read_write: { label: t('accountSettings.permReadWrite'), description: t('accountSettings.permReadWriteDesc'), icon: Edit },
		full: { label: t('accountSettings.permFull'), description: t('accountSettings.permFullDesc'), icon: KeyRound }
	});

	async function shareLibrary() {
		if (!selectedUserId) {
			toasts.error(t('accountSettings.selectUserError'));
			return;
		}

		sharingInProgress = true;
		try {
			const res = await fetch('/api/library/shares', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ userId: selectedUserId, permission: selectedPermission })
			});

			if (res.ok) {
				toasts.success(t('accountSettings.libraryShared'));
				showShareModal = false;
				selectedUserId = null;
				selectedPermission = 'read';
				invalidateAll();
			} else {
				const result = await res.json();
				toasts.error(result.message || t('accountSettings.shareFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		} finally {
			sharingInProgress = false;
		}
	}

	async function removeLibraryShare(userId: number) {
		if (!confirm(t('accountSettings.confirmStopSharing'))) {
			return;
		}

		removingShareId = userId;
		try {
			const res = await fetch(`/api/library/shares?userId=${userId}`, {
				method: 'DELETE'
			});

			if (res.ok) {
				toasts.success(t('accountSettings.shareRemoved'));
				invalidateAll();
			} else {
				toasts.error(t('accountSettings.shareRemoveFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		} finally {
			removingShareId = null;
		}
	}

	async function updateSharePermission(userId: number, permission: string) {
		try {
			const res = await fetch('/api/library/shares', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ userId, permission })
			});

			if (res.ok) {
				toasts.success(t('accountSettings.permissionUpdated'));
				invalidateAll();
			} else {
				toasts.error(t('accountSettings.permissionUpdateFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		}
	}
	let saving = $state(false);
	let saved = $state(false);
	let resetting = $state(false);
	let unlinkingProvider = $state<number | null>(null);
	let testingNotification = $state(false);
	let notificationTestResult = $state<{ success: boolean; error?: string } | null>(null);

	// KOReader sync state
	let koreaderLoading = $state(true);
	let koreaderSaving = $state(false);
	let koreaderSettings = $state<{
		configured: boolean;
		username: string | null;
		syncEnabled: boolean;
		progressEntries: number;
		recentActivity: Array<{
			id: number;
			documentHash: string;
			percentage: number | null;
			device: string | null;
			timestamp: number | null;
			updatedAt: string | null;
			bookId: number | null;
			bookTitle: string | null;
		}>;
	} | null>(null);
	let koreaderUsername = $state('');
	let koreaderPassword = $state('');
	let linkingProgressId = $state<number | null>(null);
	let showLinkModal = $state(false);
	let linkSearchQuery = $state('');
	let linkSearchResults = $state<Array<{ id: number; title: string; author?: string }>>([]);
	let linkSearching = $state(false);
	let deletingProgressId = $state<number | null>(null);

	// Format relative time for recent activity
	function formatRelativeTime(dateStr: string | null, timestamp: number | null): string {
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

	// Load KOReader settings
	async function loadKoreaderSettings() {
		try {
			const res = await fetch('/api/koreader/settings');
			if (res.ok) {
				koreaderSettings = await res.json();
				if (koreaderSettings?.username) {
					koreaderUsername = koreaderSettings.username;
				}
				koreaderPassword = '';
			}
		} catch {
			// Failed to load
		} finally {
			koreaderLoading = false;
		}
	}

	// Save KOReader credentials
	async function saveKoreaderCredentials() {
		if (!koreaderUsername || koreaderUsername.length < 3) {
			toasts.error(t('accountSettings.usernameTooShort'));
			return;
		}
		if (!koreaderPassword || koreaderPassword.length < 6) {
			toasts.error(t('accountSettings.passwordTooShort'));
			return;
		}

		koreaderSaving = true;
		try {
			const res = await fetch('/api/koreader/settings', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ username: koreaderUsername, password: koreaderPassword })
			});

			if (res.ok) {
				toasts.success(t('accountSettings.koreaderSaved'));
				await loadKoreaderSettings();
			} else {
				const result = await res.json();
				toasts.error(result.message || t('accountSettings.credentialsSaveFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		} finally {
			koreaderSaving = false;
		}
	}

	// Toggle KOReader sync
	async function toggleKoreaderSync() {
		if (!koreaderSettings) return;

		try {
			const res = await fetch('/api/koreader/settings', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ syncEnabled: !koreaderSettings.syncEnabled })
			});

			if (res.ok) {
				koreaderSettings.syncEnabled = !koreaderSettings.syncEnabled;
				toasts.success(koreaderSettings.syncEnabled ? t('accountSettings.syncEnabledToast') : t('accountSettings.syncDisabledToast'));
			} else {
				toasts.error(t('accountSettings.syncUpdateFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		}
	}

	// Delete KOReader credentials
	async function deleteKoreaderCredentials() {
		if (!confirm(t('accountSettings.confirmRemoveKoreader'))) {
			return;
		}

		try {
			const res = await fetch('/api/koreader/settings', { method: 'DELETE' });

			if (res.ok) {
				koreaderSettings = { configured: false, username: null, syncEnabled: false, progressEntries: 0, recentActivity: [] };
				koreaderUsername = '';
				koreaderPassword = '';
				toasts.success(t('accountSettings.koreaderRemoved'));
			} else {
				toasts.error(t('accountSettings.credentialsRemoveFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		}
	}

	// Copy to clipboard
	async function copyToClipboard(text: string, label: string) {
		try {
			await navigator.clipboard.writeText(text);
			toasts.success(t('accountSettings.copiedToClipboard', { label }));
		} catch {
			toasts.error(t('account.copyFailed'));
		}
	}

	// Open link modal for an unlinked progress entry
	function openLinkModal(progressId: number) {
		linkingProgressId = progressId;
		linkSearchQuery = '';
		linkSearchResults = [];
		showLinkModal = true;
	}

	// Search for books to link to
	async function searchBooksForLink() {
		if (!linkSearchQuery.trim()) {
			linkSearchResults = [];
			return;
		}

		linkSearching = true;
		try {
			const res = await fetch(`/api/books?q=${encodeURIComponent(linkSearchQuery)}&limit=10`);
			if (res.ok) {
				const result = await res.json();
				linkSearchResults = result.books.map((b: { id: number; title: string; author?: string }) => ({
					id: b.id,
					title: b.title,
					author: b.author
				}));
			}
		} catch {
			toasts.error(t('accountSettings.searchFailed'));
		} finally {
			linkSearching = false;
		}
	}

	// Link progress entry to a book
	async function linkProgressToBook(bookId: number) {
		if (!linkingProgressId) return;

		try {
			const res = await fetch(`/api/koreader/progress/${linkingProgressId}/link`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ bookId })
			});

			if (res.ok) {
				const result = await res.json();
				toasts.success(t('accountSettings.linkedTo', { title: result.bookTitle }));
				showLinkModal = false;
				linkingProgressId = null;
				// Refresh settings to show updated activity
				await loadKoreaderSettings();
			} else {
				const err = await res.json();
				toasts.error(err.message || t('accountSettings.linkFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		}
	}

	// Delete a progress entry
	async function deleteProgressEntry(progressId: number) {
		if (!confirm(t('accountSettings.confirmDeleteEntry'))) {
			return;
		}

		deletingProgressId = progressId;
		try {
			const res = await fetch(`/api/koreader/progress/${progressId}`, {
				method: 'DELETE'
			});

			if (res.ok) {
				toasts.success(t('accountSettings.entryDeleted'));
				// Refresh settings to show updated activity
				await loadKoreaderSettings();
			} else {
				const err = await res.json();
				toasts.error(err.message || t('accountSettings.deleteFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		} finally {
			deletingProgressId = null;
		}
	}

	// Load KOReader settings on mount
	$effect(() => {
		loadKoreaderSettings();
	});

	// Kobo sync state
	let koboLoading = $state(true);
	let koboSaving = $state(false);
	let koboSettings = $state<{
		configured: boolean;
		token: string | null;
		syncEnabled: boolean;
		syncUrl?: string;
		devices?: Array<{
			id: number;
			deviceId: string;
			deviceModel: string | null;
			lastSyncAt: string | null;
		}>;
	} | null>(null);
	let showKoboToken = $state(false);

	// Load Kobo settings
	async function loadKoboSettings() {
		try {
			const res = await fetch('/api/kobo/settings');
			if (res.ok) {
				koboSettings = await res.json();
			} else if (res.status === 404) {
				koboSettings = { configured: false, token: null, syncEnabled: false };
			}
		} catch {
			// Failed to load
		} finally {
			koboLoading = false;
		}
	}

	// Enable Kobo sync
	async function enableKoboSync() {
		koboSaving = true;
		try {
			const res = await fetch('/api/kobo/settings', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({})
			});

			if (res.ok) {
				toasts.success(t('accountSettings.koboEnabled'));
				await loadKoboSettings();
			} else {
				const result = await res.json();
				toasts.error(result.message || t('accountSettings.koboEnableFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		} finally {
			koboSaving = false;
		}
	}

	// Toggle Kobo sync
	async function toggleKoboSync() {
		if (!koboSettings) return;

		try {
			const res = await fetch('/api/kobo/settings', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ syncEnabled: !koboSettings.syncEnabled })
			});

			if (res.ok) {
				koboSettings.syncEnabled = !koboSettings.syncEnabled;
				toasts.success(koboSettings.syncEnabled ? t('accountSettings.syncEnabledToast') : t('accountSettings.syncDisabledToast'));
			} else {
				toasts.error(t('accountSettings.syncUpdateFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		}
	}

	// Regenerate Kobo token
	async function regenerateKoboToken() {
		if (!confirm(t('accountSettings.confirmRegenerate'))) {
			return;
		}

		try {
			const res = await fetch('/api/kobo/settings', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ regenerateToken: true })
			});

			if (res.ok) {
				toasts.success(t('accountSettings.tokenRegenerated'));
				await loadKoboSettings();
			} else {
				toasts.error(t('accountSettings.tokenRegenerateFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		}
	}

	// Delete Kobo settings
	async function deleteKoboSettings() {
		if (!confirm(t('accountSettings.confirmDisableKobo'))) {
			return;
		}

		try {
			const res = await fetch('/api/kobo/settings', { method: 'DELETE' });

			if (res.ok) {
				koboSettings = { configured: false, token: null, syncEnabled: false };
				toasts.success(t('accountSettings.koboDisabled'));
			} else {
				toasts.error(t('accountSettings.koboDisableFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		}
	}

	// Load Kobo settings on mount
	$effect(() => {
		loadKoboSettings();
	});

	// Theme options
	const themeOptions = $derived([
		{ value: 'light', label: t('account.light'), icon: Sun },
		{ value: 'dark', label: t('account.dark'), icon: Moon },
		{ value: 'system', label: t('accountSettings.themeSystem'), icon: Monitor }
	]);

	// View options
	const viewOptions = $derived([
		{ value: 'grid', label: t('accountSettings.viewGrid'), icon: Grid },
		{ value: 'list', label: t('accountSettings.viewList'), icon: List },
		{ value: 'table', label: t('accountSettings.viewTable'), icon: Table }
	]);

	// Sort options
	const sortOptions = $derived([
		{ value: 'title', label: t('accountSettings.sortTitle') },
		{ value: 'author', label: t('accountSettings.sortAuthor') },
		{ value: 'rating', label: t('accountSettings.sortRating') },
		{ value: 'releaseDate', label: t('accountSettings.sortReleaseDate') },
		{ value: 'createdAt', label: t('accountSettings.sortDateAdded') },
		{ value: 'completedDate', label: t('accountSettings.sortDateCompleted') }
	]);

	// Reader theme options
	const readerThemeOptions = $derived([
		{ value: 'auto', label: t('accountSettings.readerThemeAuto') },
		{ value: 'light', label: t('account.light') },
		{ value: 'dark', label: t('account.dark') },
		{ value: 'sepia', label: t('accountSettings.readerThemeSepia') }
	]);

	// Accent color presets
	const accentPresets = [
		'#3b82f6', // Blue
		'#8b5cf6', // Purple
		'#ec4899', // Pink
		'#ef4444', // Red
		'#f59e0b', // Amber
		'#22c55e', // Green
		'#06b6d4', // Cyan
		'#6366f1'  // Indigo
	];

	async function savePreferences() {
		saving = true;
		saved = false;

		try {
			const res = await fetch('/api/account/preferences', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(preferences)
			});

			if (res.ok) {
				saved = true;
				toasts.success(t('accountSettings.preferencesSaved'));

				// Update theme store if theme changed
				if (preferences.theme) {
					themeStore.set(preferences.theme as Theme);
				}

				invalidateAll();
				setTimeout(() => saved = false, 2000);
			} else {
				const result = await res.json();
				toasts.error(result.message || t('accountSettings.preferencesSaveFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		} finally {
			saving = false;
		}
	}

	async function resetPreferences() {
		resetting = true;

		try {
			const res = await fetch('/api/account/preferences', {
				method: 'DELETE'
			});

			if (res.ok) {
				const result = await res.json();
				preferences = result.preferences;
				toasts.success(t('accountSettings.preferencesReset'));
				themeStore.set('system');
				invalidateAll();
			} else {
				toasts.error(t('accountSettings.preferencesResetFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		} finally {
			resetting = false;
		}
	}

	function handleThemeChange(value: string) {
		preferences.theme = value as Theme;
		// Immediately apply theme for preview
		themeStore.set(value as Theme);
	}

	async function unlinkOidcAccount(providerId: number) {
		if (!confirm(t('accountSettings.confirmUnlink'))) {
			return;
		}

		unlinkingProvider = providerId;

		try {
			const res = await fetch('/api/auth/oidc/unlink', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ providerId })
			});

			if (!res.ok) {
				// The last-link refusal explains itself; anything else keeps the generic text
				const body = res.status === 409 ? await res.json().catch(() => null) : null;
				toasts.error(body?.code === 'last_sso_link' && body.message ? body.message : t('accountSettings.unlinkFailed'));
				return;
			}

			toasts.success(t('accountSettings.accountUnlinked'));
			invalidateAll();
		} catch {
			toasts.error(t('account.errorOccurred'));
		} finally {
			unlinkingProvider = null;
		}
	}

	async function sendTestNotification() {
		// First save preferences to ensure topic is stored
		await savePreferences();

		testingNotification = true;
		notificationTestResult = null;

		try {
			const res = await fetch('/api/notifications/test', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ type: 'user' })
			});

			const result = await res.json();
			notificationTestResult = result;

			if (result.success) {
				toasts.success(t('accountSettings.testSent'));
			} else {
				toasts.error(result.error || t('accountSettings.testFailed'));
			}
		} catch {
			notificationTestResult = { success: false, error: t('accountSettings.testFailed') };
			toasts.error(t('account.errorOccurred'));
		} finally {
			testingNotification = false;
		}
	}
</script>

<svelte:head>
	<title>{t('accountSettings.pageTitle')}</title>
</svelte:head>

<div class="container mx-auto px-4 py-6 max-w-4xl">
	<!-- Header -->
	<div class="flex items-center justify-between mb-6">
		<div class="flex items-center gap-3">
			<Settings class="w-6 h-6" style="color: var(--accent);" />
			<h1 class="text-2xl font-bold" style="color: var(--text-primary);">{t('account.navSettings')}</h1>
		</div>
		<div class="flex items-center gap-2">
			<button
				type="button"
				class="btn-ghost flex items-center gap-2"
				onclick={resetPreferences}
				disabled={resetting}
			>
				{#if resetting}
					<Loader2 class="w-4 h-4 animate-spin" />
				{:else}
					<RotateCcw class="w-4 h-4" />
				{/if}
				{t('common.reset')}
			</button>
			<button
				type="button"
				class="btn-primary flex items-center gap-2"
				onclick={savePreferences}
				disabled={saving}
			>
				{#if saving}
					<Loader2 class="w-4 h-4 animate-spin" />
				{:else if saved}
					<Check class="w-4 h-4" />
				{:else}
					<Save class="w-4 h-4" />
				{/if}
				{saved ? t('account.saved') : t('common.save')}
			</button>
		</div>
	</div>

	<!-- Quick Nav -->
	<div class="flex gap-2 mb-6">
		<a href="/account" class="px-4 py-2 rounded-lg font-medium" style="background-color: var(--bg-tertiary); color: var(--text-secondary);">
			{t('account.navProfile')}
		</a>
		<a href="/account/settings" class="px-4 py-2 rounded-lg font-medium" style="background-color: var(--accent); color: white;">
			{t('account.navSettings')}
		</a>
		<a href="/account/tokens" class="px-4 py-2 rounded-lg font-medium" style="background-color: var(--bg-tertiary); color: var(--text-secondary);">
			{t('account.navTokens')}
		</a>
		<a href="/account/widgets" class="px-4 py-2 rounded-lg font-medium" style="background-color: var(--bg-tertiary); color: var(--text-secondary);">
			{t('account.navWidgets')}
		</a>
	</div>

	<div class="space-y-6">
		<!-- Appearance Section -->
		<section class="card p-6">
			<div class="flex items-center gap-2 mb-4">
				<Palette class="w-5 h-5" style="color: var(--accent);" />
				<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('accountSettings.appearance')}</h2>
			</div>

			<!-- Theme -->
			<div class="mb-6">
				<span class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">{t('account.theme')}</span>
				<div class="flex gap-2">
					{#each themeOptions as option}
						{@const Icon = option.icon}
						<button
							type="button"
							class="flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-lg border transition-all"
							style="background-color: {preferences.theme === option.value ? 'var(--accent)' : 'var(--bg-tertiary)'};
							       border-color: {preferences.theme === option.value ? 'var(--accent)' : 'var(--border-color)'};
							       color: {preferences.theme === option.value ? 'white' : 'var(--text-secondary)'};"
							onclick={() => handleThemeChange(option.value)}
						>
							<Icon class="w-4 h-4" />
							{option.label}
						</button>
					{/each}
				</div>
			</div>

			<!-- Accent Color -->
			<div>
				<span class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">{t('accountSettings.accentColor')}</span>
				<div class="flex items-center gap-3">
					<div class="flex gap-2">
						{#each accentPresets as color}
							<button aria-label={t('accountSettings.accentColorNamed', { color })}
								type="button"
								class="w-8 h-8 rounded-full transition-transform hover:scale-110"
								style="background-color: {color}; outline: {preferences.accentColor === color ? '2px solid ' + color : 'none'}; outline-offset: 2px;"
								onclick={() => preferences.accentColor = color}
							/>
						{/each}
					</div>
					<input
						type="color"
						class="w-8 h-8 rounded cursor-pointer"
						bind:value={preferences.accentColor}
					/>
				</div>
			</div>
		</section>

		<!-- Books Display Section -->
		<section class="card p-6">
			<div class="flex items-center gap-2 mb-4">
				<Layout class="w-5 h-5" style="color: var(--accent);" />
				<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('accountSettings.booksDisplay')}</h2>
			</div>

			<!-- Default View -->
			<div class="mb-6">
				<span class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">{t('accountSettings.defaultView')}</span>
				<div class="flex gap-2">
					{#each viewOptions as option}
						{@const Icon = option.icon}
						<button
							type="button"
							class="flex items-center gap-2 px-4 py-2 rounded-lg border transition-all"
							style="background-color: {preferences.defaultBooksView === option.value ? 'var(--accent)' : 'var(--bg-tertiary)'};
							       border-color: {preferences.defaultBooksView === option.value ? 'var(--accent)' : 'var(--border-color)'};
							       color: {preferences.defaultBooksView === option.value ? 'white' : 'var(--text-secondary)'};"
							onclick={() => preferences.defaultBooksView = option.value as 'grid' | 'list' | 'table'}
						>
							<Icon class="w-4 h-4" />
							{option.label}
						</button>
					{/each}
				</div>
			</div>

			<div class="grid grid-cols-2 gap-4 mb-6">
				<!-- Default Sort -->
				<div>
					<label for="us-default-sort" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">{t('accountSettings.defaultSort')}</label>
					<select id="us-default-sort" class="form-input w-full" bind:value={preferences.defaultBooksSort}>
						{#each sortOptions as option}
							<option value={option.value}>{option.label}</option>
						{/each}
					</select>
				</div>

				<!-- Sort Order -->
				<div>
					<label for="us-sort-order" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">{t('accountSettings.sortOrder')}</label>
					<select id="us-sort-order" class="form-input w-full" bind:value={preferences.defaultBooksSortOrder}>
						<option value="asc">{t('accountSettings.ascending')}</option>
						<option value="desc">{t('accountSettings.descending')}</option>
					</select>
				</div>
			</div>

			<!-- Books Per Page -->
			<div>
				<label for="us-books-per-page" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">{t('accountSettings.booksPerPage', { count: preferences.booksPerPage })}</label>
				<input id="us-books-per-page"
					type="range"
					min="12"
					max="100"
					step="12"
					class="w-full"
					bind:value={preferences.booksPerPage}
				/>
				<div class="flex justify-between text-xs mt-1" style="color: var(--text-muted);">
					<span>12</span>
					<span>100</span>
				</div>
			</div>
		</section>

		<!-- Reader Section -->
		<section class="card p-6">
			<div class="flex items-center gap-2 mb-4">
				<BookOpen class="w-5 h-5" style="color: var(--accent);" />
				<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('accountSettings.reader')}</h2>
			</div>

			<div class="grid grid-cols-2 gap-4 mb-6">
				<!-- Reader Theme -->
				<div>
					<label for="us-reader-theme" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">{t('accountSettings.readerTheme')}</label>
					<select id="us-reader-theme" class="form-input w-full" bind:value={preferences.readerTheme}>
						{#each readerThemeOptions as option}
							<option value={option.value}>{option.label}</option>
						{/each}
					</select>
				</div>

				<!-- Font Family -->
				<div>
					<label for="us-font-family" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">{t('accountSettings.fontFamily')}</label>
					<select id="us-font-family" class="form-input w-full" bind:value={preferences.readerFontFamily}>
						<option value="system">{t('accountSettings.fontSystem')}</option>
						<option value="serif">{t('accountSettings.fontSerif')}</option>
						<option value="sans-serif">{t('accountSettings.fontSansSerif')}</option>
						<option value="monospace">{t('accountSettings.fontMonospace')}</option>
					</select>
				</div>
			</div>

			<div class="grid grid-cols-2 gap-4">
				<!-- Font Size -->
				<div>
					<label for="us-font-size" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">{t('accountSettings.fontSize', { size: preferences.readerFontSize })}</label>
					<input id="us-font-size"
						type="range"
						min="10"
						max="32"
						step="1"
						class="w-full"
						bind:value={preferences.readerFontSize}
					/>
				</div>

				<!-- Line Height -->
				<div>
					<label for="us-line-height" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">{t('accountSettings.lineHeight', { value: preferences.readerLineHeight })}</label>
					<input id="us-line-height"
						type="range"
						min="1"
						max="2.5"
						step="0.1"
						class="w-full"
						bind:value={preferences.readerLineHeight}
					/>
				</div>
			</div>
		</section>

		<!-- Notifications Section -->
		<section class="card p-6">
			<div class="flex items-center gap-2 mb-4">
				<Bell class="w-5 h-5" style="color: var(--accent);" />
				<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('accountSettings.notifications')}</h2>
			</div>

			<div class="space-y-4">
				<label class="flex items-center justify-between p-3 rounded-lg cursor-pointer" style="background-color: var(--bg-tertiary);">
					<div>
						<p class="font-medium" style="color: var(--text-primary);">{t('accountSettings.goalReminders')}</p>
						<p class="text-sm" style="color: var(--text-muted);">{t('accountSettings.goalRemindersDesc')}</p>
					</div>
					<input
						type="checkbox"
						class="toggle"
						bind:checked={preferences.goalReminders}
					/>
				</label>

				<label class="flex items-center justify-between p-3 rounded-lg cursor-pointer" style="background-color: var(--bg-tertiary);">
					<div>
						<p class="font-medium" style="color: var(--text-primary);">{t('accountSettings.emailNotifications')}</p>
						<p class="text-sm" style="color: var(--text-muted);">{t('accountSettings.emailNotificationsDesc')}</p>
					</div>
					<input
						type="checkbox"
						class="toggle"
						bind:checked={preferences.emailNotifications}
					/>
				</label>
			</div>

			<!-- ntfy Push Notifications -->
			{#if data.ntfyEnabled}
				<div class="mt-6 pt-6 border-t" style="border-color: var(--border-color);">
					<h3 class="text-md font-semibold mb-4" style="color: var(--text-primary);">{t('accountSettings.pushTitle')}</h3>
					<p class="text-sm mb-4" style="color: var(--text-muted);">
						{t('accountSettings.pushIntro')} <a href="https://ntfy.sh" target="_blank" rel="noopener noreferrer" class="underline" style="color: var(--accent);">ntfy</a>.
					</p>

					<div class="space-y-4">
						<!-- ntfy Topic -->
						<div>
							<label for="us-your-ntfy-topic" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">{t('accountSettings.ntfyTopic')}</label>
							<input id="us-your-ntfy-topic"
								type="text"
								class="form-input w-full"
								placeholder={t('accountSettings.ntfyTopicPlaceholder')}
								bind:value={preferences.ntfyTopic}
							/>
							<p class="text-xs mt-1" style="color: var(--text-muted);">
								{t('accountSettings.ntfyTopicHelp')}
							</p>
						</div>

						<!-- Enable/Disable Toggle -->
						<label class="flex items-center justify-between p-3 rounded-lg cursor-pointer" style="background-color: var(--bg-tertiary);">
							<div>
								<p class="font-medium" style="color: var(--text-primary);">{t('accountSettings.enablePush')}</p>
								<p class="text-sm" style="color: var(--text-muted);">{t('accountSettings.enablePushDesc')}</p>
							</div>
							<input
								type="checkbox"
								class="toggle"
								bind:checked={preferences.ntfyEnabled}
								disabled={!preferences.ntfyTopic}
							/>
						</label>

						{#if preferences.ntfyEnabled && preferences.ntfyTopic}
							<!-- Notification Types -->
							<div class="space-y-2">
								<p class="text-sm font-medium" style="color: var(--text-secondary);">{t('accountSettings.notifyMeWhen')}</p>

								<label class="flex items-center justify-between p-3 rounded-lg cursor-pointer" style="background-color: var(--bg-tertiary);">
									<div>
										<p class="font-medium" style="color: var(--text-primary);">{t('accountSettings.bookAdded')}</p>
										<p class="text-sm" style="color: var(--text-muted);">{t('accountSettings.bookAddedDesc')}</p>
									</div>
									<input
										type="checkbox"
										class="toggle"
										bind:checked={preferences.notifyBookAdded}
									/>
								</label>

								<label class="flex items-center justify-between p-3 rounded-lg cursor-pointer" style="background-color: var(--bg-tertiary);">
									<div>
										<p class="font-medium" style="color: var(--text-primary);">{t('accountSettings.bookCompleted')}</p>
										<p class="text-sm" style="color: var(--text-muted);">{t('accountSettings.bookCompletedDesc')}</p>
									</div>
									<input
										type="checkbox"
										class="toggle"
										bind:checked={preferences.notifyBookCompleted}
									/>
								</label>

								<label class="flex items-center justify-between p-3 rounded-lg cursor-pointer" style="background-color: var(--bg-tertiary);">
									<div>
										<p class="font-medium" style="color: var(--text-primary);">{t('accountSettings.goalReached')}</p>
										<p class="text-sm" style="color: var(--text-muted);">{t('accountSettings.goalReachedDesc')}</p>
									</div>
									<input
										type="checkbox"
										class="toggle"
										bind:checked={preferences.notifyGoalReached}
									/>
								</label>

								<label class="flex items-center justify-between p-3 rounded-lg cursor-pointer" style="background-color: var(--bg-tertiary);">
									<div>
										<p class="font-medium" style="color: var(--text-primary);">{t('accountSettings.seriesCompleted')}</p>
										<p class="text-sm" style="color: var(--text-muted);">{t('accountSettings.seriesCompletedDesc')}</p>
									</div>
									<input
										type="checkbox"
										class="toggle"
										bind:checked={preferences.notifySeriesCompleted}
									/>
								</label>

								{#if data.absCard}
									<label class="flex items-center justify-between p-3 rounded-lg cursor-pointer" style="background-color: var(--bg-tertiary);">
										<div>
											<p class="font-medium" style="color: var(--text-primary);">{t('accountSettings.absStopped')}</p>
											<p class="text-sm" style="color: var(--text-muted);">{t('accountSettings.absStoppedDesc')}</p>
										</div>
										<input
											type="checkbox"
											class="toggle"
											bind:checked={preferences.notifyAbsConnection}
										/>
									</label>
								{/if}

								{#if data.hardcoverCard}
									<label class="flex items-center justify-between p-3 rounded-lg cursor-pointer" style="background-color: var(--bg-tertiary);">
										<div>
											<p class="font-medium" style="color: var(--text-primary);">{t('accountSettings.hardcoverStopped')}</p>
											<p class="text-sm" style="color: var(--text-muted);">{t('accountSettings.hardcoverStoppedDesc')}</p>
										</div>
										<input
											type="checkbox"
											class="toggle"
											bind:checked={preferences.notifyHardcoverConnection}
										/>
									</label>
								{/if}
							</div>

							<!-- Test Notification Button -->
							<div class="pt-4">
								<button
									type="button"
									class="btn-ghost flex items-center gap-2"
									onclick={sendTestNotification}
									disabled={testingNotification}
								>
									{#if testingNotification}
										<Loader2 class="w-4 h-4 animate-spin" />
										{t('accountSettings.sending')}
									{:else}
										<Bell class="w-4 h-4" />
										{t('accountSettings.sendTest')}
									{/if}
								</button>
								{#if notificationTestResult}
									<p class="text-sm mt-2" style="color: {notificationTestResult.success ? '#22c55e' : '#ef4444'};">
										{notificationTestResult.success ? t('accountSettings.testSent') : notificationTestResult.error}
									</p>
								{/if}
							</div>
						{/if}
					</div>
				</div>
			{/if}
		</section>

		<!-- Connected Accounts Section -->
		{#if data.oidcLinks?.length > 0 || data.availableProviders?.length > 0}
			<section class="card p-6">
				<div class="flex items-center gap-2 mb-4">
					<Shield class="w-5 h-5" style="color: var(--accent);" />
					<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('accountSettings.connectedAccounts')}</h2>
				</div>

				{#if data.justLinked}
					<div class="mb-4 p-3 rounded-lg flex items-center gap-2" style="background: rgba(34, 197, 94, 0.1); color: #22c55e;">
						<Check class="w-4 h-4" />
						<span class="text-sm">{t('accountSettings.linkedSuccess')}</span>
					</div>
				{:else if data.alreadyLinked}
					<div class="mb-4 p-3 rounded-lg flex items-center gap-2" style="background: rgba(59, 130, 246, 0.1); color: #3b82f6;">
						<Check class="w-4 h-4" />
						<span class="text-sm">{t('accountSettings.alreadyLinked')}</span>
					</div>
				{:else if data.linkingError}
					<div class="mb-4 p-3 rounded-lg flex items-center gap-2" style="background: rgba(239, 68, 68, 0.1); color: #ef4444;">
						<AlertCircle class="w-4 h-4" />
						<span class="text-sm">{data.linkingError}</span>
					</div>
				{/if}

				<p class="text-sm mb-4" style="color: var(--text-muted);">
					{t('accountSettings.connectedIntro')}
				</p>

				<div class="space-y-3">
					<!-- Linked Accounts -->
					{#each data.oidcLinks || [] as link}
						<div class="flex items-center justify-between p-3 rounded-lg" style="background-color: var(--bg-tertiary);">
							<div class="flex items-center gap-3">
								{#if link.providerIcon}
									<img src={link.providerIcon} alt="" class="w-8 h-8 rounded" />
								{:else}
									<div
										class="w-8 h-8 rounded flex items-center justify-center text-white font-bold text-sm"
										style="background: {link.providerColor || 'var(--accent)'};"
									>
										{link.providerName.charAt(0)}
									</div>
								{/if}
								<div>
									<p class="font-medium" style="color: var(--text-primary);">{link.providerName}</p>
									{#if link.oidcEmail}
										<p class="text-xs" style="color: var(--text-muted);">{link.oidcEmail}</p>
									{/if}
								</div>
							</div>
							<div class="flex items-center gap-2">
								<span class="text-xs px-2 py-1 rounded-full" style="background: rgba(34, 197, 94, 0.1); color: #22c55e;">
									{t('accountSettings.linked')}
								</span>
								<button
									type="button"
									class="p-2 rounded-lg hover:bg-red-500/10 transition-colors"
									title={t('accountSettings.unlinkAccount')}
									onclick={() => unlinkOidcAccount(link.providerId)}
									disabled={unlinkingProvider === link.providerId}
								>
									{#if unlinkingProvider === link.providerId}
										<Loader2 class="w-4 h-4 animate-spin" style="color: var(--text-muted);" />
									{:else}
										<Unlink class="w-4 h-4 text-red-400" />
									{/if}
								</button>
							</div>
						</div>
					{/each}

					<!-- Available Providers to Link -->
					{#each data.availableProviders || [] as provider}
						<a
							href="/auth/oidc/{provider.slug}"
							class="flex items-center justify-between p-3 rounded-lg transition-colors hover:opacity-90"
							style="background-color: var(--bg-tertiary); border: 1px dashed var(--border-color);"
						>
							<div class="flex items-center gap-3">
								{#if provider.iconUrl}
									<img src={provider.iconUrl} alt="" class="w-8 h-8 rounded opacity-50" />
								{:else}
									<div
										class="w-8 h-8 rounded flex items-center justify-center text-white font-bold text-sm opacity-50"
										style="background: {provider.buttonColor || 'var(--accent)'};"
									>
										{provider.name.charAt(0)}
									</div>
								{/if}
								<div>
									<p class="font-medium" style="color: var(--text-primary);">{provider.name}</p>
									<p class="text-xs" style="color: var(--text-muted);">{t('accountSettings.clickToLink')}</p>
								</div>
							</div>
							<Link class="w-4 h-4" style="color: var(--text-muted);" />
						</a>
					{/each}
				</div>
			</section>
		{/if}

		<!-- Audiobookshelf Section (2.36.0) -->
		{#if data.absCard}
			<AbsAccountCard initial={data.absCard} />
		{/if}

		<!-- Hardcover library sync -->
		{#if data.hardcoverCard}
			<HardcoverAccountCard initial={data.hardcoverCard.connection} secretAvailable={data.hardcoverCard.secretAvailable} />
		{/if}

		<!-- KOReader Sync Section -->
		<section class="card p-6">
			<div class="flex items-center justify-between mb-4">
				<div class="flex items-center gap-2">
					<Tablet class="w-5 h-5" style="color: var(--accent);" />
					<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('accountSettings.koreaderTitle')}</h2>
				</div>
				{#if koreaderSettings?.configured}
					<button
						type="button"
						class="text-sm px-3 py-1.5 rounded-lg transition-colors"
						style="background-color: {koreaderSettings.syncEnabled ? 'var(--accent)' : 'var(--bg-tertiary)'}; color: {koreaderSettings.syncEnabled ? 'white' : 'var(--text-muted)'};"
						onclick={toggleKoreaderSync}
					>
						{koreaderSettings.syncEnabled ? t('accountSettings.syncEnabled') : t('accountSettings.syncDisabled')}
					</button>
				{/if}
			</div>

			<p class="text-sm mb-4" style="color: var(--text-muted);">
				{t('accountSettings.koreaderIntro')}
			</p>

			<!-- Sync limitations info -->
			<div class="p-3 rounded-lg mb-4 flex gap-3" style="background-color: var(--bg-tertiary); border-left: 3px solid var(--accent);">
				<Info class="w-4 h-4 flex-shrink-0 mt-0.5" style="color: var(--accent);" />
				<div class="text-xs space-y-1" style="color: var(--text-muted);">
					<p><strong style="color: var(--text-secondary);">{t('accountSettings.syncDirectionLabel')}</strong> {t('accountSettings.syncDirectionText')}</p>
					<p><strong style="color: var(--text-secondary);">{t('accountSettings.bestPracticeLabel')}</strong> {t('accountSettings.bestPracticeText')}</p>
				</div>
			</div>

			{#if koreaderLoading}
				<div class="flex items-center justify-center py-8">
					<Loader2 class="w-6 h-6 animate-spin" style="color: var(--text-muted);" />
				</div>
			{:else if koreaderSettings?.configured}
				<!-- Configured - show credentials and sync URL -->
				<div class="space-y-4">
					<!-- Sync Server URL -->
					<div class="p-4 rounded-lg" style="background-color: var(--bg-tertiary);">
						<div class="flex items-center justify-between mb-2">
							<span class="text-sm font-medium" style="color: var(--text-secondary);">{t('accountSettings.syncServerUrl')}</span>
							<button
								type="button"
								class="p-1.5 rounded transition-colors hover:bg-black/10"
								onclick={() => copyToClipboard(`${window.location.origin}/api/koreader`, 'URL')}
								title={t('account.copyUrl')}
							>
								<Copy class="w-4 h-4" style="color: var(--text-muted);" />
							</button>
						</div>
						<code class="text-sm break-all" style="color: var(--text-primary);">
							{typeof window !== 'undefined' ? `${window.location.origin}/api/koreader` : '/api/koreader'}
						</code>
					</div>

					<!-- Credentials -->
					<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
						<div class="p-4 rounded-lg" style="background-color: var(--bg-tertiary);">
							<div class="flex items-center justify-between mb-2">
								<span class="text-sm font-medium" style="color: var(--text-secondary);">{t('account.username')}</span>
								<button
									type="button"
									class="p-1.5 rounded transition-colors hover:bg-black/10"
									onclick={() => copyToClipboard(koreaderSettings?.username || '', t('account.username'))}
									title={t('accountSettings.copyUsername')}
								>
									<Copy class="w-4 h-4" style="color: var(--text-muted);" />
								</button>
							</div>
							<code class="text-sm" style="color: var(--text-primary);">{koreaderSettings.username}</code>
						</div>

						<div class="p-4 rounded-lg" style="background-color: var(--bg-tertiary);">
							<div class="flex items-center justify-between mb-2">
								<span class="text-sm font-medium" style="color: var(--text-secondary);">{t('account.password')}</span>
							</div>
							<p class="text-sm" style="color: var(--text-muted);">
								{t('accountSettings.passwordKept')}
							</p>
						</div>
					</div>

					<!-- Recent Activity -->
					{#if koreaderSettings.recentActivity && koreaderSettings.recentActivity.length > 0}
						<div class="mt-4">
							<div class="flex items-center gap-2 mb-3">
								<Clock class="w-4 h-4" style="color: var(--text-muted);" />
								<span class="text-sm font-medium" style="color: var(--text-secondary);">{t('accountSettings.recentActivity')}</span>
								<span class="text-xs px-2 py-0.5 rounded-full" style="background-color: var(--bg-tertiary); color: var(--text-muted);">
									{t('accountSettings.total', { count: koreaderSettings.progressEntries })}
								</span>
							</div>
							<div class="space-y-2">
								{#each koreaderSettings.recentActivity as activity}
									<div class="flex items-center gap-3 p-2 rounded-lg text-sm" style="background-color: var(--bg-tertiary);">
										<div class="flex-shrink-0">
											{#if activity.bookId}
												<BookIcon class="w-4 h-4" style="color: var(--accent);" />
											{:else}
												<Unlink class="w-4 h-4" style="color: var(--text-muted);" />
											{/if}
										</div>
										<div class="flex-1 min-w-0">
											<div class="truncate" style="color: var(--text-primary);">
												{activity.bookTitle || t('accountSettings.document', { id: activity.documentHash.substring(0, 8) })}
											</div>
											<div class="flex items-center gap-2 text-xs" style="color: var(--text-muted);">
												{#if activity.percentage !== null}
													<span>{Math.round(activity.percentage * 100)}%</span>
													<span>•</span>
												{/if}
												{#if activity.device}
													<span>{activity.device}</span>
													<span>•</span>
												{/if}
												<span>{formatRelativeTime(activity.updatedAt, activity.timestamp)}</span>
											</div>
										</div>
										{#if activity.percentage !== null}
											<div class="flex-shrink-0 w-16 h-1.5 rounded-full overflow-hidden" style="background-color: var(--bg-secondary);">
												<div
													class="h-full rounded-full"
													style="width: {Math.round(activity.percentage * 100)}%; background-color: var(--accent);"
												></div>
											</div>
										{/if}
										{#if !activity.bookId}
											<button
												type="button"
												class="flex-shrink-0 text-xs px-2 py-1 rounded transition-colors flex items-center gap-1"
												style="background-color: var(--bg-secondary); color: var(--accent);"
												onclick={() => openLinkModal(activity.id)}
												title={t('accountSettings.linkToBookTitle')}
											>
												<Link class="w-3 h-3" />
												{t('accountSettings.link')}
											</button>
										{/if}
										<button
											type="button"
											class="flex-shrink-0 p-1 rounded transition-colors hover:bg-red-500/10"
											onclick={() => deleteProgressEntry(activity.id)}
											disabled={deletingProgressId === activity.id}
											title={t('accountSettings.deleteEntry')}
										>
											{#if deletingProgressId === activity.id}
												<Loader2 class="w-3.5 h-3.5 animate-spin" style="color: var(--text-muted);" />
											{:else}
												<Trash2 class="w-3.5 h-3.5 text-red-400" />
											{/if}
										</button>
									</div>
								{/each}
							</div>
						</div>
					{:else if koreaderSettings.progressEntries > 0}
						<p class="text-sm" style="color: var(--text-muted);">
							{tp('accountSettings.progressSynced', koreaderSettings.progressEntries)}
						</p>
					{:else}
						<p class="text-sm" style="color: var(--text-muted);">
							{t('accountSettings.noActivity')}
						</p>
					{/if}

					<!-- Actions -->
					<div class="flex items-center gap-3 pt-2">
						<button
							type="button"
							class="btn-ghost text-sm flex items-center gap-2"
							onclick={() => { koreaderSettings = null; koreaderLoading = false; }}
						>
							<Edit class="w-4 h-4" />
							{t('accountSettings.editCredentials')}
						</button>
						<button
							type="button"
							class="text-sm flex items-center gap-2 px-3 py-1.5 rounded-lg transition-colors hover:bg-red-500/10"
							style="color: #ef4444;"
							onclick={deleteKoreaderCredentials}
						>
							<Trash2 class="w-4 h-4" />
							{t('common.remove')}
						</button>
					</div>
				</div>
			{:else}
				<!-- Not configured - show setup form -->
				<div class="space-y-4">
					<div class="p-4 rounded-lg" style="background-color: var(--bg-tertiary);">
						<p class="text-sm mb-4" style="color: var(--text-secondary);">
							{t('accountSettings.createCredentialsIntro')}
						</p>

						<div class="space-y-3">
							<div>
								<label for="us-koreader-username" class="block text-sm font-medium mb-1" style="color: var(--text-secondary);">
									{t('account.username')}
								</label>
								<input id="us-koreader-username"
									type="text"
									class="input w-full"
									placeholder={t('accountSettings.usernamePlaceholder')}
									bind:value={koreaderUsername}
									minlength="3"
								/>
							</div>

							<div>
								<label for="us-koreader-password" class="block text-sm font-medium mb-1" style="color: var(--text-secondary);">
									{t('account.password')}
								</label>
								<input id="us-koreader-password"
									type="password"
									class="input w-full"
									placeholder={t('accountSettings.passwordPlaceholder')}
									bind:value={koreaderPassword}
									minlength="6"
								/>
							</div>

							<button
								type="button"
								class="btn-primary w-full flex items-center justify-center gap-2"
								onclick={saveKoreaderCredentials}
								disabled={koreaderSaving}
							>
								{#if koreaderSaving}
									<Loader2 class="w-4 h-4 animate-spin" />
									{t('common.saving')}
								{:else}
									<Save class="w-4 h-4" />
									{t('accountSettings.saveCredentials')}
								{/if}
							</button>
						</div>
					</div>

					<div class="text-sm" style="color: var(--text-muted);">
						<p class="font-medium mb-2">{t('accountSettings.howToKoreader')}</p>
						<ol class="list-decimal list-inside space-y-1">
							<li>{t('accountSettings.koreaderStep1')}</li>
							<li>{t('accountSettings.koreaderStep2')}</li>
							<li>{t('accountSettings.koreaderStep3')}</li>
							<li>{t('accountSettings.koreaderStep4')}</li>
						</ol>
					</div>
				</div>
			{/if}
		</section>

		<!-- Kobo Sync Section -->
		<section class="card p-6">
			<div class="flex items-center justify-between mb-4">
				<div class="flex items-center gap-2">
					<Smartphone class="w-5 h-5" style="color: var(--accent);" />
					<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('accountSettings.koboTitle')}</h2>
				</div>
				{#if koboSettings?.configured}
					<button
						type="button"
						class="text-sm px-3 py-1.5 rounded-lg transition-colors"
						style="background-color: {koboSettings.syncEnabled ? 'var(--accent)' : 'var(--bg-tertiary)'}; color: {koboSettings.syncEnabled ? 'white' : 'var(--text-muted)'};"
						onclick={toggleKoboSync}
					>
						{koboSettings.syncEnabled ? t('accountSettings.syncEnabled') : t('accountSettings.syncDisabled')}
					</button>
				{/if}
			</div>

			<p class="text-sm mb-4" style="color: var(--text-muted);">
				{t('accountSettings.koboIntro')}
			</p>

			<!-- How it works info -->
			<div class="p-3 rounded-lg mb-4 flex gap-3" style="background-color: var(--bg-tertiary); border-left: 3px solid var(--accent);">
				<Info class="w-4 h-4 flex-shrink-0 mt-0.5" style="color: var(--accent);" />
				<div class="text-xs space-y-1" style="color: var(--text-muted);">
					<p><strong style="color: var(--text-secondary);">{t('accountSettings.howItWorksLabel')}</strong> {t('accountSettings.howItWorksText')}</p>
					<p><strong style="color: var(--text-secondary);">{t('accountSettings.tagSyncLabel')}</strong> {t('accountSettings.tagSyncText')}</p>
					<p><strong style="color: var(--text-secondary);">{t('accountSettings.koboStoreLabel')}</strong> {t('accountSettings.koboStoreText')}</p>
				</div>
			</div>

			{#if koboLoading}
				<div class="flex items-center justify-center py-8">
					<Loader2 class="w-6 h-6 animate-spin" style="color: var(--text-muted);" />
				</div>
			{:else if koboSettings?.configured}
				<!-- Configured - show sync URL and settings -->
				<div class="space-y-4">
					<!-- Sync URL -->
					<div class="p-4 rounded-lg" style="background-color: var(--bg-tertiary);">
						<div class="flex items-center justify-between mb-2">
							<span class="text-sm font-medium" style="color: var(--text-secondary);">{t('accountSettings.koboSyncUrl')}</span>
							<button
								type="button"
								class="p-1.5 rounded transition-colors hover:bg-black/10"
								onclick={() => copyToClipboard(`${window.location.origin}/api/kobo/${koboSettings?.token}`, 'URL')}
								title={t('account.copyUrl')}
							>
								<Copy class="w-4 h-4" style="color: var(--text-muted);" />
							</button>
						</div>
						<code class="text-sm break-all" style="color: var(--text-primary);">
							{typeof window !== 'undefined' ? `${window.location.origin}/api/kobo/${showKoboToken ? koboSettings.token : '••••••••'}` : `/api/kobo/${showKoboToken ? koboSettings?.token : '••••••••'}`}
						</code>
						<div class="flex items-center gap-2 mt-2">
							<button
								type="button"
								class="text-xs px-2 py-1 rounded transition-colors flex items-center gap-1"
								style="background-color: var(--bg-secondary); color: var(--text-muted);"
								onclick={() => showKoboToken = !showKoboToken}
							>
								<Eye class="w-3 h-3" />
								{showKoboToken ? t('tokens.hideToken') : t('tokens.showToken')}
							</button>
						</div>
					</div>

					<!-- Connected Devices -->
					{#if koboSettings.devices && koboSettings.devices.length > 0}
						<div>
							<div class="flex items-center gap-2 mb-3">
								<Tablet class="w-4 h-4" style="color: var(--text-muted);" />
								<span class="text-sm font-medium" style="color: var(--text-secondary);">{t('accountSettings.connectedDevices')}</span>
							</div>
							<div class="space-y-2">
								{#each koboSettings.devices as device}
									<div class="flex items-center justify-between p-3 rounded-lg" style="background-color: var(--bg-tertiary);">
										<div class="flex items-center gap-3">
											<Smartphone class="w-5 h-5" style="color: var(--accent);" />
											<div>
												<p class="font-medium text-sm" style="color: var(--text-primary);">
													{device.deviceModel || t('accountSettings.koboDevice')}
												</p>
												<p class="text-xs" style="color: var(--text-muted);">
													{device.deviceId.substring(0, 16)}...
												</p>
											</div>
										</div>
										{#if device.lastSyncAt}
											<span class="text-xs" style="color: var(--text-muted);">
												{t('accountSettings.lastSync', { time: formatRelativeTime(device.lastSyncAt, null) })}
											</span>
										{/if}
									</div>
								{/each}
							</div>
						</div>
					{/if}

					<!-- Setup Instructions -->
					<div class="p-4 rounded-lg" style="background-color: var(--bg-tertiary);">
						<p class="font-medium mb-3" style="color: var(--text-secondary);">{t('accountSettings.setupInstructions')}</p>

						<div class="space-y-4 text-sm" style="color: var(--text-muted);">
							<!-- Step 1 -->
							<div class="flex gap-3">
								<span class="flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold" style="background-color: var(--accent); color: white;">1</span>
								<div>
									<p class="font-medium" style="color: var(--text-primary);">{t('accountSettings.koboStep1Title')}</p>
									<p>{t('accountSettings.koboStep1Text')}</p>
								</div>
							</div>

							<!-- Step 2 -->
							<div class="flex gap-3">
								<span class="flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold" style="background-color: var(--accent); color: white;">2</span>
								<div>
									<p class="font-medium" style="color: var(--text-primary);">{t('accountSettings.koboStep2Title')}</p>
									<p>{t('accountSettings.koboStep2Text')}</p>
									<ul class="list-disc list-inside ml-2 mt-1 space-y-0.5">
										<li><strong>Windows:</strong> {t('accountSettings.koboStep2Windows')}</li>
										<li><strong>macOS:</strong> {t('accountSettings.press')} <code class="px-1 py-0.5 rounded text-xs" style="background-color: var(--bg-secondary);">Cmd + Shift + .</code></li>
										<li><strong>Linux:</strong> {t('accountSettings.press')} <code class="px-1 py-0.5 rounded text-xs" style="background-color: var(--bg-secondary);">Ctrl + H</code> {t('accountSettings.inFileManager')}</li>
									</ul>
								</div>
							</div>

							<!-- Step 3 -->
							<div class="flex gap-3">
								<span class="flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold" style="background-color: var(--accent); color: white;">3</span>
								<div>
									<p class="font-medium" style="color: var(--text-primary);">{t('accountSettings.koboStep3Title')}</p>
									<p>{t('accountSettings.koboStep3Text')}</p>
									<code class="block mt-1 p-2 rounded text-xs break-all" style="background-color: var(--bg-secondary);">.kobo/Kobo/Kobo eReader.conf</code>
									<p class="mt-1">{t('accountSettings.koboStep3Editor')}</p>
								</div>
							</div>

							<!-- Step 4 -->
							<div class="flex gap-3">
								<span class="flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold" style="background-color: var(--accent); color: white;">4</span>
								<div>
									<p class="font-medium" style="color: var(--text-primary);">{t('accountSettings.koboStep4Title')}</p>
									<p>{t('accountSettings.koboStep4Before')} <code class="px-1 py-0.5 rounded text-xs" style="background-color: var(--bg-secondary);">[OneStoreServices]</code>{t('accountSettings.koboStep4After')}</p>
									<code class="block mt-1 p-2 rounded text-xs break-all" style="background-color: var(--bg-secondary);">api_endpoint={typeof window !== 'undefined' ? `${window.location.origin}/api/kobo/${koboSettings?.token}` : 'YOUR_SYNC_URL'}</code>
									<p class="mt-1 text-xs" style="color: var(--text-muted);">{t('accountSettings.koboStep4Missing')}</p>
								</div>
							</div>

							<!-- Step 5 -->
							<div class="flex gap-3">
								<span class="flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold" style="background-color: var(--accent); color: white;">5</span>
								<div>
									<p class="font-medium" style="color: var(--text-primary);">{t('accountSettings.koboStep5Title')}</p>
									<p>{t('accountSettings.koboStep5Text')}</p>
								</div>
							</div>
						</div>

						<!-- Example config -->
						<details class="mt-4">
							<summary class="cursor-pointer text-sm font-medium" style="color: var(--accent);">{t('accountSettings.exampleConfig')}</summary>
							<pre class="mt-2 p-3 rounded text-xs overflow-x-auto" style="background-color: var(--bg-secondary); color: var(--text-primary);">[OneStoreServices]
api_endpoint={typeof window !== 'undefined' ? `${window.location.origin}/api/kobo/${koboSettings?.token}` : 'https://your-bookshelf-url/api/kobo/YOUR_TOKEN'}</pre>
						</details>
					</div>

					<!-- Tag reminder -->
					<div class="flex items-start gap-3 p-3 rounded-lg" style="background-color: var(--bg-tertiary);">
						<Tag class="w-4 h-4 flex-shrink-0 mt-0.5" style="color: var(--accent);" />
						<div class="text-sm">
							<p class="font-medium" style="color: var(--text-secondary);">{t('accountSettings.tagReminderTitle')}</p>
							<p style="color: var(--text-muted);">{t('accountSettings.tagReminderBefore')} <strong>"kobo"</strong> {t('accountSettings.tagReminderAfter')}</p>
						</div>
					</div>

					<!-- Troubleshooting -->
					<details class="text-sm">
						<summary class="cursor-pointer font-medium py-2" style="color: var(--text-secondary);">{t('accountSettings.troubleshooting')}</summary>
						<div class="mt-2 space-y-2 pl-4" style="color: var(--text-muted);">
							<p><strong>{t('accountSettings.troubleNotAppearing')}</strong> {t('accountSettings.troubleNotAppearingText')}</p>
							<p><strong>{t('accountSettings.troubleNotWorking')}</strong> {t('accountSettings.troubleNotWorkingText')}</p>
							<p><strong>{t('accountSettings.troubleHttps')}</strong> {t('accountSettings.troubleHttpsText')}</p>
							<p><strong>{t('accountSettings.troubleRevert')}</strong> {t('accountSettings.troubleRevertBefore')} <code class="px-1 py-0.5 rounded text-xs" style="background-color: var(--bg-secondary);">api_endpoint</code> {t('accountSettings.troubleRevertAfter')}</p>
						</div>
					</details>

					<!-- Actions -->
					<div class="flex items-center gap-3 pt-2">
						<button
							type="button"
							class="btn-ghost text-sm flex items-center gap-2"
							onclick={regenerateKoboToken}
						>
							<RefreshCw class="w-4 h-4" />
							{t('accountSettings.regenerateToken')}
						</button>
						<button
							type="button"
							class="text-sm flex items-center gap-2 px-3 py-1.5 rounded-lg transition-colors hover:bg-red-500/10"
							style="color: #ef4444;"
							onclick={deleteKoboSettings}
						>
							<Power class="w-4 h-4" />
							{t('accountSettings.disableSync')}
						</button>
					</div>
				</div>
			{:else}
				<!-- Not configured - show enable button -->
				<div class="text-center py-6">
					<Smartphone class="w-12 h-12 mx-auto mb-3 opacity-30" style="color: var(--text-muted);" />
					<p class="font-medium mb-2" style="color: var(--text-primary);">{t('accountSettings.koboNotConfigured')}</p>
					<p class="text-sm mb-4" style="color: var(--text-muted);">
						{t('accountSettings.koboNotConfiguredText')}
					</p>
					<button
						type="button"
						class="btn-primary flex items-center gap-2 mx-auto"
						onclick={enableKoboSync}
						disabled={koboSaving}
					>
						{#if koboSaving}
							<Loader2 class="w-4 h-4 animate-spin" />
							{t('accountSettings.enabling')}
						{:else}
							<Power class="w-4 h-4" />
							{t('accountSettings.enableKobo')}
						{/if}
					</button>
				</div>
			{/if}
		</section>

		<!-- Library Sharing Section -->
		<section class="card p-6">
			<div class="flex items-center justify-between mb-4">
				<div class="flex items-center gap-2">
					<Users class="w-5 h-5" style="color: var(--accent);" />
					<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('accountSettings.librarySharing')}</h2>
				</div>
				{#if data.librarySharing?.shareableUsers?.length > 0}
					<button
						type="button"
						class="btn-primary flex items-center gap-2 text-sm"
						onclick={() => showShareModal = true}
					>
						<UserPlus class="w-4 h-4" />
						{t('accountSettings.shareLibrary')}
					</button>
				{/if}
			</div>

			<p class="text-sm mb-4" style="color: var(--text-muted);">
				{t('accountSettings.sharingIntro')}
			</p>

			<!-- My Shares (Who I'm sharing with) -->
			{#if data.librarySharing?.myShares?.length > 0}
				<div class="mb-6">
					<h3 class="text-sm font-medium mb-3" style="color: var(--text-secondary);">
						{t('accountSettings.peopleWithAccess')}
					</h3>
					<div class="space-y-2">
						{#each data.librarySharing.myShares as share}
							<div class="flex items-center justify-between p-3 rounded-lg" style="background-color: var(--bg-tertiary);">
								<div class="flex items-center gap-3">
									<div
										class="w-10 h-10 rounded-full flex items-center justify-center text-white font-bold"
										style="background: var(--accent);"
									>
										{(share.sharedWithName || share.sharedWithEmail || '?').charAt(0).toUpperCase()}
									</div>
									<div>
										<p class="font-medium" style="color: var(--text-primary);">
											{share.sharedWithName || share.sharedWithEmail}
										</p>
										{#if share.sharedWithName && share.sharedWithEmail}
											<p class="text-xs" style="color: var(--text-muted);">{share.sharedWithEmail}</p>
										{/if}
									</div>
								</div>
								<div class="flex items-center gap-3">
									<select
										class="form-input text-sm"
										value={share.permission}
										onchange={(e) => updateSharePermission(share.sharedWithId, (e.target as HTMLSelectElement).value)}
									>
										<option value="read">{t('accountSettings.permRead')}</option>
										<option value="read_write">{t('accountSettings.permReadWrite')}</option>
										<option value="full">{t('accountSettings.permFull')}</option>
									</select>
									<button
										type="button"
										class="p-2 rounded-lg hover:bg-red-500/10 transition-colors"
										title={t('accountSettings.removeAccess')}
										onclick={() => removeLibraryShare(share.sharedWithId)}
										disabled={removingShareId === share.sharedWithId}
									>
										{#if removingShareId === share.sharedWithId}
											<Loader2 class="w-4 h-4 animate-spin" style="color: var(--text-muted);" />
										{:else}
											<Trash2 class="w-4 h-4 text-red-400" />
										{/if}
									</button>
								</div>
							</div>
						{/each}
					</div>
				</div>
			{/if}

			<!-- Libraries Shared With Me -->
			{#if data.librarySharing?.sharedWithMe?.length > 0}
				<div>
					<h3 class="text-sm font-medium mb-3" style="color: var(--text-secondary);">
						{t('accountSettings.sharedWithYou')}
					</h3>
					<div class="space-y-2">
						{#each data.librarySharing.sharedWithMe as share}
							{@const perm = permissionLabels[share.permission] || permissionLabels.read}
							{@const PermIcon = perm.icon}
							<div class="flex items-center justify-between p-3 rounded-lg" style="background-color: var(--bg-tertiary);">
								<div class="flex items-center gap-3">
									<div
										class="w-10 h-10 rounded-full flex items-center justify-center text-white font-bold"
										style="background: #6366f1;"
									>
										{(share.ownerName || share.ownerEmail || '?').charAt(0).toUpperCase()}
									</div>
									<div>
										<p class="font-medium" style="color: var(--text-primary);">
											{t('accountSettings.ownerLibrary', { name: share.ownerName || share.ownerEmail || '' })}
										</p>
										{#if share.ownerName && share.ownerEmail}
											<p class="text-xs" style="color: var(--text-muted);">{share.ownerEmail}</p>
										{/if}
									</div>
								</div>
								<div class="flex items-center gap-2">
									<span class="flex items-center gap-1 text-xs px-2 py-1 rounded-full" style="background: var(--bg-secondary); color: var(--text-secondary);">
										<PermIcon class="w-3 h-3" />
										{perm.label}
									</span>
								</div>
							</div>
						{/each}
					</div>
				</div>
			{/if}

			<!-- Empty State -->
			{#if (!data.librarySharing?.myShares || data.librarySharing.myShares.length === 0) && (!data.librarySharing?.sharedWithMe || data.librarySharing.sharedWithMe.length === 0)}
				<div class="text-center py-8" style="color: var(--text-muted);">
					<Users class="w-12 h-12 mx-auto mb-3 opacity-30" />
					<p class="font-medium">{t('accountSettings.noShared')}</p>
					<p class="text-sm mt-1">{t('accountSettings.noSharedText')}</p>
				</div>
			{/if}
		</section>
	</div>
</div>

<!-- Share Library Modal -->
{#if showShareModal}
	<div class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
		<div class="bg-white dark:bg-gray-800 rounded-xl shadow-2xl w-full max-w-md" style="background-color: var(--bg-secondary);">
			<div class="flex items-center justify-between px-6 py-4 border-b" style="border-color: var(--border-color);">
				<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('accountSettings.shareYourLibrary')}</h2>
				<button aria-label={t('common.close')}
					type="button"
					class="p-2 rounded-lg transition-colors hover:bg-gray-100 dark:hover:bg-gray-700"
					onclick={() => showShareModal = false}
				>
					<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
					</svg>
				</button>
			</div>

			<div class="p-6 space-y-4">
				<!-- User Selection -->
				<div>
					<label for="us-share-user" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">
						{t('accountSettings.shareWith')}
					</label>
					<select id="us-share-user" class="form-input w-full" bind:value={selectedUserId}>
						<option value={null}>{t('accountSettings.selectUser')}</option>
						{#each data.librarySharing?.shareableUsers || [] as user}
							<option value={user.id}>{user.username} ({user.email})</option>
						{/each}
					</select>
				</div>

				<!-- Permission Level -->
				<div>
					<span class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">
						{t('accountSettings.permissionLevel')}
					</span>
					<div class="space-y-2">
						{#each Object.entries(permissionLabels) as [value, { label, description, icon: PermIcon }]}
							<label
								class="flex items-center gap-3 p-3 rounded-lg cursor-pointer border transition-all"
								style="background-color: {selectedPermission === value ? 'var(--accent)' : 'var(--bg-tertiary)'};
								       border-color: {selectedPermission === value ? 'var(--accent)' : 'var(--border-color)'};
								       color: {selectedPermission === value ? 'white' : 'var(--text-primary)'};"
							>
								<input
									type="radio"
									name="permission"
									{value}
									bind:group={selectedPermission}
									class="sr-only"
								/>
								<PermIcon class="w-5 h-5" />
								<div>
									<p class="font-medium">{label}</p>
									<p class="text-xs opacity-75">{description}</p>
								</div>
							</label>
						{/each}
					</div>
				</div>
			</div>

			<div class="flex justify-end gap-3 px-6 py-4 border-t" style="border-color: var(--border-color);">
				<button
					type="button"
					class="btn-ghost"
					onclick={() => showShareModal = false}
				>
					{t('common.cancel')}
				</button>
				<button
					type="button"
					class="btn-primary flex items-center gap-2"
					onclick={shareLibrary}
					disabled={sharingInProgress || !selectedUserId}
				>
					{#if sharingInProgress}
						<Loader2 class="w-4 h-4 animate-spin" />
					{:else}
						<UserPlus class="w-4 h-4" />
					{/if}
					{t('accountSettings.shareLibrary')}
				</button>
			</div>
		</div>
	</div>
{/if}

<!-- Link to Book Modal -->
{#if showLinkModal}
	<div class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
		<div class="rounded-xl shadow-2xl w-full max-w-md" style="background-color: var(--bg-secondary);">
			<div class="flex items-center justify-between px-6 py-4 border-b" style="border-color: var(--border-color);">
				<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('accountSettings.linkToBook')}</h2>
				<button aria-label={t('common.close')}
					type="button"
					class="p-2 rounded-lg transition-colors hover:bg-gray-100 dark:hover:bg-gray-700"
					onclick={() => { showLinkModal = false; linkingProgressId = null; }}
				>
					<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" style="color: var(--text-muted);">
						<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
					</svg>
				</button>
			</div>

			<div class="p-6 space-y-4">
				<p class="text-sm" style="color: var(--text-muted);">
					{t('accountSettings.linkSearchIntro')}
				</p>

				<!-- Search Input -->
				<div class="flex gap-2">
					<input
						type="text"
						class="form-input flex-1"
						placeholder={t('accountSettings.linkSearchPlaceholder')}
						bind:value={linkSearchQuery}
						onkeydown={(e) => e.key === 'Enter' && searchBooksForLink()}
					/>
					<button
						type="button"
						class="btn-primary px-4"
						onclick={searchBooksForLink}
						disabled={linkSearching}
					>
						{#if linkSearching}
							<Loader2 class="w-4 h-4 animate-spin" />
						{:else}
							{t('common.search')}
						{/if}
					</button>
				</div>

				<!-- Search Results -->
				{#if linkSearchResults.length > 0}
					<div class="max-h-60 overflow-y-auto space-y-2">
						{#each linkSearchResults as book}
							<button
								type="button"
								class="w-full text-left p-3 rounded-lg transition-colors flex items-center gap-3 hover:bg-gray-100 dark:hover:bg-gray-700"
								style="background-color: var(--bg-tertiary);"
								onclick={() => linkProgressToBook(book.id)}
							>
								<BookIcon class="w-5 h-5 flex-shrink-0" style="color: var(--accent);" />
								<div class="flex-1 min-w-0">
									<div class="font-medium truncate" style="color: var(--text-primary);">{book.title}</div>
									{#if book.author}
										<div class="text-xs truncate" style="color: var(--text-muted);">{book.author}</div>
									{/if}
								</div>
								<Link class="w-4 h-4 flex-shrink-0" style="color: var(--text-muted);" />
							</button>
						{/each}
					</div>
				{:else if linkSearchQuery && !linkSearching}
					<p class="text-sm text-center py-4" style="color: var(--text-muted);">
						{t('accountSettings.noBooksFound')}
					</p>
				{/if}
			</div>

			<div class="flex justify-end px-6 py-4 border-t" style="border-color: var(--border-color);">
				<button
					type="button"
					class="btn-ghost"
					onclick={() => { showLinkModal = false; linkingProgressId = null; }}
				>
					{t('common.cancel')}
				</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.form-input {
		padding: 0.5rem 0.75rem;
		border-radius: 0.5rem;
		background-color: var(--bg-tertiary);
		border: 1px solid var(--border-color);
		color: var(--text-primary);
		font-size: 0.875rem;
	}

	.form-input:focus {
		outline: none;
		border-color: var(--accent);
	}

	.toggle {
		width: 2.5rem;
		height: 1.25rem;
		appearance: none;
		background-color: var(--border-color);
		border-radius: 9999px;
		cursor: pointer;
		position: relative;
		transition: background-color 0.2s;
	}

	.toggle::before {
		content: '';
		position: absolute;
		top: 2px;
		left: 2px;
		width: 1rem;
		height: 1rem;
		background-color: white;
		border-radius: 50%;
		transition: transform 0.2s;
	}

	.toggle:checked {
		background-color: var(--accent);
	}

	.toggle:checked::before {
		transform: translateX(1.25rem);
	}

	input[type="range"] {
		-webkit-appearance: none;
		appearance: none;
		height: 6px;
		border-radius: 3px;
		background: var(--border-color);
	}

	input[type="range"]::-webkit-slider-thumb {
		-webkit-appearance: none;
		width: 18px;
		height: 18px;
		border-radius: 50%;
		background: var(--accent);
		cursor: pointer;
	}

	input[type="color"] {
		-webkit-appearance: none;
		appearance: none;
		border: none;
		padding: 0;
	}

	input[type="color"]::-webkit-color-swatch-wrapper {
		padding: 0;
	}

	input[type="color"]::-webkit-color-swatch {
		border: 2px solid var(--border-color);
		border-radius: 0.5rem;
	}
</style>
