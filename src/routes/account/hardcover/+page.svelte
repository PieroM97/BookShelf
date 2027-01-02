<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { BookMarked, Loader2, ArrowLeft, ExternalLink, AlertCircle, Search } from '@lucide/svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import { t } from '#lib/i18n/index.ts';
	import { accountHref } from '#lib/utils/accountSections.ts';

	let { data } = $props();

	// Same shape as MatchItem (server)
	interface BsBookCard {
		id: number;
		title: string;
		authors: string[];
		coverImageUrl: string | null;
	}
	interface HcBookCard {
		id: number;
		title: string | null;
		authors: string[];
		slug: string | null;
		year: number | null;
		coverUrl: string | null;
	}
	type Action = 'link_hc' | 'not_on_hc' | 'link_bs' | 'add_new' | 'skip' | 'make_linked_copy' | 'relink';
	interface MatchItem {
		linkId: number;
		state: 'unmatched_bs' | 'unmatched_hc' | 'other_copy' | 'removed_bs' | 'removed_hc';
		actions: Action[];
		book: BsBookCard | null;
		hc: HcBookCard | null;
		hcCandidates: HcBookCard[];
		bsCandidates: BsBookCard[];
		queued: 'add_new' | null;
	}

	let items = $state<MatchItem[]>([]);
	let hardcoverReachable = $state(true);
	let loading = $state(true);
	let loadFailed = $state(false);
	let working = $state<number | null>(null);
	let pasted = $state<Record<number, string>>({});
	let query = $state<Record<number, string>>({});
	let found = $state<Record<number, BsBookCard[] | null>>({});

	const notFound = $derived(items.filter((i) => i.state === 'unmatched_bs'));
	const unsure = $derived(items.filter((i) => i.state === 'unmatched_hc'));
	const otherCopies = $derived(items.filter((i) => i.state === 'other_copy'));
	const removed = $derived(items.filter((i) => i.state === 'removed_bs' || i.state === 'removed_hc'));

	async function load() {
		loadFailed = false;
		try {
			const res = await fetch('/api/account/hardcover/matches');
			if (!res.ok) throw new Error(String(res.status));
			const body = await res.json();
			items = body.items;
			hardcoverReachable = body.hardcoverReachable;
		} catch {
			loadFailed = true;
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		if (data.connected) void load();
		else loading = false;
	});

	async function act(item: MatchItem, action: Action, extra: { hcBookId?: number; bookId?: number; hcUrl?: string } = {}) {
		working = item.linkId;
		try {
			const res = await fetch('/api/account/hardcover/matches', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ linkId: item.linkId, action, ...extra })
			});
			if (res.ok) {
				toasts.success(t('hardcoverMatch.saved'));
				await load();
			} else {
				toasts.error((await res.json()).message ?? t('hardcoverMatch.failed'));
			}
		} catch {
			toasts.error(t('hardcoverMatch.failed'));
		} finally {
			working = null;
		}
	}

	async function searchBooks(item: MatchItem) {
		const q = (query[item.linkId] ?? '').trim();
		if (!q) return;
		const res = await fetch(`/api/books?search=${encodeURIComponent(q)}&limit=8`);
		if (!res.ok) {
			found[item.linkId] = [];
			return;
		}
		const body: { items: { id: number; title: string; coverImageUrl: string | null; authors: { name: string }[] }[] } = await res.json();
		found[item.linkId] = body.items.map((b) => ({ id: b.id, title: b.title, coverImageUrl: b.coverImageUrl, authors: b.authors.map((a) => a.name) }));
	}

	const hcTitle = (h: HcBookCard) => h.title ?? t('hardcoverMatch.unknownHcBook', { id: h.id });
</script>

<svelte:head>
	<title>{t('hardcoverMatch.title')}</title>
</svelte:head>

