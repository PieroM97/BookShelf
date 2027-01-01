<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount, untrack } from 'svelte';
	import SeriesCard from '#lib/components/series/SeriesCard.svelte';
	import SeriesRow from '#lib/components/series/SeriesRow.svelte';
	import ListHeader from '#lib/components/ui/ListHeader.svelte';
	import SortSelect from '#lib/components/ui/SortSelect.svelte';
	import ViewToggle from '#lib/components/ui/ViewToggle.svelte';
	import PageSizeSelect from '#lib/components/ui/PageSizeSelect.svelte';
	import SeriesModal from '#lib/components/series/SeriesModal.svelte';
	import { Search, Plus, ChevronLeft, ChevronRight, Headphones } from '@lucide/svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import { t, tp } from '#lib/i18n/index.ts';
	import type { Series } from '#lib/server/db/schema.ts';
	import { BROWSE_SURFACES, applySort, nextSort, saveBrowsePrefs, type BrowseView, type SortOrder } from '#lib/utils/browse.ts';

	let { data } = $props();

	let searchInput = $state(data.search);
	let showAddModal = $state(false);
	// Starts in the saved view; toggling saves it without navigating
	let viewMode = $state<BrowseView>(untrack(() => data.view));

	let totalPages = $derived(Math.ceil(data.total / data.limit));

	// Check for open parameter and redirect to detail page
	onMount(() => {
		const openId = page.url.searchParams.get('open');
		if (openId) {
			goto(`/series/${openId}`);
		}
	});

	function handleSearch() {
		const params = new URLSearchParams(page.url.searchParams.toString());
		if (searchInput) {
			params.set('search', searchInput);
		} else {
			params.delete('search');
		}
		params.delete('page');
		goto(`/series?${params.toString()}`);
	}

	function goToPage(pageNum: number) {
		const params = new URLSearchParams(page.url.searchParams.toString());
		params.set('page', pageNum.toString());
		goto(`/series?${params.toString()}`);
	}

	function applySortChoice(sort: string, order: SortOrder) {
		saveBrowsePrefs('series', { sort, order });
		const params = new URLSearchParams(page.url.searchParams.toString());
		applySort(params, sort, order);
		goto(`/series?${params.toString()}`);
	}

	function handleSort(field: string) {
		const next = nextSort('series', { sort: data.sort, order: data.order }, field);
		applySortChoice(next.sort, next.order);
	}

	function setView(view: BrowseView) {
		viewMode = view;
		saveBrowsePrefs('series', { view });
	}

	function setLimit(limit: number) {
		saveBrowsePrefs('series', { limit });
		const params = new URLSearchParams(page.url.searchParams.toString());
		params.set('limit', String(limit));
		params.delete('page');
		goto(`/series?${params.toString()}`);
	}

	function openSeries(seriesItem: { id: number }) {
		goto(`/series/${seriesItem.id}`);
	}

	async function handleSave(seriesData: Partial<Series>) {
		const res = await fetch('/api/series', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(seriesData)
		});
		if (res.ok) {
			const newSeries = await res.json();
			toasts.success(t('seriesList.created'));
			showAddModal = false;
			// Navigate to the new series page
			goto(`/series/${newSeries.id}`);
		} else {
			const err = await res.json();
			toasts.error(err.message || t('seriesList.createFailed'));
			throw new Error(err.message);
		}
	}
</script>

<svelte:head>
	<title>{t('nav.series')} - BookShelf</title>
</svelte:head>

