<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import {
		Key,
		Plus,
		Trash2,
		Copy,
		Check,
		Loader2,
		Eye,
		EyeOff,
		Clock,
		AlertCircle,
		Calendar,
		Info
	} from '@lucide/svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import { t, currentLocale } from '#lib/i18n/index.ts';

	let { data } = $props();

	let showCreateModal = $state(false);
	let newTokenName = $state('');
	let newTokenExpiry = $state<string>('');
	let newTokenReadOnly = $state(false);
	let creating = $state(false);
	let createdToken = $state<string | null>(null);
	let showCreatedToken = $state(true);
	let copied = $state(false);
	let deletingTokenId = $state<number | null>(null);

	function formatDate(dateStr: string | null): string {
		if (!dateStr) return t('account.never');
		const date = new Date(dateStr);
		return date.toLocaleDateString(currentLocale(), {
			year: 'numeric',
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	function formatRelativeTime(dateStr: string | null): string {
		if (!dateStr) return t('account.never');
		const date = new Date(dateStr);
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

	function isExpired(expiresAt: string | null): boolean {
		if (!expiresAt) return false;
		return new Date(expiresAt) < new Date();
	}

	async function createToken() {
		if (!newTokenName.trim()) {
			toasts.error(t('tokens.nameRequired'));
			return;
		}

		creating = true;
		try {
			const body: { name: string; expiresAt?: string; permissions?: string[] } = {
				name: newTokenName.trim()
			};
			if (newTokenReadOnly) body.permissions = ['read'];

			if (newTokenExpiry) {
				body.expiresAt = new Date(newTokenExpiry).toISOString();
			}

			const res = await fetch('/api/tokens', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});

			if (res.ok) {
				const result = await res.json();
				createdToken = result.token;
				newTokenName = '';
				newTokenExpiry = '';
				newTokenReadOnly = false;
				invalidateAll();
			} else {
				const result = await res.json();
				toasts.error(result.message || t('tokens.createFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		} finally {
			creating = false;
		}
	}

	async function deleteToken(tokenId: number) {
		if (!confirm(t('tokens.confirmRevoke'))) {
			return;
		}

		deletingTokenId = tokenId;
		try {
			const res = await fetch(`/api/tokens/${tokenId}`, {
				method: 'DELETE'
			});

			if (res.ok) {
				toasts.success(t('tokens.revoked'));
				invalidateAll();
			} else {
				toasts.error(t('tokens.revokeFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		} finally {
			deletingTokenId = null;
		}
	}

	async function copyToClipboard(text: string) {
		try {
			await navigator.clipboard.writeText(text);
			copied = true;
			toasts.success(t('tokens.copied'));
			setTimeout(() => (copied = false), 2000);
		} catch {
			toasts.error(t('account.copyFailed'));
		}
	}

	function closeCreateModal() {
		showCreateModal = false;
		createdToken = null;
		newTokenName = '';
		newTokenExpiry = '';
		newTokenReadOnly = false;
	}
</script>

<svelte:head>
	<title>{t('tokens.pageTitle')}</title>
</svelte:head>

<div class="container mx-auto px-4 py-6 max-w-4xl">
	<!-- Header -->
	<div class="flex items-center justify-between mb-6">
		<div class="flex items-center gap-3">
			<Key class="w-6 h-6" style="color: var(--accent);" />
			<h1 class="text-2xl font-bold" style="color: var(--text-primary);">{t('account.navTokens')}</h1>
		</div>
		<button
			type="button"
			class="btn-primary flex items-center gap-2"
			onclick={() => (showCreateModal = true)}
		>
			<Plus class="w-4 h-4" />
			{t('tokens.createToken')}
		</button>
	</div>

	<!-- Quick Nav -->
	<div class="flex gap-2 mb-6">
		<a
			href="/account"
			class="px-4 py-2 rounded-lg font-medium"
			style="background-color: var(--bg-tertiary); color: var(--text-secondary);"
		>
			{t('account.navProfile')}
		</a>
		<a
			href="/account/settings"
			class="px-4 py-2 rounded-lg font-medium"
			style="background-color: var(--bg-tertiary); color: var(--text-secondary);"
		>
			{t('account.navSettings')}
		</a>
		<a
			href="/account/tokens"
			class="px-4 py-2 rounded-lg font-medium"
			style="background-color: var(--accent); color: white;"
		>
			{t('account.navTokens')}
		</a>
		<a
			href="/account/widgets"
			class="px-4 py-2 rounded-lg font-medium"
			style="background-color: var(--bg-tertiary); color: var(--text-secondary);"
		>
			{t('account.navWidgets')}
		</a>
	</div>

	<!-- Info Box -->
	<div
		class="p-4 rounded-lg mb-6 flex gap-3"
		style="background-color: var(--bg-tertiary); border-left: 3px solid var(--accent);"
	>
		<Info class="w-5 h-5 flex-shrink-0 mt-0.5" style="color: var(--accent);" />
		<div class="text-sm" style="color: var(--text-muted);">
			<p class="font-medium" style="color: var(--text-secondary);">{t('account.navTokens')}</p>
			<p class="mt-1">
				{t('tokens.intro')}
			</p>
			<p class="mt-2">
				<strong>{t('tokens.usageLabel')}</strong> {t('tokens.usageText')}
			</p>
			<code
				class="block mt-1 p-2 rounded text-xs"
				style="background-color: var(--bg-secondary);"
			>
				Authorization: Bearer bks_your_token_here
			</code>
		</div>
	</div>

	<!-- Tokens List -->
	<div class="card">
		{#if data.tokens.length === 0}
			<div class="text-center py-12">
				<Key class="w-12 h-12 mx-auto mb-3 opacity-30" style="color: var(--text-muted);" />
				<p class="font-medium" style="color: var(--text-primary);">{t('tokens.empty')}</p>
				<p class="text-sm mt-1" style="color: var(--text-muted);">
					{t('tokens.emptyText')}
				</p>
				<button
					type="button"
					class="btn-primary mt-4 flex items-center gap-2 mx-auto"
					onclick={() => (showCreateModal = true)}
				>
					<Plus class="w-4 h-4" />
					{t('tokens.createToken')}
				</button>
			</div>
		{:else}
			<div class="divide-y" style="border-color: var(--border-color);">
				{#each data.tokens as token}
					{@const expired = isExpired(token.expiresAt)}
					<div
						class="p-4 flex items-center justify-between gap-4"
						style="opacity: {expired ? 0.5 : 1};"
					>
						<div class="flex-1 min-w-0">
							<div class="flex items-center gap-2">
								<p class="font-medium truncate" style="color: var(--text-primary);">
									{token.name}
								</p>
								{#if token.permissions && !token.permissions.includes('write')}
									<span
										class="text-xs px-2 py-0.5 rounded-full"
										style="background-color: var(--bg-tertiary); color: var(--text-secondary);"
									>
										{t('tokens.readOnly')}
									</span>
								{/if}
								{#if expired}
									<span
										class="text-xs px-2 py-0.5 rounded-full"
										style="background: rgba(239, 68, 68, 0.1); color: #ef4444;"
									>
										{t('tokens.expired')}
									</span>
								{/if}
							</div>
							<div class="flex items-center gap-4 mt-1 text-xs" style="color: var(--text-muted);">
								<span class="font-mono">{token.tokenPrefix}...</span>
								<span class="flex items-center gap-1">
									<Clock class="w-3 h-3" />
									{t('account.created', { time: formatRelativeTime(token.createdAt) })}
								</span>
								{#if token.lastUsedAt}
									<span>{t('tokens.lastUsed', { time: formatRelativeTime(token.lastUsedAt) })}</span>
								{:else}
									<span>{t('tokens.neverUsed')}</span>
								{/if}
								{#if token.expiresAt}
									<span class="flex items-center gap-1">
										<Calendar class="w-3 h-3" />
										{expired ? t('tokens.expiredOn', { date: formatDate(token.expiresAt) }) : t('tokens.expiresOn', { date: formatDate(token.expiresAt) })}
									</span>
								{/if}
							</div>
						</div>
						<button
							type="button"
							class="p-2 rounded-lg hover:bg-red-500/10 transition-colors"
							title={t('tokens.revokeToken')}
							onclick={() => deleteToken(token.id)}
							disabled={deletingTokenId === token.id}
						>
							{#if deletingTokenId === token.id}
								<Loader2 class="w-4 h-4 animate-spin" style="color: var(--text-muted);" />
							{:else}
								<Trash2 class="w-4 h-4 text-red-400" />
							{/if}
						</button>
					</div>
				{/each}
			</div>
		{/if}
	</div>
</div>

<!-- Create Token Modal -->
{#if showCreateModal}
	<div class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
		<div
			class="rounded-xl shadow-2xl w-full max-w-md"
			style="background-color: var(--bg-secondary);"
		>
			<div
				class="flex items-center justify-between px-6 py-4 border-b"
				style="border-color: var(--border-color);"
			>
				<h2 class="text-lg font-semibold" style="color: var(--text-primary);">
					{createdToken ? t('tokens.tokenCreated') : t('tokens.createApiToken')}
				</h2>
				<button aria-label={t('common.close')}
					type="button"
					class="p-2 rounded-lg transition-colors hover:bg-gray-100 dark:hover:bg-gray-700"
					onclick={closeCreateModal}
				>
					<svg
						class="w-5 h-5"
						fill="none"
						stroke="currentColor"
						viewBox="0 0 24 24"
						style="color: var(--text-muted);"
					>
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M6 18L18 6M6 6l12 12"
						/>
					</svg>
				</button>
			</div>

			<div class="p-6 space-y-4">
				{#if createdToken}
					<!-- Token Created View -->
					<div
						class="p-4 rounded-lg flex items-start gap-3"
						style="background: rgba(239, 68, 68, 0.1);"
					>
						<AlertCircle class="w-5 h-5 flex-shrink-0 mt-0.5" style="color: #ef4444;" />
						<div class="text-sm" style="color: #ef4444;">
							<p class="font-medium">{t('tokens.copyNow')}</p>
							<p>{t('tokens.copyNowText')}</p>
						</div>
					</div>

					<div>
						<label for="tok-created" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">
							{t('tokens.yourToken')}
						</label>
						<div class="relative">
							<input id="tok-created"
								type={showCreatedToken ? 'text' : 'password'}
								class="form-input w-full pr-20 font-mono text-sm"
								value={createdToken}
								readonly
							/>
							<div class="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
								<button
									type="button"
									class="p-1.5 rounded transition-colors hover:bg-black/10"
									onclick={() => (showCreatedToken = !showCreatedToken)}
									title={showCreatedToken ? t('tokens.hideToken') : t('tokens.showToken')}
								>
									{#if showCreatedToken}
										<EyeOff class="w-4 h-4" style="color: var(--text-muted);" />
									{:else}
										<Eye class="w-4 h-4" style="color: var(--text-muted);" />
									{/if}
								</button>
								<button
									type="button"
									class="p-1.5 rounded transition-colors hover:bg-black/10"
									onclick={() => copyToClipboard(createdToken || '')}
									title={t('tokens.copyToken')}
								>
									{#if copied}
										<Check class="w-4 h-4" style="color: #22c55e;" />
									{:else}
										<Copy class="w-4 h-4" style="color: var(--text-muted);" />
									{/if}
								</button>
							</div>
						</div>
					</div>
				{:else}
					<!-- Create Token Form -->
					<div>
						<label for="tok-name" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">
							{t('tokens.tokenName')}
						</label>
						<input id="tok-name"
							type="text"
							class="form-input w-full"
							placeholder={t('tokens.namePlaceholder')}
							bind:value={newTokenName}
							maxlength="100"
						/>
						<p class="text-xs mt-1" style="color: var(--text-muted);">
							{t('tokens.nameHelp')}
						</p>
					</div>

					<div>
						<label for="tok-expiry" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">
							{t('tokens.expiration')}
						</label>
						<input id="tok-expiry" type="datetime-local" class="form-input w-full" bind:value={newTokenExpiry} />
						<p class="text-xs mt-1" style="color: var(--text-muted);">
							{t('tokens.expirationHelp')}
						</p>
					</div>

					<label class="flex items-start gap-2 text-sm cursor-pointer" style="color: var(--text-secondary);">
						<input type="checkbox" class="mt-0.5" bind:checked={newTokenReadOnly} />
						<span>
							{t('tokens.readOnly')}
							<span class="block text-xs" style="color: var(--text-muted);">
								{t('tokens.readOnlyHelp')}
							</span>
						</span>
					</label>
				{/if}
			</div>

			<div
				class="flex justify-end gap-3 px-6 py-4 border-t"
				style="border-color: var(--border-color);"
			>
				{#if createdToken}
					<button type="button" class="btn-primary" onclick={closeCreateModal}> {t('tokens.done')} </button>
				{:else}
					<button type="button" class="btn-ghost" onclick={closeCreateModal}> {t('common.cancel')} </button>
					<button
						type="button"
						class="btn-primary flex items-center gap-2"
						onclick={createToken}
						disabled={creating || !newTokenName.trim()}
					>
						{#if creating}
							<Loader2 class="w-4 h-4 animate-spin" />
						{:else}
							<Plus class="w-4 h-4" />
						{/if}
						{t('tokens.createToken')}
					</button>
				{/if}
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
</style>
