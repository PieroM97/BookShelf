<script lang="ts">
	import { Plus, Loader2 } from '@lucide/svelte';
	import type { HardcoverSuggestion, StripBook } from '#lib/types/index.ts';
	import { toasts } from '#lib/stores/toast.ts';
	import StripCard from './StripCard.svelte';
	import StripCover from './StripCover.svelte';
	import { t } from '#lib/i18n/index.ts';

	/**
	 * "You might also like": books like this one the viewer can open, then Hardcover books they
	 * don't have yet (ghost covers with +), appended when they arrive so the row never reshuffles.
	 */
	let {
		bookId,
		books,
		canAdd = false
	}: {
		bookId: number;
		/** Reachable books sharing the genre or tags */
		books: StripBook[];
		/** ADD_BOOKS: shows + on each Hardcover suggestion */
		canAdd?: boolean;
	} = $props();

	// Loaded after the page: Hardcover can take a few seconds and must never hold the page up
	let items = $state<HardcoverSuggestion[]>([]);
	let adding = $state<number | null>(null);

	$effect(() => {
		const id = bookId;
		items = [];
		let current = true;
		fetch(`/api/books/${id}/suggestions/hardcover`)
			.then((res) => (res.ok ? res.json() : []))
			.then((list: HardcoverSuggestion[]) => {
				if (current && Array.isArray(list)) items = list;
			})
			.catch(() => undefined); // library books only on any failure
		return () => {
			current = false;
		};
	});

	async function add(s: HardcoverSuggestion) {
		if (adding !== null) return;
		adding = s.hardcoverId;
		try {
			const res = await fetch(`/api/books/${bookId}/suggestions/hardcover/add`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ hardcoverId: s.hardcoverId })
			});
			const body = await res.json().catch(() => null);
			if (res.status === 201 || res.status === 200) {
				toasts.success(res.status === 201 ? t('strips.added', { title: body.book.title }) : t('strips.alreadyHave', { title: body.book.title }));
				items = items.filter((i) => i.hardcoverId !== s.hardcoverId);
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

{#if books.length > 0 || items.length > 0}
	<StripCard title={t('bookDetail.youMightAlsoLike')}>
		{#each books as book (book.id)}
			<StripCover
				href="/books/{book.id}"
				cover={book.coverImageUrl}
				title={book.title}
				subtitle={book.authorName}
				status={book.status}
				dim={book.isDone}
			/>
		{/each}
		{#each items as s (s.hardcoverId)}
			<StripCover href={s.url} external ghost cover={s.coverUrl} title={s.title} subtitle={s.authors[0] ?? null}>
				{#snippet action()}
					{#if canAdd}
						<button
							type="button"
							class="add-btn"
							onclick={() => add(s)}
							disabled={adding !== null}
							title={t('strips.addToLibrary')}
							aria-label={t('strips.addTitleToLibrary', { title: s.title })}
						>
							{#if adding === s.hardcoverId}
								<Loader2 class="w-4 h-4 animate-spin" />
							{:else}
								<Plus class="w-4 h-4" />
							{/if}
						</button>
					{/if}
				{/snippet}
			</StripCover>
		{/each}
	</StripCard>
{/if}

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
