<script lang="ts">
	import type { StripBook } from '#lib/types/index.ts';
	import StripCard from './StripCard.svelte';
	import StripCover from './StripCover.svelte';

	let {
		title,
		books,
		href = null,
		showAuthor = true
	}: {
		title: string;
		books: StripBook[];
		href?: string | null;
		/** Off for an author's own strip, where every cover has the same name */
		showAuthor?: boolean;
	} = $props();
</script>

<StripCard {title} {href}>
	{#each books as book (book.id)}
		<StripCover
			href="/books/{book.id}"
			cover={book.coverImageUrl}
			title={book.title}
			subtitle={showAuthor ? book.authorName : null}
			status={book.status}
			dim={book.isDone}
		/>
	{/each}
</StripCard>
