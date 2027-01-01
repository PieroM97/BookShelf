<script lang="ts">
	import { Loader2, Search, Unlink, AlertTriangle, RefreshCw } from '@lucide/svelte';
	import AbsLinkModal from './AbsLinkModal.svelte';
	import AbsItemDetails from './AbsItemDetails.svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import { t, currentLocale } from '#lib/i18n/index.ts';

	interface Props {
		bookId: number;
		absItemId: string | null;
		absBaseUrl: string;
		/** Pre-filled search for Find / Change link */
		initialQuery?: string;
		/** When the sync last found the linked item gone (404); null = not stale */
		absLinkStaleAt?: string | null;
		/** Called after a link, relink or unlink is saved (changes apply immediately) */
		onChange: (absItemId: string | null) => void;
	}

	let { bookId, absItemId, absBaseUrl, initialQuery = '', absLinkStaleAt = null, onChange }: Props = $props();

	let showLinkModal = $state(false);
	let unlinking = $state(false);
	let rechecking = $state(false);
	// Local copy so Re-check can update the badge without a reload
	let staleSince = $state<string | null>(null);
	$effect(() => {
		staleSince = absLinkStaleAt;
	});

	async function recheck() {
		rechecking = true;
		try {
			const res = await fetch(`/api/admin/abs/links/${bookId}/verify`, { method: 'POST' });
			const body = await res.json();
			if (!res.ok) throw new Error(body.message || t('absLink.recheckFailed'));
			if (body.found) {
				staleSince = null;
				toasts.success(t('absLink.found'));
			} else {
				staleSince = staleSince ?? new Date().toISOString();
				toasts.error(t('absLink.notFound'));
			}
		} catch (e) {
			toasts.error(e instanceof Error ? e.message : t('absLink.recheckFailed'));
		} finally {
			rechecking = false;
		}
	}

	async function unlink() {
		unlinking = true;
		try {
			const res = await fetch(`/api/books/${bookId}`, {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ absItemId: '' })
			});
			if (!res.ok) throw new Error();
			toasts.success(t('absLink.unlinked'));
			onChange(null);
		} catch {
			toasts.error(t('absLink.unlinkFailed'));
		} finally {
			unlinking = false;
		}
	}
</script>

<div class="flex items-center justify-between flex-wrap gap-3">
	<div class="min-w-0">
		{#if absItemId}
			<p class="font-medium text-sm" style="color: var(--text-primary);">{t('absLink.linkedStatus')}</p>
			<p class="text-xs font-mono" style="color: var(--text-muted);" title={absItemId}>{absItemId.slice(0, 8)}</p>
			{#if staleSince}
				<p class="text-xs mt-1 inline-flex items-center gap-1" style="color: #ef4444;">
					<AlertTriangle class="w-3.5 h-3.5" />
					{t('absLink.stale', { date: new Date(staleSince).toLocaleDateString(currentLocale()) })}
				</p>
			{/if}
		{:else}
			<p class="font-medium text-sm" style="color: var(--text-primary);">{t('absLink.notLinked')}</p>
			<p class="text-xs" style="color: var(--text-muted);">{t('absLink.changesApplyNow')}</p>
		{/if}
	</div>
	<div class="flex gap-2">
		{#if absItemId}
			{#if staleSince}
				<button
					type="button"
					class="px-3 py-1.5 rounded-md text-sm font-medium transition-colors inline-flex items-center gap-1.5"
					style="background-color: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
					onclick={recheck}
					disabled={rechecking}
				>
					{#if rechecking}<Loader2 class="w-3.5 h-3.5 animate-spin" />{:else}<RefreshCw class="w-3.5 h-3.5" />{/if}
					{t('absLink.recheck')}
				</button>
			{/if}
			<button
				type="button"
				class="px-3 py-1.5 rounded-md text-sm font-medium transition-colors"
				style="background-color: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
				onclick={() => showLinkModal = true}
			>
				{t('absLink.changeLink')}
			</button>
			<button
				type="button"
				class="px-3 py-1.5 rounded-md text-sm font-medium transition-colors inline-flex items-center gap-1.5"
				style="background-color: rgba(239, 68, 68, 0.1); color: #ef4444; border: 1px solid rgba(239, 68, 68, 0.3);"
				onclick={unlink}
				disabled={unlinking}
			>
				{#if unlinking}
					<Loader2 class="w-3.5 h-3.5 animate-spin" />
				{:else}
					<Unlink class="w-3.5 h-3.5" />
				{/if}
				{t('absLink.unlink')}
			</button>
		{:else}
			<button
				type="button"
				class="btn-accent px-3 py-1.5 text-sm inline-flex items-center gap-1.5"
				onclick={() => showLinkModal = true}
			>
				<Search class="w-3.5 h-3.5" />
				{t('absLink.find')}
			</button>
		{/if}
	</div>
</div>

{#if absItemId}
	<AbsItemDetails {absItemId} {absBaseUrl} />
{/if}

<AbsLinkModal
	open={showLinkModal}
	{bookId}
	{initialQuery}
	onClose={() => showLinkModal = false}
	onLinked={(_bookId, linkedItemId) => {
		toasts.success(t('absLink.linked'));
		staleSince = null;
		onChange(linkedItemId);
	}}
/>
