<script lang="ts">
	import { Headphones, Loader2, Unlink, KeyRound, AlertCircle, Info } from '@lucide/svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import { t, tp, currentLocale } from '#lib/i18n/index.ts';

	interface Connection {
		connected: boolean;
		absUsername: string | null;
		keySource: 'own' | 'site' | null;
		keyFingerprint: string | null;
		syncListening: boolean;
		pending: boolean;
		connectedAt: string | null;
		connectedByOther: boolean;
		lastSyncAt: string | null;
		lastError: string | null;
		lastErrorAt: string | null;
	}
	interface AbsCardData {
		available: boolean;
		baseUrl: string | null;
		secretAvailable: boolean;
		connection: Connection;
		cadence: { scheduled: boolean; intervalMinutes: number };
		unplaced: number;
	}

	let { initial }: { initial: AbsCardData } = $props();

	let card = $state<AbsCardData>(structuredClone(initial));
	let apiKey = $state('');
	let replacing = $state(false);
	let busy = $state<'connect' | 'toggle' | 'disconnect' | 'import' | null>(null);
	let message = $state<string | null>(null);

	const conn = $derived(card.connection);

	const ERROR_TEXT: Record<string, string> = $derived({
		key_rejected: t('absAccount.errorKeyRejected'),
		identity_changed: t('absAccount.errorIdentityChanged'),
		identity_conflict: t('absAccount.errorIdentityConflict'),
		decrypt_failed: t('absAccount.errorDecryptFailed')
	});

	function every(minutes: number): string {
		if (minutes % 1440 === 0) return tp('absAccount.days', minutes / 1440);
		if (minutes % 60 === 0) return tp('absAccount.hours', minutes / 60);
		return tp('absAccount.minutes', minutes);
	}

	async function reload() {
		const res = await fetch('/api/account/abs');
		if (res.ok) card = await res.json();
	}

	async function connect() {
		busy = 'connect';
		message = null;
		try {
			const res = await fetch('/api/account/abs', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ apiKey })
			});
			const body = await res.json();
			if (!res.ok) {
				message = body.message ?? t('absAccount.connectFailed');
				return;
			}
			apiKey = '';
			replacing = false;
			toasts.success(t('absAccount.connectedAs', { name: body.connection.absUsername ?? t('absAccount.yourAccount') }));
			await reload();
		} catch {
			message = t('absAccount.connectFailed');
		} finally {
			busy = null;
		}
	}

	async function toggleSync() {
		busy = 'toggle';
		try {
			const res = await fetch('/api/account/abs', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ syncListening: !conn.syncListening })
			});
			if (res.ok) await reload();
			else toasts.error((await res.json()).message ?? t('absAccount.settingFailed'));
		} finally {
			busy = null;
		}
	}

	async function importHistory() {
		busy = 'import';
		try {
			const preview = await fetch('/api/account/abs/import-history');
			const counts = await preview.json();
			if (!preview.ok) {
				toasts.error(counts.message ?? t('absAccount.historyCheckFailed'));
				return;
			}
			if (counts.added === 0 && counts.changed === 0) {
				toasts.success(t('absAccount.nothingToAdd'));
				return;
			}
			const amounts = { added: tp('common.books', counts.added), changed: tp('common.books', counts.changed) };
			const question = counts.added > 0 && counts.changed > 0 ? t('absAccount.confirmImportBoth', amounts) : counts.added > 0 ? t('absAccount.confirmImportAdd', amounts) : t('absAccount.confirmImportChange', amounts);
			if (!confirm(question)) return;
			const res = await fetch('/api/account/abs/import-history', { method: 'POST' });
			const body = await res.json();
			if (!res.ok) toasts.error(body.message ?? t('absAccount.importFailed'));
			else toasts.success(t('absAccount.imported', { added: body.added, changed: body.changed }));
		} finally {
			busy = null;
		}
	}

	async function disconnect() {
		if (!confirm(t('absAccount.confirmDisconnect'))) return;
		busy = 'disconnect';
		try {
			const res = await fetch('/api/account/abs', { method: 'DELETE' });
			if (res.ok) {
				toasts.success(t('absAccount.disconnected'));
				await reload();
			} else {
				toasts.error((await res.json()).message ?? t('absAccount.disconnectFailed'));
			}
		} finally {
			busy = null;
		}
	}
</script>

