<script lang="ts">
	import type { Snippet } from 'svelte';
	import { ChevronRight } from '@lucide/svelte';
	import { t } from '#lib/i18n/index.ts';

	let {
		title,
		href = null,
		linkLabel,
		scroller = $bindable(),
		children
	}: {
		title: string;
		/** The header link ("See all", "Open series") */
		href?: string | null;
		linkLabel?: string;
		/** The horizontally scrolling row, for a strip that scrolls a cover into view */
		scroller?: HTMLElement;
		children: Snippet;
	} = $props();
</script>

<section class="card p-4 mb-4">
	<div class="flex items-center justify-between gap-2 mb-3">
		<h2 class="text-sm font-semibold truncate" style="color: var(--text-primary);">{title}</h2>
		{#if href}
			<a {href} class="flex items-center gap-0.5 text-xs flex-shrink-0 hover:underline" style="color: var(--accent);">
				{linkLabel ?? t('strips.seeAll')}
				<ChevronRight class="w-3.5 h-3.5" />
			</a>
		{/if}
	</div>
	<div class="strip-row" bind:this={scroller}>
		{@render children()}
	</div>
</section>

<style>
	.strip-row {
		position: relative;
		display: flex;
		gap: 0.75rem;
		overflow-x: auto;
		/* Room for the current cover's outline, which the scrolling row would clip */
		padding: 0.25rem 0.25rem 0.375rem;
		scroll-snap-type: x proximity;
		scrollbar-width: thin;
	}
</style>
