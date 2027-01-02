<script lang="ts">
	import { BookMarked, Loader2, Unlink, KeyRound, AlertCircle, Info, RefreshCw, Eye, ExternalLink } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import { t, tp, currentLocale } from '#lib/i18n/index.ts';

	// Same shape as HardcoverConnectionView (server): the token itself never reaches the page
	interface Sample {
		action: string;
		bookId: number | null;
		hcBookId: number | null;
		title: string | null;
	}
	interface RunSummary {
		kind: 'sync' | 'preview';
		outcome: 'ok' | 'partial' | 'failed';
		addedToHc: number;
		updatedOnHc: number;
		addedToBs: number;
		createdInBs: number;
		updatedInBs: number;
		toMatch: number;
		leftAsIs: number;
		errors: number;
		stoppedFor: 'quota' | 'token' | 'network' | 'empty_library' | 'errors' | null;
		activitiesLeft: number;
		samples: Sample[];
	}
	interface HardcoverView {
		connected: boolean;
		hcUsername: string | null;
		tokenFingerprint: string | null;
		syncEnabled: boolean;
		initialSyncDone: boolean;
		connectedAt: string | null;
		lastRunAt: string | null;
		lastRunKind: 'sync' | 'preview' | null;
		lastRunOutcome: 'ok' | 'partial' | 'failed' | null;
		lastRunSummary: RunSummary | null;
		lastError: string | null;
		running: { done: number; total: number } | null;
		toMatch: number;
		canUseMetadataKey: boolean;
		newTokenUrl: string;
	}

	let { initial, secretAvailable = true }: { initial: HardcoverView; secretAvailable?: boolean } = $props();

	// The card owns its state once shown: later changes come from the API, not from the page's data
	let card = $state<HardcoverView>(untrack(() => structuredClone(initial)));
	let token = $state('');
	let replacing = $state(false);
	let busy = $state<'connect' | 'metadata' | 'toggle' | 'sync' | 'preview' | 'disconnect' | null>(null);
	let message = $state<string | null>(null);

	/** Errors only a new token fixes: the card asks for one */
	const NEEDS_TOKEN = ['token_rejected', 'scope_missing', 'decrypt_failed'];
	const needsToken = $derived(card.lastError !== null && NEEDS_TOKEN.includes(card.lastError));
	const showTokenField = $derived(replacing || needsToken);
	const isRunning = $derived(card.running !== null);
	const summary = $derived(card.lastRunSummary);

	const ERROR_TEXT: Record<string, string> = $derived({
		token_rejected: t('hardcoverAccount.errorTokenRejected'),
		scope_missing: t('hardcoverAccount.errorScopeMissing'),
		decrypt_failed: t('hardcoverAccount.errorDecryptFailed')
	});

	const ACTION_LABEL: Record<string, string> = $derived({
		add_to_hardcover: t('hardcoverAccount.actAddToHardcover'),
		mark_owned_on_hardcover: t('hardcoverAccount.actMarkOwned'),
		update_on_hardcover: t('hardcoverAccount.actUpdateOnHardcover'),
		rating_on_hardcover: t('hardcoverAccount.actRatingOnHardcover'),
		status_in_bookshelf: t('hardcoverAccount.actStatusInBookshelf'),
		rating_in_bookshelf: t('hardcoverAccount.actRatingInBookshelf'),
		create_in_bookshelf: t('hardcoverAccount.actCreateInBookshelf'),
		add_to_library: t('hardcoverAccount.actAddToLibrary'),
		to_match: t('hardcoverAccount.actToMatch'),
		other_copy: t('hardcoverAccount.actOtherCopy'),
		removed_in_bookshelf: t('hardcoverAccount.actRemovedInBookshelf'),
		removed_on_hardcover: t('hardcoverAccount.actRemovedOnHardcover')
	});

	const stats = $derived(
		summary
			? ([
					[t('hardcoverAccount.statAddedToHc'), summary.addedToHc],
					[t('hardcoverAccount.statUpdatedOnHc'), summary.updatedOnHc],
					[t('hardcoverAccount.statAddedToBs'), summary.addedToBs],
					[t('hardcoverAccount.statCreatedInBs'), summary.createdInBs],
					[t('hardcoverAccount.statUpdatedInBs'), summary.updatedInBs],
					[t('hardcoverAccount.statLeftAsIs'), summary.leftAsIs],
					[t('hardcoverAccount.statErrors'), summary.errors]
				] as [string, number][])
			: []
	);

	function connectError(body: { code?: string; message?: string; scopes?: string[] }): string {
		switch (body.code) {
			case 'invalid_token':
				return t('hardcoverAccount.errInvalidToken');
			case 'token_rejected':
				return t('hardcoverAccount.errTokenRejected');
			case 'scope_missing':
				return t('hardcoverAccount.errScopeMissing', { scopes: (body.scopes ?? []).join(', ') });
			case 'already_linked':
				return t('hardcoverAccount.errAlreadyLinked');
			case 'no_metadata_key':
				return t('hardcoverAccount.errNoMetadataKey');
			case 'secret_unavailable':
				return t('hardcoverAccount.noSecret');
			case 'unavailable':
				return t('hardcoverAccount.errUnavailable');
			case 'rate_limited':
				return t('hardcoverAccount.errRateLimited');
			case 'running':
				return t('hardcoverAccount.errRunning');
			default:
				return body.message ?? t('hardcoverAccount.connectFailed');
		}
	}

	const when = (iso: string) => new Date(iso).toLocaleString(currentLocale());

	async function reload() {
		const res = await fetch('/api/account/hardcover');
		if (res.ok) card = (await res.json()).connection;
	}

	// Follow a run while it goes: the progress line, then the run's counts
	$effect(() => {
		if (!isRunning) return;
		const id = setInterval(() => void reload(), 3000);
		return () => clearInterval(id);
	});

	async function saveToken(body: { token: string } | { useMetadataKey: true }, kind: 'connect' | 'metadata') {
		busy = kind;
		message = null;
		try {
			const res = await fetch('/api/account/hardcover', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});
			const data = await res.json();
			if (!res.ok) {
				message = connectError(data);
				return;
			}
			token = '';
			replacing = false;
			card = data.connection;
			toasts.success(t('hardcoverAccount.connectedAs', { name: card.hcUsername ?? '' }));
		} catch {
			message = t('hardcoverAccount.connectFailed');
		} finally {
			busy = null;
		}
	}

	async function onToggle(e: Event) {
		// The box follows the saved value, not the click: it flips once the server says so
		const box = e.currentTarget as HTMLInputElement;
		box.checked = card.syncEnabled;
		const next = !card.syncEnabled;
		if (next && !card.initialSyncDone && !confirm(t('hardcoverAccount.confirmFirstSync'))) return;
		busy = 'toggle';
		try {
			const res = await fetch('/api/account/hardcover', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ syncEnabled: next })
			});
			const data = await res.json();
			if (res.ok) card = data.connection;
			else toasts.error(data.message ?? t('hardcoverAccount.settingFailed'));
		} catch {
			toasts.error(t('hardcoverAccount.settingFailed'));
		} finally {
			busy = null;
		}
	}

	async function startRun(preview: boolean) {
		busy = preview ? 'preview' : 'sync';
		try {
			const res = await fetch('/api/account/hardcover/sync', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ preview })
			});
			if (res.status === 202) {
				toasts.success(preview ? t('hardcoverAccount.previewStarted') : t('hardcoverAccount.started'));
				card.running = { done: 0, total: 0 };
			} else if (res.status === 409) {
				toasts.info(t('hardcoverAccount.alreadyRunning'));
				await reload();
			} else {
				toasts.error((await res.json()).message ?? t('hardcoverAccount.syncFailed'));
			}
		} catch {
			toasts.error(t('hardcoverAccount.syncFailed'));
		} finally {
			busy = null;
		}
	}

	async function disconnect() {
		if (!confirm(t('hardcoverAccount.confirmDisconnect'))) return;
		busy = 'disconnect';
		try {
			const res = await fetch('/api/account/hardcover', { method: 'DELETE' });
			const data = await res.json();
			if (res.ok) {
				card = data.connection;
				replacing = false;
				message = null;
				toasts.success(t('hardcoverAccount.disconnected'));
			} else {
				toasts.error(data.message ?? t('hardcoverAccount.disconnectFailed'));
			}
		} catch {
			toasts.error(t('hardcoverAccount.disconnectFailed'));
		} finally {
			busy = null;
		}
	}