<section class="card p-6" id="audiobookshelf">
	<div class="flex items-center gap-2 mb-4">
		<Headphones class="w-5 h-5" style="color: var(--accent);" />
		<h2 class="text-lg font-semibold" style="color: var(--text-primary);">Audiobookshelf</h2>
	</div>

	<p class="text-sm mb-4" style="color: var(--text-muted);">
		{t('absAccount.introBefore')} <span class="font-mono" style="color: var(--text-secondary);">{card.baseUrl}</span>
		{t('absAccount.introAfter')}
	</p>

	{#if !card.secretAvailable}
		<div class="p-3 rounded-lg mb-4 flex gap-3" style="background-color: var(--bg-tertiary); border-left: 3px solid #f59e0b;">
			<AlertCircle class="w-4 h-4 flex-shrink-0 mt-0.5" style="color: #f59e0b;" />
			<p class="text-sm" style="color: var(--text-secondary);">{t('absAccount.noSecret')}</p>
		</div>
	{/if}

	{#if conn.connected}
		<div class="space-y-4">
			<div class="p-4 rounded-lg text-sm space-y-1" style="background-color: var(--bg-tertiary);">
				{#if conn.pending}
					<p style="color: var(--text-primary);">{t('absAccount.pending')}</p>
				{:else}
					<p style="color: var(--text-primary);">{t('absAccount.connectedAsLabel')} <strong>{conn.absUsername ?? t('absAccount.unknown')}</strong></p>
				{/if}
				{#if conn.keySource === 'site'}
					<p style="color: var(--text-muted);">{t('absAccount.siteKey')}</p>
				{:else if conn.keyFingerprint}
					<p style="color: var(--text-muted);">{t('absAccount.keyFingerprint')} <span class="font-mono">{conn.keyFingerprint.slice(0, 8)}</span></p>
				{/if}
				{#if conn.connectedByOther}
					<p style="color: var(--text-muted);">{t('absAccount.connectedByOther')}</p>
				{/if}
				{#if conn.lastSyncAt}<p style="color: var(--text-muted);">{t('absAccount.lastSynced', { date: new Date(conn.lastSyncAt).toLocaleString(currentLocale()) })}</p>{/if}
			</div>

			{#if conn.lastError}
				<div class="p-3 rounded-lg flex gap-3" style="background-color: var(--bg-tertiary); border-left: 3px solid #ef4444;">
					<AlertCircle class="w-4 h-4 flex-shrink-0 mt-0.5" style="color: #ef4444;" />
					<p class="text-sm" style="color: var(--text-secondary);">{ERROR_TEXT[conn.lastError] ?? t('absAccount.errorUnreachable', { error: conn.lastError })}</p>
				</div>
			{/if}

			<label class="flex items-center justify-between p-3 rounded-lg cursor-pointer" style="background-color: var(--bg-tertiary);">
				<div class="pr-4">
					<p class="font-medium" style="color: var(--text-primary);">{t('absAccount.syncListening')}</p>
					<p class="text-sm" style="color: var(--text-muted);">
						{t('absAccount.syncListeningDesc')}
					</p>
				</div>
				<input type="checkbox" class="toggle" checked={conn.syncListening} disabled={busy !== null} onchange={toggleSync} />
			</label>

			<div class="p-3 rounded-lg flex gap-3" style="background-color: var(--bg-tertiary); border-left: 3px solid var(--accent);">
				<Info class="w-4 h-4 flex-shrink-0 mt-0.5" style="color: var(--accent);" />
				<div class="text-sm space-y-1" style="color: var(--text-muted);">
					{#if card.cadence.scheduled}
						<p>{t('absAccount.cadence', { interval: every(card.cadence.intervalMinutes) })}</p>
					{:else}
						<p>{t('absAccount.notScheduled')}</p>
					{/if}
					{#if card.unplaced > 0}
						<p>{tp('absAccount.unplaced', card.unplaced)}</p>
					{/if}
				</div>
			</div>

			{#if !conn.pending && !conn.lastError}
				<div>
					<button type="button" class="btn-secondary flex items-center gap-2" disabled={busy !== null} onclick={importHistory}>
						{#if busy === 'import'}<Loader2 class="w-4 h-4 animate-spin" />{/if} {t('absAccount.importHistory')}
					</button>
					<p class="text-xs mt-1" style="color: var(--text-muted);">{t('absAccount.importHistoryHelp')}</p>
				</div>
			{/if}

			{#if replacing}
				<div class="flex gap-2">
					<input type="password" class="input flex-1" placeholder={t('absAccount.newKeyPlaceholder')} bind:value={apiKey} autocomplete="off" />
					<button type="button" class="btn-accent flex items-center gap-2" disabled={!apiKey.trim() || busy !== null || !card.secretAvailable} onclick={connect}>
						{#if busy === 'connect'}<Loader2 class="w-4 h-4 animate-spin" />{/if} {t('absAccount.testReplace')}
					</button>
					<button type="button" class="btn-ghost" onclick={() => { replacing = false; apiKey = ''; message = null; }}>{t('common.cancel')}</button>
				</div>
			{/if}
			{#if message}<p class="text-sm" style="color: #ef4444;">{message}</p>{/if}

			<div class="flex gap-2 flex-wrap">
				{#if !replacing}
					<button type="button" class="btn-secondary flex items-center gap-2" disabled={busy !== null || !card.secretAvailable} onclick={() => (replacing = true)}>
						<KeyRound class="w-4 h-4" /> {conn.keySource === 'site' ? t('absAccount.useOwnKey') : t('absAccount.replaceKey')}
					</button>
				{/if}
				<button type="button" class="btn-ghost flex items-center gap-2" style="color: #ef4444;" disabled={busy !== null} onclick={disconnect}>
					{#if busy === 'disconnect'}<Loader2 class="w-4 h-4 animate-spin" />{:else}<Unlink class="w-4 h-4" />{/if} {t('absAccount.disconnect')}
				</button>
			</div>
		</div>
	{:else}
		<div class="space-y-3">
			<p class="text-sm" style="color: var(--text-secondary);">
				{t('absAccount.setupHelp')}
			</p>
			<div class="flex gap-2">
				<input type="password" class="input flex-1" placeholder={t('absAccount.keyPlaceholder')} bind:value={apiKey} autocomplete="off" disabled={!card.secretAvailable} />
				<button type="button" class="btn-accent flex items-center gap-2" disabled={!apiKey.trim() || busy !== null || !card.secretAvailable} onclick={connect}>
					{#if busy === 'connect'}<Loader2 class="w-4 h-4 animate-spin" />{/if} {t('absAccount.testConnect')}
				</button>
			</div>
			{#if message}<p class="text-sm" style="color: #ef4444;">{message}</p>{/if}
		</div>
	{/if}
</section>
