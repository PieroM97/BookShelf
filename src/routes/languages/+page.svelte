<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { Languages, BookOpen, ArrowRight } from '@lucide/svelte';
	import { t, tp } from '#lib/i18n/index.ts';
	import { BOOK_LANGUAGES, languageLabel } from '#lib/i18n/bookLabels.ts';
	import { languageShortCode, NO_LANGUAGE } from '#lib/utils/languages.ts';
	import { toasts } from '#lib/stores/toast.ts';

	let { data } = $props();

	interface Proposal {
		bookId: number;
		title: string;
		current: string | null;
		proposed: string;
		fileLanguage: string | null;
		isbn: string | null;
		isbnLanguage: string | null;
	}

	const cards = $derived(
		data.languages.map(({ language, bookCount }) => ({
			key: language ?? NO_LANGUAGE,
			name: language === null ? t('languages.notSet') : languageLabel(language),
			// The code badge ('IT'); a language with no known code, or no language, shows an icon
			badge: language === null ? null : (languageShortCode(language)?.toUpperCase() ?? null),
			href: `/books?language=${encodeURIComponent(language ?? NO_LANGUAGE)}`,
			bookCount
		}))
	);

	// Review list: books whose ebook file or ISBN says another language
	const choices = BOOK_LANGUAGES.filter((l) => l !== 'Other');
	let proposals = $state<Proposal[] | null>(null);
	let checked = $state<Record<number, boolean>>({});
	let picked = $state<Record<number, string>>({});
	let applying = $state(false);

	const selectedCount = $derived(proposals?.filter((p) => checked[p.bookId]).length ?? 0);

	/** The file and the ISBN point to different languages: the row starts unticked */
	const disagree = (p: Proposal) => p.fileLanguage !== null && p.isbnLanguage !== null && p.fileLanguage !== p.isbnLanguage;

	async function loadProposals() {
		try {
			const response = await fetch('/api/languages/review');
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			const list: Proposal[] = (await response.json()).proposals;
			checked = Object.fromEntries(list.map((p) => [p.bookId, !disagree(p)]));
			picked = Object.fromEntries(list.map((p) => [p.bookId, p.proposed]));
			proposals = list;
		} catch {
			proposals = [];
			toasts.error(t('languages.reviewLoadFailed'));
		}
	}

	function selectAll(value: boolean) {
		checked = Object.fromEntries((proposals ?? []).map((p) => [p.bookId, value]));
	}

	async function apply() {
		const changes = (proposals ?? []).filter((p) => checked[p.bookId]).map((p) => ({ bookId: p.bookId, language: picked[p.bookId] }));
		if (changes.length === 0) return;
		applying = true;
		try {
			const response = await fetch('/api/languages/review', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ changes })
			});
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			const { updated } = await response.json();
			toasts.success(tp('languages.reviewApplied', updated));
			await Promise.all([invalidateAll(), loadProposals()]);
		} catch {
			toasts.error(t('languages.reviewFailed'));
		} finally {
			applying = false;
		}
	}

	onMount(() => {
		if (data.signedIn) loadProposals();
	});
</script>

<svelte:head>
	<title>{t('languages.title')} - BookShelf</title>
</svelte:head>

