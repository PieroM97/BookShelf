<script lang="ts">
	import { Plus, Loader2 } from '@lucide/svelte';
	import { invalidateAll } from '$app/navigation';
	import type { SeriesStrip } from '#lib/types/index.ts';
	import { toasts } from '#lib/stores/toast.ts';
	import StripCard from './StripCard.svelte';
	import StripCover from './StripCover.svelte';
	import { t } from '#lib/i18n/index.ts';

	let {
		strip,
		canAdd = false
	}: {
		strip: SeriesStrip;
		/** ADD_BOOKS: shows + on a missing volume */
		canAdd?: boolean;
	} = $props();

	let scroller = $state<HTMLElement>();
	let adding = $state<string | null>(null);

	const numLabel = (n: number | null) => (n === null ? null : String(n));

	// Open with this book in view: a long series would otherwise start at volume 1
	$effect(() => {
		void strip.seriesId;
		const el = scroller?.querySelector<HTMLElement>('[data-current]');
		if (scroller && el) scroller.scrollLeft = Math.max(0, el.offsetLeft - (scroller.clientWidth - el.clientWidth) / 2);
	});

	// The series page's add flow (AudibleSuggestionRow): the book joins the viewer's library
	async function add(asin: string) {
		if (adding) return;
		adding = asin;
		try {
			const res = await fetch(`/api/series/${strip.seriesId}/audible/add`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ asin })
			});
			const body = await res.json().catch(() => null);
			if (res.status === 201 || res.status === 200) {
				toasts.success(res.status === 201 ? t('strips.added', { title: body.book.title }) : t('strips.alreadyHave', { title: body.book.title }));
				await invalidateAll();
			} else {
				toasts.error(body?.message || t('strips.addFailed'));
			}
		} catch {
			toasts.error(t('strips.addFailed'));
		} finally {
			adding = null;
		}
	}
</script>

<StripCard title={t('strips.inSeries', { series: strip.title })} href="/series/{strip.seriesId}" linkLabel={t('strips.openSeries')} bind:scroller>
	{#each strip.items as item, i (item.kind === 'owned' ? `b${item.book.id}` : `m${item.suggestion.asin}`)}
		{@const badge = item.kind === 'owned' && item.isCurrent ? { label: t('strips.thisBook'), tone: 'current' as const } : i === strip.nextIndex ? { label: t('strips.upNext'), tone: 'next' as const } : null}
		{#if item.kind === 'owned'}
			<StripCover
				href="/books/{item.book.id}"
				cover={item.book.coverImageUrl}
				title={item.book.title}
				status={item.book.status}
				dim={item.book.isDone && !item.isCurrent}
				current={item.isCurrent}
				numLabel={numLabel(item.num)}
				{badge}
			/>
		{:else}
			{@const s = item.suggestion}
			<StripCover
				href={s.audibleUrl}
				external
				ghost
				cover={s.coverUrl}
				title={s.title}
				subtitle={t('strips.onAudible')}
				numLabel={s.sequenceLabel}
				{badge}
			>
				{#snippet action()}
					{#if canAdd}
						<button
							type="button"
							class="add-btn"
							onclick={() => add(s.asin)}
							disabled={adding !== null}
							title={t('strips.addToLibrary')}
							aria-label={t('strips.addTitleToLibrary', { title: s.title })}
						>
							{#if adding === s.asin}
								<Loader2 class="w-4 h-4 animate-spin" />
							{:else}
								<Plus class="w-4 h-4" />
							{/if}
						</button>
					{/if}
				{/snippet}
			</StripCover>
		{/if}
	{/each}
</StripCard>

<style>
	.add-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 1.75rem;
		height: 1.75rem;
		border-radius: 9999px;
		color: white;
		background-color: var(--accent);
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.3);
		transition: filter 0.15s;
	}
	.add-btn:hover:not(:disabled) {
		filter: brightness(1.1);
	}
	.add-btn:disabled {
		opacity: 0.6;
		cursor: default;
	}
</style>