<div class="page-container">
	<!-- Header -->
	<div class="page-header">
		<h1 class="page-title">{t('nav.series')}</h1>

		<div class="header-actions">
			<!-- Search -->
			<form onsubmit={(e) => { e.preventDefault(); handleSearch(); }} class="search-form">
				<Search class="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 pointer-events-none" style="color: var(--text-muted);" />
				<input
					type="text"
					placeholder={t('seriesList.searchPlaceholder')}
					aria-label={t('seriesList.searchPlaceholder')}
					bind:value={searchInput}
					class="search-input"
				/>
			</form>

			<a href="/series/next-up" class="btn-secondary" title={t('seriesList.nextUpTooltip')}>
				<Headphones class="w-4 h-4" />
				{t('seriesList.nextUp')}
			</a>

			<!-- Add button -->
			{#if data.canCreate}
			<button
				type="button"
				class="btn-primary"
				onclick={() => (showAddModal = true)}
			>
				<Plus class="w-4 h-4" />
				{t('seriesList.add')}
			</button>
			{/if}
		</div>
	</div>

	<!-- Results info + view, sort and page size -->
	<div class="browse-toolbar">
		<p class="results-info">
			{tp('seriesList.count', data.total)}
			{#if data.search}
				{t('books.matchingSearch', { search: data.search })}
			{/if}
		</p>
		<div class="toolbar-controls">
			<SortSelect surface="series" sort={data.sort} order={data.order} label={t('seriesList.sortBy')} onchange={applySortChoice} />
			<ViewToggle view={viewMode} views={BROWSE_SURFACES.series.views} onchange={setView} />
			<PageSizeSelect surface="series" limit={data.limit} onchange={setLimit} />
		</div>
	</div>

	<!-- Series list or grid -->
	{#if data.items.length > 0}
		{#if viewMode === 'list'}
			<div class="card overflow-hidden">
				<ListHeader gridClass="list-grid-series" columns={BROWSE_SURFACES.series.columns} sortField={data.sort} sortOrder={data.order} onSort={handleSort} />
				<ul class="divide-y" style="border-color: var(--border-color);" data-sveltekit-preload-data="tap">
					{#each data.items as seriesItem (seriesItem.id)}
						<SeriesRow series={seriesItem} />
					{/each}
				</ul>
			</div>
		{:else}
			<div class="series-grid">
				{#each data.items as seriesItem (seriesItem.id)}
					<SeriesCard series={seriesItem} onclick={() => openSeries(seriesItem)} />
				{/each}
			</div>
		{/if}

		<!-- Pagination -->
		{#if totalPages > 1}
			<div class="pagination">
				<button
					type="button"
					class="pagination-btn"
					disabled={data.page <= 1}
					onclick={() => goToPage(data.page - 1)}
					aria-label={t('books.previousPage')}
				>
					<ChevronLeft class="w-5 h-5" />
				</button>

				<span class="pagination-info">
					{t('common.pageOf', { page: data.page, total: totalPages })}
				</span>

				<button
					type="button"
					class="pagination-btn"
					disabled={data.page >= totalPages}
					onclick={() => goToPage(data.page + 1)}
					aria-label={t('books.nextPage')}
				>
					<ChevronRight class="w-5 h-5" />
				</button>
			</div>
		{/if}
	{:else}
		<div class="empty-state">
			{#if data.search}
				{t('seriesList.noMatch', { search: data.search })}
			{:else}
				{t('seriesList.empty')}{#if data.canCreate}{' '}{t('seriesList.emptyAdd')}{/if}
			{/if}
		</div>
	{/if}
</div>

<style>
	.page-container {
		max-width: 1400px;
		margin: 0 auto;
		padding: 2rem 1rem;
	}

	.page-header {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		margin-bottom: 2rem;
	}

	@media (min-width: 640px) {
		.page-header {
			flex-direction: row;
			align-items: center;
			justify-content: space-between;
		}
	}

	.page-title {
		font-size: 1.5rem;
		font-weight: 700;
		color: var(--text-primary);
	}

	.header-actions {
		display: flex;
		align-items: center;
		gap: 1rem;
	}

	.search-form {
		position: relative;
	}

	.search-input {
		padding: 0.5rem 1rem 0.5rem 2.5rem;
		border: 1px solid var(--border-color);
		border-radius: 0.5rem;
		background-color: var(--bg-secondary);
		color: var(--text-primary);
		width: 16rem;
		transition: border-color 0.2s, box-shadow 0.2s;
	}

	.search-input::placeholder {
		color: var(--text-muted);
	}

	.search-input:focus {
		outline: none;
		border-color: var(--accent);
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 20%, transparent);
	}

	.btn-primary {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.5rem 1rem;
		background-color: var(--accent);
		color: white;
		border-radius: 0.5rem;
		font-weight: 500;
		transition: opacity 0.2s;
		border: none;
		cursor: pointer;
	}

	.btn-primary:hover {
		opacity: 0.9;
	}

	.btn-secondary {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.5rem 1rem;
		background-color: var(--bg-secondary);
		color: var(--text-primary);
		border: 1px solid var(--border-color);
		border-radius: 0.5rem;
		font-weight: 500;
		white-space: nowrap;
	}

	.btn-secondary:hover {
		background-color: var(--bg-hover);
	}

	.browse-toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		margin-bottom: 1rem;
	}

	.toolbar-controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}

	.results-info {
		font-size: 0.875rem;
		color: var(--text-secondary);
	}

	.series-grid {
		display: grid;
		grid-template-columns: repeat(1, 1fr);
		gap: 1rem;
	}

	@media (min-width: 640px) {
		.series-grid {
			grid-template-columns: repeat(2, 1fr);
		}
	}

	@media (min-width: 1024px) {
		.series-grid {
			grid-template-columns: repeat(3, 1fr);
		}
	}

	@media (min-width: 1280px) {
		.series-grid {
			grid-template-columns: repeat(4, 1fr);
		}
	}

	.pagination {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.5rem;
		margin-top: 2rem;
	}

	.pagination-btn {
		padding: 0.5rem;
		border-radius: 0.5rem;
		background-color: var(--bg-secondary);
		border: 1px solid var(--border-color);
		color: var(--text-primary);
		cursor: pointer;
		transition: background-color 0.2s;
	}

	.pagination-btn:hover:not(:disabled) {
		background-color: var(--bg-hover);
	}

	.pagination-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.pagination-info {
		padding: 0.5rem 1rem;
		font-size: 0.875rem;
		color: var(--text-secondary);
	}

	.empty-state {
		text-align: center;
		padding: 3rem 0;
		color: var(--text-muted);
	}
</style>

<!-- Add Series Modal -->
{#if showAddModal}
	<SeriesModal
		series={null}
		mode="add"
		onClose={() => (showAddModal = false)}
		onSave={handleSave}
	/>
{/if}
