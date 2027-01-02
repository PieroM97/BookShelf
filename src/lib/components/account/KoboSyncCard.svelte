<script lang="ts">
	import { Loader2, Eye, Tablet, Copy, RefreshCw, Info, Smartphone, Power, Tag } from '@lucide/svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import { t } from '#lib/i18n/index.ts';
	import { formatRelativeTime, copyToClipboard } from '#lib/components/account/deviceSync.ts';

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
</script>

<section class="card p-6" id="kobo">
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
