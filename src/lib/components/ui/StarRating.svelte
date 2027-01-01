<script lang="ts">
	import { Star } from '@lucide/svelte';
	import { t } from '#lib/i18n/index.ts';
	import { formatRating } from '#lib/i18n/numbers.ts';
	import { RATING_MAX, nextRating, ratingAtPointer, starFill, stepRating } from '#lib/utils/rating.ts';

	let {
		value,
		readonly = false,
		size = 16,
		showValue = false,
		label,
		onChange
	}: {
		/** The rating, 0.5 to 5; null or 0 when not rated */
		value: number | null | undefined;
		readonly?: boolean;
		/** Star size in pixels */
		size?: number;
		/** Show the number after the stars */
		showValue?: boolean;
		label?: string;
		/** Saves the picked rating (null clears it); the widget shows it until the promise settles */
		onChange?: (rating: number | null) => Promise<void> | void;
	} = $props();

	const stars = Array.from({ length: RATING_MAX }, (_, i) => i + 1);

	let interactive = $derived(!readonly && !!onChange);
	let hover = $state<number | null>(null);
	// Keyboard choice not yet saved (Enter saves it)
	let preview = $state<number | null>(null);
	// Saved value shown while the save is in flight; undefined when none
	let pending = $state<number | null | undefined>(undefined);
	let saving = $state(false);

	let current = $derived(pending !== undefined ? pending : (value ?? null));
	let shown = $derived(hover ?? preview ?? current ?? 0);

	let valueText = $derived(shown > 0 ? t('starRating.value', { value: formatRating(shown) }) : t('starRating.none'));

	/** The rating under the pointer, or null between or outside the stars */
	function ratingFromEvent(e: MouseEvent): number | null {
		const el = (e.target as Element | null)?.closest<HTMLElement>('[data-star]');
		if (!el) return null;
		const rect = el.getBoundingClientRect();
		return ratingAtPointer(Number(el.dataset.star), e.clientX - rect.left, rect.width);
	}

	async function save(rating: number | null) {
		if (saving || !onChange) return;
		const next = rating && rating > 0 ? rating : null;
		if (next === (value ?? null)) return;
		pending = next;
		saving = true;
		try {
			await onChange(next);
		} finally {
			saving = false;
			pending = undefined;
		}
	}

	function handlePointerMove(e: PointerEvent) {
		if (e.pointerType !== 'mouse') return;
		const rating = ratingFromEvent(e);
		if (rating !== null) hover = rating;
	}

	function handleClick(e: MouseEvent) {
		// Clicks on the widget, gaps included, never reach the row or card around it
		e.stopPropagation();
		e.preventDefault();
		const rating = ratingFromEvent(e);
		if (rating === null) return;
		hover = null;
		save(nextRating(current, rating));
	}

	function handleKeydown(e: KeyboardEvent) {
		const base = preview ?? current ?? 0;
		let handled = true;
		switch (e.key) {
			case 'ArrowRight':
			case 'ArrowUp':
				preview = stepRating(base, 1);
				break;
			case 'ArrowLeft':
			case 'ArrowDown':
				preview = stepRating(base, -1);
				break;
			case 'Home':
				preview = 0;
				break;
			case 'End':
				preview = RATING_MAX;
				break;
			case 'Enter':
			case ' ':
				if (preview !== null) save(preview);
				preview = null;
				break;
			case 'Escape':
				if (preview === null) handled = false;
				preview = null;
				break;
			default:
				handled = false;
		}
		if (handled) {
			e.preventDefault();
			e.stopPropagation();
		}
	}
</script>

{#snippet starIcons()}
	{#each stars as star}
		{@const fill = starFill(shown, star)}
		<span class="star" data-star={star} style="width: {size}px; height: {size}px;">
			<Star {size} class="star-empty" />
			<span class="star-fill" style="width: {fill === 'full' ? 100 : fill === 'half' ? 50 : 0}%;">
				<Star {size} fill="currentColor" />
			</span>
		</span>
	{/each}
{/snippet}

{#if interactive}
	<span
		class="star-rating interactive"
		class:saving
		role="slider"
		tabindex="0"
		aria-label={label ?? t('starRating.label')}
		aria-valuemin={0}
		aria-valuemax={RATING_MAX}
		aria-valuenow={shown}
		aria-valuetext={valueText}
		aria-busy={saving}
		title={t('starRating.hint')}
		data-row-control
		onpointermove={handlePointerMove}
		onpointerleave={() => (hover = null)}
		onclick={handleClick}
		onkeydown={handleKeydown}
		onblur={() => (preview = null)}
	>
		{@render starIcons()}
		{#if showValue && shown > 0}
			<span class="star-value">{formatRating(shown)}</span>
		{/if}
	</span>
{:else}
	<span class="star-rating" role="img" aria-label={valueText} title={valueText}>
		{@render starIcons()}
		{#if showValue && shown > 0}
			<span class="star-value">{formatRating(shown)}</span>
		{/if}
	</span>
{/if}

<style>
	.star-rating {
		display: inline-flex;
		align-items: center;
		gap: 1px;
		line-height: 0;
	}

	.star-rating.interactive {
		cursor: pointer;
		border-radius: 0.25rem;
		touch-action: manipulation;
	}

	.star-rating.interactive:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.star-rating.saving {
		opacity: 0.6;
		pointer-events: none;
	}

	.star {
		position: relative;
		display: inline-block;
		flex-shrink: 0;
	}

	/* --star-empty-color lets a dark overlay lighten the empty stars */
	.star :global(.star-empty) {
		color: var(--star-empty-color, var(--text-muted));
		opacity: 0.45;
	}

	.star-fill {
		position: absolute;
		inset: 0 auto 0 0;
		overflow: hidden;
		color: #facc15;
	}

	.star-fill :global(svg) {
		flex-shrink: 0;
		max-width: none;
	}

	.star-value {
		margin-left: 0.375rem;
		font-size: 0.8em;
		line-height: 1;
		font-weight: 500;
		color: var(--text-secondary);
	}
</style>
