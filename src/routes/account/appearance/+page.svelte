<script lang="ts">
	import { beforeNavigate, invalidateAll } from '$app/navigation';
	import { Palette, Layout, BookOpen, RotateCcw, Save, Loader2, Check, Sun, Moon, Monitor, Grid, List, Table } from '@lucide/svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import { t, currentLocale, setLocale, LOCALES, LOCALE_NAMES } from '#lib/i18n/index.ts';
	import { theme as themeStore, type Theme } from '#lib/stores/theme.ts';
	import { APPEARANCE_FIELDS, hasUnsavedChanges } from '#lib/utils/accountSections.ts';
	import { savePreferenceFields } from '#lib/utils/preferencesClient.ts';

	let { data } = $props();

	let preferences = $state({ ...data.preferences });
	// What the server holds: the unsaved-changes check compares against it
	let savedPreferences = $state({ ...data.preferences });

	let saving = $state(false);
	let saved = $state(false);
	let resetting = $state(false);

	// Leaving with unsaved changes asks first; leaving anyway drops the theme preview
	beforeNavigate((navigation) => {
		if (navigation.type === 'leave') return;
		if (!hasUnsavedChanges(preferences, savedPreferences, APPEARANCE_FIELDS)) return;
		if (!confirm(t('account.unsavedConfirm'))) {
			navigation.cancel();
			return;
		}
		themeStore.set(savedPreferences.theme as Theme);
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

	async function save() {
		saving = true;
		saved = false;
		const result = await savePreferenceFields(preferences, APPEARANCE_FIELDS);
		saving = false;
		if (!result) return;

		savedPreferences = { ...preferences };
		saved = true;
		themeStore.set(preferences.theme as Theme);
		invalidateAll();
		setTimeout(() => (saved = false), 2000);
	}

	async function resetPreferences() {
		// Resetting clears every preference, the notifications and the home layout included
		if (!confirm(t('accountSettings.resetConfirm'))) return;

		resetting = true;

		try {
			const res = await fetch('/api/account/preferences', {
				method: 'DELETE'
			});

			if (res.ok) {
				const result = await res.json();
				preferences = result.preferences;
				savedPreferences = { ...result.preferences };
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
</script>

<svelte:head>
	<title>{t('account.navAppearance')} | {t('account.title')}</title>
</svelte:head>

<div>
	<div class="flex flex-wrap items-center justify-between gap-3 mb-6">
		<h1 class="text-2xl font-bold" style="color: var(--text-primary);">{t('account.navAppearance')}</h1>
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
				onclick={save}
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

			<!-- Language: remembered in this browser, like the switch in the user menu -->
			<div class="mt-6">
				<span class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">{t('top.language')}</span>
				<div class="flex gap-2">
					{#each LOCALES as code}
						<button
							type="button"
							class="px-4 py-2 rounded-lg border transition-all"
							style="background-color: {currentLocale() === code ? 'var(--accent)' : 'var(--bg-tertiary)'};
							       border-color: {currentLocale() === code ? 'var(--accent)' : 'var(--border-color)'};
							       color: {currentLocale() === code ? 'white' : 'var(--text-secondary)'};"
							aria-pressed={currentLocale() === code}
							onclick={() => setLocale(code)}
						>
							{LOCALE_NAMES[code]}
						</button>
					{/each}
				</div>
				<p class="text-xs mt-1" style="color: var(--text-muted);">{t('accountSettings.languageHint')}</p>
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
	</div>
</div>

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
