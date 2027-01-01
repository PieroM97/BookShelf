<script lang="ts">
	import { ExternalLink, Link2, Plus, EyeOff, RotateCcw, Loader2 } from '@lucide/svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Candidate {
		bookId: number;
		title: string;
		author: string | null;
		formatName: string | null;
		tier: string;
		linkedTo: string | null;
	}

	interface AttentionItem {
		id: number;
		absItemId: string;
		kind: string;
		status: string;
		itemTitle: string | null;
		itemAuthor: string | null;
		itemNarrator: string | null;
		itemAsin: string | null;
		itemIsbn: string | null;
		tier: string | null;
		candidates: Candidate[];
		resolution: string | null;
		resolvedBookId: number | null;
		updatedAt: string;
	}

	interface Props {
		item: AttentionItem;
		absBaseUrl: string | null;
		busy: boolean;
		onAction: (id: number, body: Record<string, unknown>) => void;
	}

	let { item, absBaseUrl, busy, onAction }: Props = $props();

	const kindLabel: Record<string, string> = $derived({
		ambiguous_match: t('absAttention.kind.ambiguousMatch'),
		duplicate_link: t('absAttention.kind.duplicateLink'),
		deleted_book: t('absAttention.kind.deletedBook')
	});
	const tierLabel: Record<string, string> = $derived({
		asin: 'ASIN',
		isbn: 'ISBN',
		title: t('absAttention.tier.title'),
		core: t('absAttention.tier.core'),
		base: t('absAttention.tier.base')
	});
	const resolutionLabel: Record<string, string> = $derived({
		linked: t('absAttention.resolution.linked'),
		created: t('absAttention.resolution.created'),
		ignored: t('absAttention.resolution.ignored'),
		kept: t('absAttention.resolution.kept'),
		auto: t('absAttention.resolution.auto')
	});
</script>

<div class="p-4 space-y-3">
	<div class="flex items-start justify-between gap-4 flex-wrap">
		<div class="min-w-0">
			<p class="text-xs font-medium uppercase tracking-wide" style="color: #f59e0b;">
				{kindLabel[item.kind] ?? item.kind}{#if item.tier} · {t('absAttention.matchedBy', { tier: tierLabel[item.tier] ?? item.tier })}{/if}
			</p>
			<p class="font-medium" style="color: var(--text-primary);">{item.itemTitle || t('absAttention.untitled')}</p>
			<p class="text-sm" style="color: var(--text-muted);">
				{item.itemAuthor || t('absLinkModal.unknownAuthor')}{#if item.itemNarrator} · {t('absAttention.narratedBy', { name: item.itemNarrator })}{/if}{#if item.itemAsin} · ASIN {item.itemAsin}{/if}{#if item.itemIsbn} · ISBN {item.itemIsbn}{/if}
			</p>
			<p class="text-xs font-mono mt-0.5" style="color: var(--text-muted);">
				{item.absItemId}
				{#if absBaseUrl}
					<a href="{absBaseUrl}/item/{item.absItemId}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 ml-2 font-sans underline" style="color: var(--accent);">
						{t('absItem.openInAbs')} <ExternalLink class="w-3 h-3" />
					</a>
				{/if}
			</p>
		</div>
		<div class="flex gap-2 flex-shrink-0">
			{#if busy}
				<Loader2 class="w-4 h-4 animate-spin" style="color: var(--text-muted);" />
			{/if}
			{#if item.status === 'open' && item.kind === 'ambiguous_match'}
				<button type="button" class="btn-secondary text-xs px-3 py-1 flex items-center gap-1" disabled={busy} onclick={() => onAction(item.id, { action: 'create' })}>
					<Plus class="w-3.5 h-3.5" /> {t('absAttention.createNew')}
				</button>
			{/if}
			{#if item.status === 'open'}
				<button type="button" class="btn-secondary text-xs px-3 py-1 flex items-center gap-1" disabled={busy} onclick={() => onAction(item.id, { action: 'ignore' })}>
					<EyeOff class="w-3.5 h-3.5" /> {t('absAttention.ignore')}
				</button>
			{:else if item.status === 'ignored'}
				<button type="button" class="btn-secondary text-xs px-3 py-1 flex items-center gap-1" disabled={busy} onclick={() => onAction(item.id, { action: 'reopen' })}>
					<RotateCcw class="w-3.5 h-3.5" /> {item.kind === 'deleted_book' ? t('absAttention.allowAgain') : t('absAttention.reopen')}
				</button>
			{:else}
				<span class="text-xs" style="color: var(--text-muted);">
					{resolutionLabel[item.resolution ?? ''] ?? item.resolution}{#if item.resolvedBookId} · <a href="/books/{item.resolvedBookId}" class="underline">{t('absAttention.bookNumber', { id: item.resolvedBookId })}</a>{/if}
				</span>
			{/if}
		</div>
	</div>

	{#if item.candidates.length > 0}
		<div class="rounded-lg divide-y" style="background: var(--bg-tertiary); border-color: var(--border-color);">
			{#each item.candidates as c (c.bookId)}
				<div class="px-3 py-2 flex items-center gap-3">
					<div class="flex-1 min-w-0">
						<a href="/books/{c.bookId}" class="text-sm font-medium hover:underline truncate block" style="color: var(--text-primary);">{c.title}</a>
						<p class="text-xs truncate" style="color: var(--text-muted);">
							{c.author || t('absLinkModal.unknownAuthor')} · {c.formatName || t('absAttention.noFormat')} · #{c.bookId}{#if c.linkedTo && item.kind !== 'duplicate_link'} · {t('absAttention.linkedElsewhere')}{/if}
						</p>
					</div>
					{#if item.status === 'open' && item.kind === 'ambiguous_match'}
						<button type="button" class="btn-accent text-xs px-3 py-1 flex items-center gap-1" disabled={busy} onclick={() => onAction(item.id, { action: 'link', bookId: c.bookId })}>
							<Link2 class="w-3.5 h-3.5" /> {t('absAttention.linkTo')}
						</button>
					{:else if item.status === 'open' && item.kind === 'duplicate_link'}
						<button type="button" class="btn-accent text-xs px-3 py-1" disabled={busy} onclick={() => onAction(item.id, { action: 'keep', bookId: c.bookId })}>
							{t('absAttention.keep')}
						</button>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</div>
