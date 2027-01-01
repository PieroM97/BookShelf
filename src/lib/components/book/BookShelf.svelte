<script lang="ts">
	import type { Snippet } from 'svelte';
	import { t } from '#lib/i18n/index.ts';

	/**
	 * Shelf layout for My Books: books wrap left to right and every row rests on a ledge that
	 * runs the full width. Each ShelfBook draws its own ledge segment (cells touch, so the
	 * segments join); the last item, a filler that soaks up the free space on the last row,
	 * carries that row's ledge to the end. CSS only, so the server render is already right.
	 */
	let { children }: { children: Snippet } = $props();
</script>

<ul class="shelf" aria-label={t('listControls.books')}>
	{@render children()}
	<li class="shelf-end" aria-hidden="true">
		<div class="shelf-end-space"></div>
		<div class="shelf-ledge"></div>
	</li>
</ul>

<style>
	.shelf {
		/* Tallest a book may stand, and the width each book asks for before the row shares out the rest */
		--shelf-h: 156px;
		--shelf-cell: 118px;
		--ledge-top: var(--bg-hover);
		--ledge-front: #cbd5e1;
		--ledge-edge: #94a3b8;

		display: flex;
		flex-wrap: wrap;
		row-gap: 1.75rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	:global(.dark) .shelf {
		--ledge-top: var(--bg-hover);
		--ledge-front: var(--bg-tertiary);
		--ledge-edge: #0b1120;
	}

	@media (max-width: 640px) {
		.shelf {
			--shelf-h: 138px;
			--shelf-cell: 96px;
			row-gap: 1.5rem;
		}
	}

	.shelf-end {
		flex: 1000 1 0;
		min-width: 0;
	}

	.shelf-end-space {
		height: var(--shelf-h);
	}

	/* Shared with ShelfBook: a lighter top face, a darker front, a hairline and a soft shadow below */
	.shelf :global(.shelf-ledge) {
		height: 12px;
		background: linear-gradient(
			to bottom,
			var(--ledge-top) 0,
			var(--ledge-top) 4px,
			var(--ledge-front) 4px,
			var(--ledge-front) 11px,
			var(--ledge-edge) 11px
		);
		box-shadow: 0 10px 14px -10px var(--shadow-color);
	}
</style>
