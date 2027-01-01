<script lang="ts">
	import { FileText, Headphones } from '@lucide/svelte';
	import DynamicIcon from '#lib/components/ui/DynamicIcon.svelte';
	import StarRating from '#lib/components/ui/StarRating.svelte';
	import type { Snippet } from 'svelte';
	import type { BookCardData } from '#lib/types/index.ts';
	import type { QuickEditField } from '#lib/utils/bookQuickEdit.ts';
	import { isPrerelease, formatReleaseDate } from '#lib/utils/date.ts';
	import { t, currentLocale } from '#lib/i18n/index.ts';

	let {
		book,
		selected = false,
		selectable = false,
		showStatus = true,
		showTags = true,
		showAuthor = true,
		showSeries = true,
		absBaseUrl = '',
		statuses = [],
		formats = [],
		genres = [],
		canEditCatalog = false,
		onSelect,
		onClick,
		onQuickEdit
	}: {
		book: BookCardData;
		selected?: boolean;
		selectable?: boolean;
		showStatus?: boolean;
		showTags?: boolean;
		showAuthor?: boolean;
		showSeries?: boolean;
		/** Audiobookshelf base URL; empty when the integration is off (no Listen link) */
		absBaseUrl?: string;
		/** Choices for the inline status, format and genre menus; a menu shows only with its list */
		statuses?: SelectOption[];
		formats?: SelectOption[];
		genres?: SelectOption[];
		/** The viewer may change this book's shared catalog fields (format, genre) */
		canEditCatalog?: boolean;
		onSelect?: (id: number) => void;
		onClick?: (book: BookCardData) => void;
		/** Saves one field in place; without it the row is read-only. Resolves once the data reloaded. */
		onQuickEdit?: (bookId: number, field: QuickEditField, value: number | null) => Promise<void>;
	} = $props();

	type SelectOption = { id: number; name: string };
	type SelectField = 'statusId' | 'formatId' | 'genreId';

	// Inline edits are off in select mode, where a click toggles the selection
	let editable = $derived(!!onQuickEdit && !selectable);
	let canEditStatus = $derived(editable && statuses.length > 0);
	let canEditFormat = $derived(editable && canEditCatalog && formats.length > 0);
	let canEditGenre = $derived(editable && canEditCatalog && genres.length > 0);
	let savingField = $state<SelectField | null>(null);

	function fieldValue(field: SelectField): number | null {
		if (field === 'statusId') return book.status?.id ?? null;
		if (field === 'formatId') return book.format?.id ?? null;
		return book.genre?.id ?? null;
	}

	async function handleSelect(e: Event & { currentTarget: HTMLSelectElement }, field: SelectField) {
		const select = e.currentTarget;
		const value = select.value ? Number(select.value) : null;
		savingField = field;
		try {
			await onQuickEdit?.(book.id, field, value);
		} finally {
			savingField = null;
			// After a failed save the menu goes back to the stored value
			select.value = String(fieldValue(field) ?? '');
		}
	}

	// Cards that never carry the server file path say whether there is an ebook through hasEbook
	let hasEbook = $derived(book.hasEbook ?? !!book.ebookPath);

	// The whole row opens the book for the mouse; the title button is the way in for the keyboard and
	// screen readers, and its click (Enter, Space) bubbles up here
	function handleClick(e: MouseEvent) {
		// The checkbox, links, menus and stars do their own thing
		if ((e.target as HTMLElement).closest('input, select, a, [data-row-control]')) {
			return;
		}
		onClick?.(book);
	}

	function handleCheckbox(e: Event) {
		e.stopPropagation();
		onSelect?.(book.id);
	}

	// Get first 3 tags for display in list view
	let displayTags = $derived((book.tags || []).slice(0, 3));

	let absListenUrl = $derived(book.absItemId && absBaseUrl ? `${absBaseUrl}/item/${book.absItemId}` : null);

	let prerelease = $derived(isPrerelease(book.releaseDate));
</script>

