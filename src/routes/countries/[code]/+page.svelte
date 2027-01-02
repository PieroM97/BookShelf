<script lang="ts">
	import { goto } from '$app/navigation';
	import { ArrowLeft } from '@lucide/svelte';
	import BookCard from '#lib/components/book/BookCard.svelte';
	import type { BookCardData } from '#lib/types/index.ts';
	import { countryName } from '#lib/utils/countries.ts';
	import { t, tp, currentLocale } from '#lib/i18n/index.ts';

	let { data } = $props();

	const name = $derived(countryName(data.code, currentLocale()));

	function openBook(book: BookCardData) {
		// The book page's back link returns here, not to the home page
		sessionStorage.setItem(`book-return-${book.id}`, `/countries/${data.code}`);
		goto(`/books/${book.id}`);
	}
</script>

<svelte:head>
	<title>{name} - BookShelf</title>
</svelte:head>

<div class="page-container">
	<a href="/" class="back-link">
		<ArrowLeft class="w-4 h-4" />
		{t('nav.dashboard')}
	</a>

	<h1 class="country-name">{name}</h1>

	{#if data.books.length > 0}
		<p class="country-count">{tp('dashboard.countryPageCount', data.books.length)}</p>
		<div class="books-grid">
			{#each data.books as book (book.id)}
				<BookCard {book} absBaseUrl={data.absBaseUrl ?? ''} showTags={false} onClick={openBook} />
			{/each}
		</div>
	{:else}
		<p class="country-count">{t('dashboard.countryPageEmpty')}</p>
	{/if}
</div>

<style>
	.page-container {
		max-width: 1400px;
		margin: 0 auto;
		padding: 1rem 1rem 2rem;
	}

	.back-link {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		color: var(--text-muted);
		font-size: 0.8rem;
		margin-bottom: 0.75rem;
		transition: color 0.2s;
	}

	.back-link:hover {
		color: var(--text-primary);
	}

	.country-name {
		font-size: 1.5rem;
		font-weight: 700;
		color: var(--text-primary);
		line-height: 1.2;
	}

	.country-count {
		margin: 0.25rem 0 1.25rem;
		font-size: 0.875rem;
		color: var(--text-muted);
	}

	.books-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
		gap: 1rem;
	}

	@media (min-width: 640px) {
		.books-grid {
			grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
		}
	}
</style>
