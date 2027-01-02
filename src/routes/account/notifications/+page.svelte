<script lang="ts">
	import { beforeNavigate } from '$app/navigation';
	import { Bell, Save, Loader2, Check } from '@lucide/svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import { t } from '#lib/i18n/index.ts';
	import { NOTIFICATION_FIELDS, hasUnsavedChanges } from '#lib/utils/accountSections.ts';
	import { savePreferenceFields } from '#lib/utils/preferencesClient.ts';

	let { data } = $props();

	let preferences = $state({ ...data.preferences });
	// What the server holds: the unsaved-changes check compares against it
	let savedPreferences = $state({ ...data.preferences });

	let saving = $state(false);
	let saved = $state(false);
	let testingNotification = $state(false);
	let notificationTestResult = $state<{ success: boolean; error?: string } | null>(null);

	beforeNavigate((navigation) => {
		if (navigation.type === 'leave') return;
		if (hasUnsavedChanges(preferences, savedPreferences, NOTIFICATION_FIELDS) && !confirm(t('account.unsavedConfirm'))) {
			navigation.cancel();
		}
	});

	async function save() {
		saving = true;
		saved = false;
		const result = await savePreferenceFields(preferences, NOTIFICATION_FIELDS);
		saving = false;
		if (!result) return;

		savedPreferences = { ...preferences };
		saved = true;
		setTimeout(() => (saved = false), 2000);
	}

	async function sendTestNotification() {
		// First save preferences to ensure topic is stored
		await save();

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
	<title>{t('account.navNotifications')} | {t('account.title')}</title>
</svelte:head>

<div>
	<div class="flex flex-wrap items-center justify-between gap-3 mb-6">
		<h1 class="text-2xl font-bold" style="color: var(--text-primary);">{t('account.navNotifications')}</h1>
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

	<section class="card p-6" id="notifications">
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

							{#if data.absAvailable}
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

							{#if data.hardcoverAvailable}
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
</style>