{#snippet statusBadge()}
	{#if book.status}
		<div
			class="status-badge"
			style="background-color: {book.status.color || '#6c757d'}"
		>
			{#if book.status.icon}
				<DynamicIcon icon={book.status.icon} size={11} />
			{/if}
			<span>{book.status.name}</span>
		</div>
	{:else}
		<span class="empty-cell">—</span>
	{/if}
{/snippet}

{#snippet formatBadge()}
	{#if book.format}
		<span class="format-badge">{book.format.name}</span>
	{:else}
		<span class="empty-cell">—</span>
	{/if}
{/snippet}

{#snippet genreText()}
	{#if book.genre}
		<span class="genre-text">{book.genre.name}</span>
	{:else}
		<span class="empty-cell">—</span>
	{/if}
{/snippet}

{#snippet inlineSelect(field: SelectField, label: string, options: SelectOption[], display: Snippet)}
	<span class="inline-edit" class:saving={savingField === field} data-row-control>
		{@render display()}
		<select
			aria-label={label}
			title={label}
			value={fieldValue(field) ?? ''}
			disabled={savingField !== null}
			onchange={(e) => handleSelect(e, field)}
		>
			<option value="">{t('bookRow.noValue')}</option>
			{#each options as option (option.id)}
				<option value={option.id}>{option.name}</option>
			{/each}
		</select>
	</span>
{/snippet}

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
	data-book-card={book.id}
	class="book-row"
	class:selected
	onclick={handleClick}
>
	<!-- Checkbox Column -->
	{#if selectable}
		<div class="col col-checkbox">
			<input
				type="checkbox"
				checked={selected}
				onchange={handleCheckbox}
				onclick={(e) => e.stopPropagation()}
				class="row-checkbox"
			/>
		</div>
	{/if}

	<!-- Cover + Title Column -->
	<div class="col col-title">
		<div class="cover-thumb">
			<img
				data-book-cover
				src={book.coverImageUrl || book.originalCoverUrl || '/placeholder.png'}
				alt={book.title}
				loading="lazy"
				onerror={(e) => { (e.currentTarget as HTMLImageElement).onerror = null; (e.currentTarget as HTMLImageElement).src = '/placeholder.png'; }}
			/>
			{#if hasEbook}
				<div class="ebook-indicator" title={t('bookRow.hasEbook')}>
					<FileText class="w-2 h-2" />
				</div>
			{/if}
		</div>
		<div class="title-info">
			<!-- The title truncates alone; fixed-width chips sit on line 2, before the truncating author -->
			<h3 class="book-title"><button type="button" class="row-open">{book.title}</button></h3>
			{#if (showAuthor && book.authorName) || prerelease || absListenUrl}
				<div class="meta-line">
					{#if prerelease}
						<span class="prerelease-chip" title={t('bookRow.releases', { date: formatReleaseDate(book.releaseDate, currentLocale()) })}>{t('bookRow.prerelease')}</span>
					{/if}
					{#if absListenUrl}
						<a
							href={absListenUrl}
							target="_blank"
							rel="noopener noreferrer"
							class="listen-link"
							title={t('bookRow.listenOnAbs')}
							aria-label={t('bookRow.listenOnAbs')}
							onclick={(e) => e.stopPropagation()}
						>
							<Headphones class="w-3 h-3" />
						</a>
					{/if}
					{#if showAuthor && book.authorName}
						<span class="book-author">{book.authorName}</span>
					{/if}
				</div>
			{/if}
		</div>
	</div>

	<!-- Series Column -->
	{#if showSeries}
		<div class="col col-series">
			{#if book.seriesName}
				<span class="series-name">{book.seriesName}</span>
				{#if book.bookNum != null}
					<span class="book-num">#{book.bookNum}</span>
				{/if}
			{:else}
				<span class="empty-cell">—</span>
			{/if}
		</div>
	{/if}

	<!-- Status Column -->
	{#if showStatus}
		<div class="col col-status">
			{#if canEditStatus}
				{@render inlineSelect('statusId', t('bookRow.changeStatus'), statuses, statusBadge)}
			{:else}
				{@render statusBadge()}
			{/if}
		</div>
	{/if}

	<!-- Format Column -->
	<div class="col col-format">
		{#if canEditFormat}
			{@render inlineSelect('formatId', t('bookRow.changeFormat'), formats, formatBadge)}
		{:else}
			{@render formatBadge()}
		{/if}
	</div>

	<!-- Rating Column: the viewer's own rating, in half stars -->
	<div class="col col-rating">
		{#if editable}
			<StarRating value={book.rating} size={14} onChange={(rating) => onQuickEdit?.(book.id, 'rating', rating)} />
		{:else if book.rating}
			<StarRating value={book.rating} size={14} readonly />
		{:else}
			<span class="empty-cell">—</span>
		{/if}
	</div>

	<!-- Genre Column -->
	<div class="col col-genre">
		{#if canEditGenre}
			{@render inlineSelect('genreId', t('bookRow.changeGenre'), genres, genreText)}
		{:else}
			{@render genreText()}
		{/if}
	</div>

	<!-- Tags Column -->
	{#if showTags}
		<div class="col col-tags">
			{#if displayTags.length > 0}
				<div class="tags-container">
					{#each displayTags as tag}
						<a
							href="/books?tag={tag.id}"
							class="tag-badge hover:brightness-110 transition-all"
							style="background-color: {tag.color || '#6c757d'}20; border-color: {tag.color || '#6c757d'}40; color: {tag.color || '#6c757d'}"
							title={tag.name}
							onclick={(e) => e.stopPropagation()}
						>
							{tag.name}
						</a>
					{/each}
					{#if (book.tags?.length || 0) > 3}
						<span class="tag-more">+{(book.tags?.length || 0) - 3}</span>
					{/if}
				</div>
			{:else}
				<span class="empty-cell">—</span>
			{/if}
		</div>
	{/if}
</div>

<style>
	.book-row {
		display: grid;
		grid-template-columns:
			minmax(200px, 2fr)  /* Title */
			minmax(100px, 1fr)  /* Series */
			90px               /* Status */
			80px               /* Format */
			80px               /* Rating */
			80px               /* Genre */
			minmax(100px, 1fr); /* Tags */
		align-items: center;
		gap: 0.5rem;
		width: 100%;
		padding: 0.625rem 1rem;
		text-align: left;
		background-color: transparent;
		border: none;
		cursor: pointer;
		transition: background-color 0.15s;
	}

	/* Adjust grid for checkbox */
	.book-row:has(.col-checkbox) {
		grid-template-columns:
			28px               /* Checkbox */
			minmax(180px, 2fr) /* Title */
			minmax(100px, 1fr) /* Series */
			90px               /* Status */
			80px               /* Format */
			80px               /* Rating */
			80px               /* Genre */
			minmax(100px, 1fr); /* Tags */
	}

	.book-row:hover {
		background-color: var(--bg-hover);
	}

	.row-open {
		display: block;
		max-width: 100%;
		padding: 0;
		border: 0;
		background: none;
		font: inherit;
		color: inherit;
		text-align: left;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		cursor: pointer;
	}

	.row-open:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
		border-radius: 2px;
	}

	.book-row.selected {
		background-color: var(--accent-muted, rgba(59, 130, 246, 0.1));
	}

	.col {
		display: flex;
		align-items: center;
		min-width: 0;
	}

	.col-checkbox {
		justify-content: center;
	}

	.row-checkbox {
		width: 1rem;
		height: 1rem;
		border-radius: 0.25rem;
		accent-color: var(--accent);
		cursor: pointer;
	}

	/* Title Column */
	.col-title {
		gap: 0.625rem;
	}

	.cover-thumb {
		position: relative;
		width: 2rem;
		height: 2.75rem;
		border-radius: 0.25rem;
		overflow: hidden;
		flex-shrink: 0;
		background-color: var(--bg-tertiary);
	}

	.cover-thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}


	.ebook-indicator {
		position: absolute;
		bottom: 1px;
		left: 1px;
		padding: 2px;
		border-radius: 50%;
		background-color: var(--accent);
		color: white;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.title-info {
		display: flex;
		flex-direction: column;
		min-width: 0;
		gap: 0.125rem;
	}

	.book-title {
		font-weight: 500;
		font-size: 0.875rem;
		color: var(--text-primary);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		margin: 0;
		line-height: 1.25;
	}

	.meta-line {
		display: flex;
		align-items: center;
		gap: 0.375rem;
		min-width: 0;
	}

	.listen-link {
		display: inline-flex;
		align-items: center;
		flex-shrink: 0;
		padding: 0.125rem 0.25rem;
		border-radius: 0.25rem;
		color: white;
		background-color: #8b5cf6;
		white-space: nowrap;
	}

	.listen-link:hover {
		filter: brightness(1.1);
	}

	.prerelease-chip {
		display: inline-flex;
		align-items: center;
		flex-shrink: 0;
		padding: 0.0625rem 0.375rem;
		border-radius: 0.25rem;
		font-size: 0.65rem;
		font-weight: 600;
		color: #212529;
		background-color: #ffc107;
		white-space: nowrap;
	}

	.book-author {
		min-width: 0;
		font-size: 0.75rem;
		color: var(--text-muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	/* Series Column */
	.col-series {
		flex-direction: column;
		align-items: flex-start;
		gap: 0;
	}

	.series-name {
		font-size: 0.8rem;
		color: var(--text-secondary);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 100%;
	}

	.book-num {
		font-size: 0.7rem;
		font-weight: 600;
		color: var(--accent);
	}

	/* Status Column */
	.col-status {
		justify-content: flex-start;
	}

	.status-badge {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.1875rem 0.5rem;
		border-radius: 0.25rem;
		font-size: 0.7rem;
		font-weight: 500;
		color: white;
		white-space: nowrap;
	}

	/* Format Column */
	.col-format {
		justify-content: flex-start;
	}

	.format-badge {
		display: inline-block;
		padding: 0.125rem 0.375rem;
		border-radius: 0.25rem;
		font-size: 0.7rem;
		font-weight: 500;
		color: var(--text-secondary);
		background-color: var(--bg-tertiary);
		white-space: nowrap;
	}

	/* Rating Column */
	.col-rating {
		justify-content: flex-start;
	}

	/* Inline menus: an invisible native select over the badge opens the choices */
	.inline-edit {
		position: relative;
		display: inline-flex;
		align-items: center;
		max-width: 100%;
		min-width: 1.5rem;
		min-height: 1.25rem;
		border-radius: 0.25rem;
		cursor: pointer;
	}

	.inline-edit:hover,
	.inline-edit:has(select:focus-visible) {
		box-shadow: 0 0 0 1px var(--border-color);
	}

	.inline-edit:has(select:focus-visible) {
		outline: 2px solid var(--accent);
		outline-offset: 1px;
	}

	.inline-edit.saving {
		opacity: 0.6;
	}

	.inline-edit select {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		opacity: 0;
		cursor: pointer;
		/* 16px keeps iOS from zooming in when the menu opens */
		font-size: 16px;
	}


	/* Genre Column */
	.col-genre {
		justify-content: flex-start;
	}

	.genre-text {
		font-size: 0.75rem;
		color: var(--text-muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	/* Tags Column */
	.col-tags {
		justify-content: flex-start;
	}

	.tags-container {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		flex-wrap: nowrap;
		overflow: hidden;
	}

	.tag-badge {
		display: inline-block;
		padding: 0.0625rem 0.375rem;
		border-radius: 0.25rem;
		font-size: 0.65rem;
		font-weight: 500;
		white-space: nowrap;
		border: 1px solid;
	}

	.tag-more {
		font-size: 0.65rem;
		color: var(--text-muted);
		flex-shrink: 0;
	}

	.empty-cell {
		color: var(--text-muted);
		opacity: 0.5;
		font-size: 0.8rem;
	}

	/* Responsive: Hide less important columns on smaller screens */
	@media (max-width: 1200px) {
		.book-row {
			grid-template-columns:
				minmax(200px, 2fr)
				minmax(100px, 1fr)
				90px
				80px
				80px
				80px;
		}

		.book-row:has(.col-checkbox) {
			grid-template-columns:
				28px
				minmax(180px, 2fr)
				minmax(100px, 1fr)
				90px
				80px
				80px
				80px;
		}

		.col-tags {
			display: none;
		}
	}

	@media (max-width: 900px) {
		.book-row {
			grid-template-columns:
				minmax(180px, 2fr)
				minmax(80px, 1fr)
				85px
				80px;
		}

		.book-row:has(.col-checkbox) {
			grid-template-columns:
				28px
				minmax(160px, 2fr)
				minmax(80px, 1fr)
				85px
				80px;
		}

		.col-format,
		.col-genre {
			display: none;
		}
	}

	@media (max-width: 640px) {
		.book-row {
			grid-template-columns:
				minmax(150px, 1fr)
				80px;
		}

		.book-row:has(.col-checkbox) {
			grid-template-columns:
				28px
				minmax(130px, 1fr)
				80px;
		}

		.col-series,
		.col-rating {
			display: none;
		}

		.cover-thumb {
			width: 1.75rem;
			height: 2.5rem;
		}
	}
</style>