</script>

<section class="card p-6" id="hardcover">
	<div class="flex items-center gap-2 mb-4">
		<BookMarked class="w-5 h-5" style="color: var(--accent);" />
		<h2 class="text-lg font-semibold" style="color: var(--text-primary);">Hardcover</h2>
	</div>

	<p class="text-sm mb-4" style="color: var(--text-muted);">{t('hardcoverAccount.intro')}</p>

	{#if !secretAvailable}
		<div class="p-3 rounded-lg mb-4 flex gap-3" style="background-color: var(--bg-tertiary); border-left: 3px solid #f59e0b;">
			<AlertCircle class="w-4 h-4 flex-shrink-0 mt-0.5" style="color: #f59e0b;" />
			<p class="text-sm" style="color: var(--text-secondary);">{t('hardcoverAccount.noSecret')}</p>
		</div>
	{/if}

	{#if card.connected}
		<div class="space-y-4">
			<div class="p-4 rounded-lg text-sm space-y-1" style="background-color: var(--bg-tertiary);">
				<p style="color: var(--text-primary);">{t('hardcoverAccount.connectedAsLabel')} <strong>@{card.hcUsername}</strong></p>
				{#if card.tokenFingerprint}
					<p style="color: var(--text-muted);">{t('hardcoverAccount.tokenFingerprint')} <span class="font-mono">{card.tokenFingerprint.slice(0, 8)}</span></p>
				{/if}
			</div>

			{#if card.lastError && ERROR_TEXT[card.lastError]}
				<div class="p-3 rounded-lg flex gap-3" style="background-color: var(--bg-tertiary); border-left: 3px solid #ef4444;">
					<AlertCircle class="w-4 h-4 flex-shrink-0 mt-0.5" style="color: #ef4444;" />
					<p class="text-sm" style="color: var(--text-secondary);">{ERROR_TEXT[card.lastError]}</p>
				</div>
			{/if}

			<label class="flex items-center justify-between p-3 rounded-lg cursor-pointer" style="background-color: var(--bg-tertiary);">
				<div class="pr-4">
					<p class="font-medium" style="color: var(--text-primary);">{t('hardcoverAccount.sync')}</p>
					<p class="text-sm" style="color: var(--text-muted);">{t('hardcoverAccount.syncDesc')}</p>
				</div>
				<input type="checkbox" class="toggle" checked={card.syncEnabled} disabled={busy !== null} onchange={onToggle} />
			</label>

			{#if card.running}
				<div class="flex items-center gap-2 text-sm" style="color: var(--text-secondary);">
					<Loader2 class="w-4 h-4 animate-spin" />
					{card.running.total > 0 ? t('hardcoverAccount.running', { done: card.running.done, total: card.running.total }) : t('hardcoverAccount.runningReading')}
				</div>
			{:else if summary && card.lastRunAt}
				<div class="p-4 rounded-lg text-sm space-y-2" style="background-color: var(--bg-tertiary);">
					<p class="font-medium" style="color: var(--text-primary);">
						{summary.kind === 'preview' ? t('hardcoverAccount.lastPreview', { date: when(card.lastRunAt) }) : t('hardcoverAccount.lastSync', { date: when(card.lastRunAt) })}
					</p>
					{#if summary.outcome !== 'failed'}
					<dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
						{#each stats as [label, value] (label)}
							<div class="flex justify-between gap-2">
								<dt style="color: var(--text-muted);">{label}</dt>
								<dd class="font-medium tabular-nums" style="color: var(--text-primary);">{value}</dd>
							</div>
						{/each}
					</dl>
					{/if}
					{#if summary.stoppedFor === 'quota'}
						<p style="color: var(--text-secondary);">{t('hardcoverAccount.stoppedQuota')}</p>
					{:else if summary.stoppedFor === 'network'}
						<p style="color: var(--text-secondary);">{t('hardcoverAccount.stoppedNetwork')}</p>
					{:else if summary.stoppedFor === 'empty_library'}
						<p style="color: var(--text-secondary);">{t('hardcoverAccount.stoppedEmptyLibrary')}</p>
					{:else if summary.stoppedFor === 'errors'}
						<p style="color: var(--text-secondary);">{t('hardcoverAccount.stoppedErrors')}</p>
					{/if}
					{#if summary.activitiesLeft > 0}
						<p style="color: var(--text-muted);">{tp('hardcoverAccount.activitiesLeft', summary.activitiesLeft)}</p>
					{/if}
					{#if summary.kind === 'preview' && summary.samples.length > 0}
						<details>
							<summary class="cursor-pointer" style="color: var(--text-secondary);">{t('hardcoverAccount.samplesTitle')}</summary>
							<ul class="mt-2 space-y-1">
								{#each summary.samples as s, i (i)}
									<li>
										<span style="color: var(--text-muted);">{ACTION_LABEL[s.action] ?? s.action}:</span>
										<span style="color: var(--text-primary);">{s.title ?? t('hardcoverAccount.untitled')}</span>
									</li>
								{/each}
							</ul>
						</details>
					{/if}
				</div>
			{/if}

			{#if card.toMatch > 0}
				<div class="p-3 rounded-lg flex gap-3" style="background-color: var(--bg-tertiary); border-left: 3px solid var(--accent);">
					<Info class="w-4 h-4 flex-shrink-0 mt-0.5" style="color: var(--accent);" />
					<p class="text-sm" style="color: var(--text-secondary);">
						{tp('hardcoverAccount.toMatch', card.toMatch)}
						<a href="/account/hardcover" class="underline" style="color: var(--accent);">{t('hardcoverAccount.openToMatch')}</a>
					</p>
				</div>
			{/if}

			{#if !needsToken}
				<div>
					<div class="flex gap-2 flex-wrap">
						<button type="button" class="btn-secondary flex items-center gap-2" disabled={busy !== null || isRunning} onclick={() => startRun(false)}>
							{#if busy === 'sync'}<Loader2 class="w-4 h-4 animate-spin" />{:else}<RefreshCw class="w-4 h-4" />{/if}
							{t('hardcoverAccount.syncNow')}
						</button>
						{#if !card.initialSyncDone}
							<button type="button" class="btn-ghost flex items-center gap-2" disabled={busy !== null || isRunning} onclick={() => startRun(true)}>
								{#if busy === 'preview'}<Loader2 class="w-4 h-4 animate-spin" />{:else}<Eye class="w-4 h-4" />{/if}
								{t('hardcoverAccount.preview')}
							</button>
						{/if}
					</div>
					{#if !card.initialSyncDone}
						<p class="text-xs mt-1" style="color: var(--text-muted);">{t('hardcoverAccount.previewHelp')}</p>
					{/if}
				</div>
			{/if}

			{#if showTokenField}
				<div class="space-y-2">
					{#if needsToken}
						<a href={card.newTokenUrl} target="_blank" rel="noopener noreferrer" class="text-sm inline-flex items-center gap-1 underline" style="color: var(--accent);">
							{t('hardcoverAccount.createToken')} <ExternalLink class="w-3.5 h-3.5" />
						</a>
					{/if}
					<div class="flex gap-2">
						<input type="password" class="input flex-1" placeholder={t('hardcoverAccount.newTokenPlaceholder')} bind:value={token} autocomplete="off" disabled={!secretAvailable} />
						<button type="button" class="btn-accent flex items-center gap-2" disabled={!token.trim() || busy !== null || !secretAvailable || isRunning} onclick={() => saveToken({ token }, 'connect')}>
							{#if busy === 'connect'}<Loader2 class="w-4 h-4 animate-spin" />{/if}
							{needsToken ? t('hardcoverAccount.reconnect') : t('hardcoverAccount.testReplace')}
						</button>
						{#if replacing && !needsToken}
							<button type="button" class="btn-ghost" onclick={() => { replacing = false; token = ''; message = null; }}>{t('common.cancel')}</button>
						{/if}
					</div>
				</div>
			{/if}
			{#if message}<p class="text-sm" style="color: #ef4444;">{message}</p>{/if}

			<div class="flex gap-2 flex-wrap">
				{#if !showTokenField}
					<button type="button" class="btn-secondary flex items-center gap-2" disabled={busy !== null || !secretAvailable || isRunning} onclick={() => (replacing = true)}>
						<KeyRound class="w-4 h-4" /> {t('hardcoverAccount.replaceToken')}
					</button>
				{/if}
				<button type="button" class="btn-ghost flex items-center gap-2" style="color: #ef4444;" disabled={busy !== null || isRunning} onclick={disconnect}>
					{#if busy === 'disconnect'}<Loader2 class="w-4 h-4 animate-spin" />{:else}<Unlink class="w-4 h-4" />{/if}
					{t('hardcoverAccount.disconnect')}
				</button>
			</div>
		</div>
	{:else}
		<div class="space-y-3">
			<p class="text-sm" style="color: var(--text-secondary);">{t('hardcoverAccount.setupHelp')}</p>
			<a href={card.newTokenUrl} target="_blank" rel="noopener noreferrer" class="btn-secondary inline-flex items-center gap-2">
				<ExternalLink class="w-4 h-4" /> {t('hardcoverAccount.createToken')}
			</a>
			<div class="flex gap-2">
				<input type="password" class="input flex-1" placeholder={t('hardcoverAccount.tokenPlaceholder')} bind:value={token} autocomplete="off" disabled={!secretAvailable} />
				<button type="button" class="btn-accent flex items-center gap-2" disabled={!token.trim() || busy !== null || !secretAvailable} onclick={() => saveToken({ token }, 'connect')}>
					{#if busy === 'connect'}<Loader2 class="w-4 h-4 animate-spin" />{/if}
					{t('hardcoverAccount.connect')}
				</button>
			</div>
			{#if card.canUseMetadataKey}
				<div>
					<button type="button" class="btn-ghost flex items-center gap-2" disabled={busy !== null || !secretAvailable} onclick={() => saveToken({ useMetadataKey: true }, 'metadata')}>
						{#if busy === 'metadata'}<Loader2 class="w-4 h-4 animate-spin" />{:else}<KeyRound class="w-4 h-4" />{/if}
						{t('hardcoverAccount.useMetadataKey')}
					</button>
					<p class="text-xs mt-1" style="color: var(--text-muted);">{t('hardcoverAccount.useMetadataKeyHelp')}</p>
				</div>
			{/if}
			{#if message}<p class="text-sm" style="color: #ef4444;">{message}</p>{/if}
		</div>
	{/if}
</section>

<style>
	/* The settings page's switch style is scoped to that page: the same switch, for this card */
	.toggle {
		flex-shrink: 0;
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

	.toggle:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
</style>
