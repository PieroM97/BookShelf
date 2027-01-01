<script lang="ts">
	import { X, Trash2, AlertTriangle } from '@lucide/svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import { t, tp } from '#lib/i18n/index.ts';

	let {
		bookIds,
		bookTitles = [],
		onClose,
		onComplete
	}: {
		bookIds: number[];
		bookTitles?: string[];
		onClose: () => void;
		onComplete: () => void;
	} = $props();

	let loading = $state(false);
	let confirmText = $state('');

	const requiredConfirm = $derived(t('bulk.deleteConfirmWord'));
	const isConfirmed = $derived(confirmText === requiredConfirm);
	// The label styles the word, so it is drawn around the {word} placeholder
	const confirmLabel = $derived(t('bulk.deleteConfirmLabel').split('{word}'));

	async function handleDelete() {
		if (!isConfirmed) {
			toasts.warning(t('bulk.deleteConfirmRequired', { word: requiredConfirm }));
			return;
		}

		loading = true;
		try {
			const res = await fetch('/api/books/bulk/delete', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ bookIds })
			});

			if (res.ok) {
				const result = await res.json();
				// Books the caller may not delete are skipped, never deleted; the message names how many
				if (result.skipped?.length > 0) toasts.warning(result.message);
				else toasts.success(result.message || tp('bulk.deleted', result.deleted));
				onComplete();
			} else {
				const err = await res.json();
				toasts.error(err.message || t('bulk.deleteFailed'));
			}
		} catch (e) {
			toasts.error(t('bulk.deleteFailed'));
		} finally {
			loading = false;
		}
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
	class="fixed inset-0 z-50 flex items-center justify-center p-4"
	role="dialog"
	aria-modal="true"
	tabindex="-1"
	onkeydown={(e) => e.key === 'Escape' && onClose()}
>
	<!-- Backdrop -->
	<button
		type="button"
		class="absolute inset-0 bg-black/50"
		onclick={onClose}
		aria-label={t('bulk.closeModal')}
	></button>

	<!-- Modal -->
	<div
		class="relative w-full max-w-md rounded-xl shadow-2xl border"
		style="background-color: var(--bg-secondary); border-color: var(--border-color);"
	>
		<!-- Header -->
		<div class="flex items-center justify-between p-4 border-b" style="border-color: var(--border-color);">
			<div class="flex items-center gap-2">
				<Trash2 class="w-5 h-5 text-red-500" />
				<h2 class="text-lg font-semibold" style="color: var(--text-primary);">
					{tp('bulk.deleteBooks', bookIds.length)}
				</h2>
			</div>
			<button
				type="button"
				class="p-1 rounded hover:bg-black/10 transition-colors"
				style="color: var(--text-muted);"
				onclick={onClose}
			>
				<X class="w-5 h-5" />
			</button>
		</div>

		<!-- Content -->
		<div class="p-4">
			<!-- Warning -->
			<div class="flex gap-3 p-3 rounded-lg mb-4 bg-red-500/10 border border-red-500/20">
				<AlertTriangle class="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
				<div>
					<p class="text-sm font-medium text-red-600 dark:text-red-400">
						{t('bulk.cannotUndo')}
					</p>
					<p class="text-sm mt-1" style="color: var(--text-secondary);">
						{tp('bulk.deleteWarning', bookIds.length)}
					</p>
				</div>
			</div>

			<!-- Book list preview -->
			{#if bookTitles.length > 0}
				<div class="mb-4">
					<p class="text-sm font-medium mb-2" style="color: var(--text-secondary);">
						{t('bulk.booksToDelete')}
					</p>
					<div class="max-h-32 overflow-y-auto rounded border p-2" style="border-color: var(--border-color); background-color: var(--bg-tertiary);">
						{#each bookTitles.slice(0, 10) as title, i (i)}
							<p class="text-sm truncate" style="color: var(--text-primary);">
								{title}
							</p>
						{/each}
						{#if bookTitles.length > 10}
							<p class="text-sm" style="color: var(--text-muted);">
								{tp('bulk.andMore', bookTitles.length - 10)}
							</p>
						{/if}
					</div>
				</div>
			{/if}

			<!-- Confirmation input -->
			<div>
				<label for="bulk-delete-confirm" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">
					{confirmLabel[0]}<span class="font-mono font-bold text-red-500">{requiredConfirm}</span>{confirmLabel[1]}
				</label>
				<input
					id="bulk-delete-confirm"
					type="text"
					class="input w-full"
					bind:value={confirmText}
					placeholder={t('bulk.deleteConfirmPlaceholder', { word: requiredConfirm })}
				/>
			</div>
		</div>

		<!-- Footer -->
		<div class="flex justify-end gap-3 p-4 border-t" style="border-color: var(--border-color);">
			<button
				type="button"
				class="btn-ghost px-4 py-2"
				onclick={onClose}
				disabled={loading}
			>
				{t('common.cancel')}
			</button>
			<button
				type="button"
				class="px-4 py-2 rounded-lg font-medium transition-colors bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
				onclick={handleDelete}
				disabled={loading || !isConfirmed}
			>
				{#if loading}
					{t('common.deleting')}
				{:else}
					{tp('bulk.deleteBooks', bookIds.length)}
				{/if}
			</button>
		</div>
	</div>
</div>
