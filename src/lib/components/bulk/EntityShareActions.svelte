<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { Globe, Lock, X } from '@lucide/svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import { t, tp, type MessageKey } from '#lib/i18n/index.ts';

	// Share a series, author or narrator to the public library, and (admins) un-share it. The counts
	// come from the load's dry run: shareable is the viewer's own promotable books, unshareable the
	// public books an admin would move back (0 for everyone else). Both hide when the public library is off.
	let {
		kind,
		entityId,
		enabled,
		shareable,
		unshareable
	}: {
		kind: 'series' | 'author' | 'narrator';
		entityId: number;
		enabled: boolean;
		shareable: number;
		unshareable: number;
	} = $props();

	const API: Record<typeof kind, string> = { series: 'series', author: 'authors', narrator: 'narrators' };
	const SCOPE: Record<typeof kind, MessageKey> = { series: 'entityShare.scopeSeries', author: 'entityShare.scopeAuthor', narrator: 'entityShare.scopeNarrator' };

	let confirming = $state<'share' | 'unshare' | null>(null);
	let loading = $state(false);

	async function run(action: 'share' | 'unshare') {
		loading = true;
		try {
			const res = await fetch(`/api/${API[kind]}/${entityId}/share`, { method: action === 'share' ? 'POST' : 'DELETE' });
			const body = await res.json().catch(() => null);
			if (res.ok) {
				toasts.success(action === 'share'
					? tp('entityShare.shared', body?.promoted ?? 0)
					: tp('entityShare.unshared', body?.unshared ?? 0));
				confirming = null;
				await invalidateAll();
			} else {
				toasts.error(body?.message || (action === 'share' ? t('entityShare.shareFailed') : t('entityShare.unshareFailed')));
			}
		} catch {
			toasts.error(action === 'share' ? t('entityShare.shareFailed') : t('entityShare.unshareFailed'));
		} finally {
			loading = false;
		}
	}
</script>

{#if enabled && shareable > 0}
	<button
		type="button"
		class="btn-share"
		onclick={() => (confirming = 'share')}
		title={t('entityShare.shareTooltip', { scope: t(SCOPE[kind]) })}
	>
		<Globe class="w-4 h-4" />
		{t('entityShare.share', { count: shareable })}
	</button>
{/if}
{#if enabled && unshareable > 0}
	<button
		type="button"
		class="btn-share"
		onclick={() => (confirming = 'unshare')}
		title={t('entityShare.unshareTooltip', { scope: t(SCOPE[kind]) })}
	>
		<Lock class="w-4 h-4" />
		{t('entityShare.unshare', { count: unshareable })}
	</button>
{/if}

{#if confirming}
	{@const share = confirming === 'share'}
	{@const n = share ? shareable : unshareable}
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<div
		class="fixed inset-0 z-50 flex items-center justify-center p-4"
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		onkeydown={(e) => e.key === 'Escape' && !loading && (confirming = null)}
	>
		<!-- Backdrop -->
		<button
			type="button"
			class="absolute inset-0 bg-black/50"
			onclick={() => !loading && (confirming = null)}
			aria-label={t('common.close')}
		></button>

		<!-- Modal -->
		<div
			class="relative w-full max-w-md rounded-xl shadow-2xl border"
			style="background-color: var(--bg-secondary); border-color: var(--border-color);"
		>
			<!-- Header -->
			<div class="flex items-center justify-between p-4 border-b" style="border-color: var(--border-color);">
				<div class="flex items-center gap-2">
					{#if share}
						<Globe class="w-5 h-5" style="color: var(--accent);" />
					{:else}
						<Lock class="w-5 h-5" style="color: var(--accent);" />
					{/if}
					<h2 class="text-lg font-semibold" style="color: var(--text-primary);">
						{share ? t('bookDetail.shareToPublic') : t('entityShare.unshareTitle')}
					</h2>
				</div>
				<button
					type="button"
					class="p-1 rounded hover:bg-black/10 transition-colors"
					style="color: var(--text-muted);"
					onclick={() => (confirming = null)}
					disabled={loading}
					aria-label={t('common.close')}
				>
					<X class="w-5 h-5" />
				</button>
			</div>

			<!-- Content -->
			<div class="p-4">
				<p class="share-confirm-text text-sm" style="color: var(--text-secondary);">
					{#if share}
						{tp('entityShare.willBeVisible', n)}
					{:else}
						{tp('entityShare.willLeave', n)}
					{/if}
				</p>
			</div>

			<!-- Footer -->
			<div class="flex justify-end gap-3 p-4 border-t" style="border-color: var(--border-color);">
				<button
					type="button"
					class="btn-ghost px-4 py-2"
					onclick={() => (confirming = null)}
					disabled={loading}
				>
					{t('common.cancel')}
				</button>
				<button
					type="button"
					class="px-4 py-2 rounded-lg font-medium transition-colors text-white disabled:opacity-50 disabled:cursor-not-allowed"
					style="background-color: var(--accent);"
					onclick={() => run(share ? 'share' : 'unshare')}
					disabled={loading}
				>
					{#if loading}
						{share ? t('entityShare.sharing') : t('entityShare.unsharing')}
					{:else}
						{share ? tp('entityShare.shareBooks', n) : tp('entityShare.unshareBooks', n)}
					{/if}
				</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.btn-share {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.5rem 1rem;
		border-radius: 0.5rem;
		font-weight: 500;
		font-size: 0.875rem;
		cursor: pointer;
		transition: all 0.2s;
		background-color: var(--bg-secondary);
		color: var(--text-primary);
		border: 1px solid var(--border-color);
		white-space: nowrap;
	}

	.btn-share:hover {
		background-color: var(--bg-hover);
	}
</style>