<div class="container mx-auto px-4 py-8">
	<div class="mb-6">
		<h1 class="text-2xl font-bold flex items-center gap-2" style="color: var(--text-primary);">
			<Languages class="w-7 h-7" />
			{t('languages.title')}
		</h1>
		{#if cards.length > 0}
			<p class="mt-1" style="color: var(--text-muted);">{tp('languages.count', cards.filter((c) => c.key !== NO_LANGUAGE).length)}</p>
		{/if}
	</div>

	{#if cards.length === 0}
		<div class="text-center py-12">
			<Languages class="w-12 h-12 mx-auto mb-4" style="color: var(--text-muted);" />
			<p style="color: var(--text-muted);">{t('languages.empty')}</p>
		</div>
	{:else}
		<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
			{#each cards as card (card.key)}
				<a href={card.href} class="language-card">
					<span class="language-badge" aria-hidden="true">
						{#if card.badge}{card.badge}{:else}<Languages class="w-5 h-5" />{/if}
					</span>
					<span class="flex-1 min-w-0">
						<span class="block font-medium truncate" style="color: var(--text-primary);">{card.name}</span>
						<span class="text-sm flex items-center gap-1 mt-1" style="color: var(--text-muted);">
							<BookOpen class="w-4 h-4" />
							{tp('languages.books', card.bookCount)}
						</span>
					</span>
				</a>
			{/each}
		</div>
	{/if}

	{#if data.signedIn && proposals === null}
		<p class="mt-8 text-sm flex items-center gap-2" style="color: var(--text-muted);">
			<span class="w-4 h-4 border-2 rounded-full animate-spin" style="border-color: var(--accent); border-top-color: transparent;"></span>
			{t('languages.reviewLoading')}
		</p>
	{:else if proposals && proposals.length > 0}
		<section class="mt-10" aria-labelledby="language-review-title">
			<div class="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-3">
				<div>
					<h2 id="language-review-title" class="text-lg font-semibold" style="color: var(--text-primary);">{t('languages.reviewTitle')}</h2>
					<p class="text-sm mt-1" style="color: var(--text-muted);">{tp('languages.reviewIntro', proposals.length)}</p>
				</div>
				<div class="flex items-center gap-2">
					<button type="button" class="btn-ghost text-sm" onclick={() => selectAll(selectedCount < proposals!.length)}>
						{selectedCount < proposals.length ? t('languages.reviewSelectAll') : t('languages.reviewSelectNone')}
					</button>
					<button type="button" class="btn-accent text-sm" disabled={applying || selectedCount === 0} onclick={apply}>
						{t('languages.reviewApply', { count: selectedCount })}
					</button>
				</div>
			</div>

			<ul class="review-list">
				{#each proposals as p (p.bookId)}
					<li class="review-row">
						<input type="checkbox" class="shrink-0" bind:checked={checked[p.bookId]} aria-label={p.title} />
						<span class="min-w-0 flex-1">
							<a href="/books/{p.bookId}" class="block truncate font-medium hover:underline" style="color: var(--text-primary);">{p.title}</a>
							<span class="block text-xs truncate" style="color: var(--text-muted);">
								{#if p.fileLanguage}{t('languages.sourceFile', { language: languageLabel(p.fileLanguage) })}{/if}
								{#if p.fileLanguage && p.isbnLanguage} · {/if}
								{#if p.isbn && p.isbnLanguage}{t('languages.sourceIsbn', { isbn: p.isbn, language: languageLabel(p.isbnLanguage) })}{/if}
							</span>
						</span>
						<span class="text-sm shrink-0 flex items-center gap-2" style="color: var(--text-secondary);">
							{p.current === null ? t('languages.notSet') : languageLabel(p.current)}
							<ArrowRight class="w-4 h-4" style="color: var(--text-muted);" />
							<select class="review-select" bind:value={picked[p.bookId]} aria-label={t('languages.proposedFor', { title: p.title })}>
								{#each choices as lang (lang)}
									<option value={lang}>{languageLabel(lang)}</option>
								{/each}
							</select>
						</span>
					</li>
				{/each}
			</ul>
		</section>
	{/if}
</div>

<style>
	.language-card {
		display: flex;
		align-items: center;
		gap: 1rem;
		padding: 1rem;
		border-radius: 0.5rem;
		border: 1px solid var(--border-color);
		background-color: var(--bg-secondary);
		transition: border-color 0.2s, background-color 0.2s;
	}

	.language-card:hover {
		border-color: var(--accent);
		background-color: var(--bg-hover);
	}

	.language-badge {
		width: 3rem;
		height: 3rem;
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: 0.5rem;
		font-weight: 700;
		letter-spacing: 0.05em;
		color: var(--accent);
		background-color: color-mix(in srgb, var(--accent) 14%, transparent);
	}

	.review-list {
		border: 1px solid var(--border-color);
		border-radius: 0.5rem;
		background-color: var(--bg-secondary);
	}

	.review-row {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.625rem 0.875rem;
	}

	.review-row + .review-row {
		border-top: 1px solid var(--border-color);
	}

	.review-select {
		padding: 0.25rem 0.5rem;
		border-radius: 0.375rem;
		font-size: 0.875rem;
		background-color: var(--bg-tertiary);
		border: 1px solid var(--border-color);
		color: var(--text-primary);
	}
</style>
