<script lang="ts">
	import { Grid, List, Library, AlignEndHorizontal } from '@lucide/svelte';
	import type { BrowseView } from '#lib/utils/browse.ts';
	import { t } from '#lib/i18n/index.ts';

	let {
		view,
		views,
		onchange
	}: {
		view: BrowseView;
		views: readonly BrowseView[];
		onchange: (view: BrowseView) => void;
	} = $props();

	let labels: Record<BrowseView, string> = $derived({ grid: t('listControls.gridView'), shelf: t('listControls.shelfView'), series: t('listControls.seriesView'), list: t('listControls.listView') });
	const icons = { grid: Grid, shelf: AlignEndHorizontal, series: Library, list: List };
</script>

<div class="view-toggle" role="group" aria-label={t('listControls.view')}>
	{#each views as v (v)}
		{@const Icon = icons[v]}
		<button
			type="button"
			class="view-btn"
			class:active={view === v}
			aria-label={labels[v]}
			aria-pressed={view === v}
			title={labels[v]}
			onclick={() => onchange(v)}
		>
			<Icon class="w-4 h-4" />
		</button>
	{/each}
</div>

<style>
	.view-toggle {
		display: flex;
		align-items: center;
		gap: 0.125rem;
		flex-shrink: 0;
		padding: 0.125rem;
		border-radius: 0.375rem;
		background-color: var(--bg-tertiary);
	}

	.view-btn {
		padding: 0.375rem;
		border-radius: 0.25rem;
		border: none;
		background-color: transparent;
		color: var(--text-muted);
		cursor: pointer;
		transition: background-color 0.15s, color 0.15s;
	}

	.view-btn.active {
		background-color: var(--bg-secondary);
		color: var(--text-primary);
	}

	.view-btn:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 1px;
	}
</style>