{#snippet bsBook(b: BsBookCard)}
	<a href="/books/{b.id}" class="font-medium hover:underline" style="color: var(--text-primary);">{b.title}</a>
	{#if b.authors.length > 0}<span class="text-sm" style="color: var(--text-muted);"> · {b.authors.join(', ')}</span>{/if}
{/snippet}

{#snippet hcBook(h: HcBookCard)}
	<span class="font-medium" style="color: var(--text-primary);">{hcTitle(h)}</span>
	{#if h.authors.length > 0}<span class="text-sm" style="color: var(--text-muted);"> · {h.authors.join(', ')}</span>{/if}
	{#if h.year}<span class="text-sm" style="color: var(--text-muted);"> · {h.year}</span>{/if}
	{#if h.slug}
		<a href="https://hardcover.app/books/{h.slug}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center ml-1 align-middle" title={t('hardcoverMatch.openOnHardcover')} aria-label={t('hardcoverMatch.openOnHardcover')}>
			<ExternalLink class="w-3.5 h-3.5" style="color: var(--accent);" />
		</a>
	{/if}
{/snippet}

{#snippet pasteLink(item: MatchItem)}
	<form class="flex gap-2" onsubmit={(e) => { e.preventDefault(); void act(item, 'link_hc', { hcUrl: (pasted[item.linkId] ?? '').trim() }); }}>
		<input type="url" class="input flex-1 text-sm" placeholder={t('hardcoverMatch.pasteLink')} bind:value={pasted[item.linkId]} maxlength="500" />
		<button type="submit" class="btn-secondary btn-sm" disabled={working !== null || !(pasted[item.linkId] ?? '').trim()}>{t('hardcoverMatch.link')}</button>
	</form>
{/snippet}

{#snippet section(title: string, help: string, rows: MatchItem[], body: Snippet<[MatchItem]>)}
	{#if rows.length > 0}
		<section class="card p-6 space-y-4">
			<div>
				<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{title} <span class="text-sm font-normal" style="color: var(--text-muted);">({rows.length})</span></h2>
				<p class="text-sm" style="color: var(--text-muted);">{help}</p>
			</div>
			<ul class="space-y-3">
				{#each rows as item (item.linkId)}
					<li class="p-4 rounded-lg space-y-3" style="border: 1px solid var(--border-color);" class:opacity-60={working === item.linkId}>
						{@render body(item)}
					</li>
				{/each}
			</ul>
		</section>
	{/if}
{/snippet}

{#snippet notFoundRow(item: MatchItem)}
	<div>{#if item.book}{@render bsBook(item.book)}{/if}</div>
	{#if item.hcCandidates.length > 0}
		<ul class="space-y-1">
			{#each item.hcCandidates as c (c.id)}
				<li class="flex items-center justify-between gap-3">
					<div class="min-w-0">{@render hcBook(c)}</div>
					<button type="button" class="btn-secondary btn-sm flex-shrink-0" disabled={working !== null} onclick={() => act(item, 'link_hc', { hcBookId: c.id })}>{t('hardcoverMatch.thisOne')}</button>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="text-sm" style="color: var(--text-muted);">{t('hardcoverMatch.noCandidates')}</p>
	{/if}
	{@render pasteLink(item)}
	<button type="button" class="btn-ghost btn-sm" disabled={working !== null} onclick={() => act(item, 'not_on_hc')}>{t('hardcoverMatch.notOnHardcover')}</button>
{/snippet}

{#snippet unsureRow(item: MatchItem)}
	<div>{#if item.hc}{@render hcBook(item.hc)}{/if}</div>
	{#if item.queued}
		<p class="text-sm" style="color: var(--text-secondary);">{t('hardcoverMatch.queued')}</p>
	{:else}
		{#if item.bsCandidates.length > 0}
			<ul class="space-y-1">
				{#each item.bsCandidates as c (c.id)}
					<li class="flex items-center justify-between gap-3">
						<div class="min-w-0">{@render bsBook(c)}</div>
						<button type="button" class="btn-secondary btn-sm flex-shrink-0" disabled={working !== null} onclick={() => act(item, 'link_bs', { bookId: c.id })}>{t('hardcoverMatch.thisOne')}</button>
					</li>
				{/each}
			</ul>
		{/if}
		<form class="flex gap-2" onsubmit={(e) => { e.preventDefault(); void searchBooks(item); }}>
			<input type="search" class="input flex-1 text-sm" placeholder={t('hardcoverMatch.findPlaceholder')} aria-label={t('hardcoverMatch.findBook')} bind:value={query[item.linkId]} />
			<button type="submit" class="btn-ghost btn-sm flex items-center gap-1" disabled={!(query[item.linkId] ?? '').trim()}><Search class="w-4 h-4" /> {t('hardcoverMatch.findBook')}</button>
		</form>
		{#if found[item.linkId]}
			{#if found[item.linkId]!.length === 0}
				<p class="text-sm" style="color: var(--text-muted);">{t('hardcoverMatch.noResults')}</p>
			{:else}
				<ul class="space-y-1">
					{#each found[item.linkId]! as c (c.id)}
						<li class="flex items-center justify-between gap-3">
							<div class="min-w-0">{@render bsBook(c)}</div>
							<button type="button" class="btn-secondary btn-sm flex-shrink-0" disabled={working !== null} onclick={() => act(item, 'link_bs', { bookId: c.id })}>{t('hardcoverMatch.thisOne')}</button>
						</li>
					{/each}
				</ul>
			{/if}
		{/if}
		<div class="flex gap-2 flex-wrap">
			{#if data.canAddBooks}
				<button type="button" class="btn-secondary btn-sm" disabled={working !== null} onclick={() => act(item, 'add_new')}>{t('hardcoverMatch.addNew')}</button>
			{/if}
			<button type="button" class="btn-ghost btn-sm" disabled={working !== null} onclick={() => act(item, 'skip')}>{t('hardcoverMatch.skip')}</button>
		</div>
	{/if}
{/snippet}

{#snippet otherCopyRow(item: MatchItem)}
	<div>{#if item.book}{@render bsBook(item.book)}{/if}</div>
	{#if item.hcCandidates[0]}
		<p class="text-sm" style="color: var(--text-secondary);">{t('hardcoverMatch.linkedCopyOf', { title: hcTitle(item.hcCandidates[0]) })}</p>
	{/if}
	<div class="flex gap-2 flex-wrap">
		<button type="button" class="btn-secondary btn-sm" disabled={working !== null} onclick={() => act(item, 'make_linked_copy')}>{t('hardcoverMatch.makeLinked')}</button>
		<button type="button" class="btn-ghost btn-sm" disabled={working !== null} onclick={() => act(item, 'not_on_hc')}>{t('hardcoverMatch.leaveOut')}</button>
	</div>
	{@render pasteLink(item)}
{/snippet}

{#snippet removedRow(item: MatchItem)}
	<div class="space-y-1">
		{#if item.book}<div>{@render bsBook(item.book)}</div>{/if}
		{#if item.hc}<div>{@render hcBook(item.hc)}</div>{/if}
	</div>
	<p class="text-sm" style="color: var(--text-secondary);">{item.state === 'removed_bs' ? t('hardcoverMatch.removedBs') : t('hardcoverMatch.removedHc')}</p>
	{#if item.book && item.hc}
		<button type="button" class="btn-secondary btn-sm" disabled={working !== null} onclick={() => act(item, 'relink')}>{t('hardcoverMatch.relink')}</button>
	{/if}
{/snippet}

<div class="space-y-6">
	<div>
		<a href={accountHref('services', 'hardcover')} class="inline-flex items-center gap-1 text-sm mb-3 hover:underline" style="color: var(--text-muted);">
			<ArrowLeft class="w-4 h-4" /> {t('hardcoverMatch.back')}
		</a>
		<div class="flex items-center gap-3">
			<BookMarked class="w-6 h-6" style="color: var(--accent);" />
			<h1 class="text-2xl font-bold" style="color: var(--text-primary);">{t('hardcoverMatch.title')}</h1>
		</div>
		<p class="text-sm mt-2" style="color: var(--text-muted);">{t('hardcoverMatch.intro')}</p>
	</div>

	{#if !data.connected}
		<div class="card p-6 text-sm" style="color: var(--text-secondary);">
			{t('hardcoverMatch.notConnected')}
			<a href={accountHref('services', 'hardcover')} class="underline" style="color: var(--accent);">{t('hardcoverMatch.connectInSettings')}</a>
		</div>
	{:else if loading}
		<div class="flex items-center gap-2 text-sm" style="color: var(--text-muted);"><Loader2 class="w-4 h-4 animate-spin" /> {t('hardcoverMatch.loading')}</div>
	{:else if loadFailed}
		<div class="card p-6 text-sm" style="color: #ef4444;">{t('hardcoverMatch.loadFailed')}</div>
	{:else if items.length === 0}
		<div class="card p-6 text-sm" style="color: var(--text-secondary);">{t('hardcoverMatch.empty')}</div>
	{:else}
		{#if !hardcoverReachable}
			<div class="p-3 rounded-lg flex gap-3" style="background-color: var(--bg-tertiary); border-left: 3px solid #f59e0b;">
				<AlertCircle class="w-4 h-4 flex-shrink-0 mt-0.5" style="color: #f59e0b;" />
				<p class="text-sm" style="color: var(--text-secondary);">{t('hardcoverMatch.hcUnreachable')}</p>
			</div>
		{/if}
		{@render section(t('hardcoverMatch.sectionNotFound'), t('hardcoverMatch.sectionNotFoundHelp'), notFound, notFoundRow)}
		{@render section(t('hardcoverMatch.sectionUnsure'), t('hardcoverMatch.sectionUnsureHelp'), unsure, unsureRow)}
		{@render section(t('hardcoverMatch.sectionOtherCopies'), t('hardcoverMatch.sectionOtherCopiesHelp'), otherCopies, otherCopyRow)}
		{@render section(t('hardcoverMatch.sectionRemoved'), t('hardcoverMatch.sectionRemovedHelp'), removed, removedRow)}
	{/if}
</div>
