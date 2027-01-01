<script lang="ts">
	import { BookOpen, Headphones } from '@lucide/svelte';
	import type { BookCardData } from '#lib/types/index.ts';
	import { isPrerelease, formatReleaseDate } from '#lib/utils/date.ts';
	import { t, currentLocale } from '#lib/i18n/index.ts';

	/** One book standing on a BookShelf row: cover at its real proportions, ledge segment, label */
	let {
		book,
		absBaseUrl = '',
		selectable = false,
		selected = false,
		onSelect,
		onClick
	}: {
		book: BookCardData;
		/** Audiobookshelf base URL; empty when the integration is off (no Listen button) */
		absBaseUrl?: string;
		selectable?: boolean;
		selected?: boolean;
		onSelect?: (id: number) => void;
		onClick?: (book: BookCardData) => void;
	} = $props();

	const DEFAULT_RATIO = 2 / 3;

	/** Stable pseudo-random 0..1 from the book id (murmur3 finalizer), so a book keeps its look */
	function unit(id: number, salt: number): number {
		let x = Math.imul(id ^ salt, 0x85ebca6b);
		x ^= x >>> 13;
		x = Math.imul(x, 0xc2b2ae35);
		x ^= x >>> 16;
		return (x >>> 0) / 4294967296;
	}

	let coverUrl = $derived(book.coverImageUrl || book.originalCoverUrl || null);
	let failedUrl = $state<string | null>(null);
	let showImage = $derived(!!coverUrl && failedUrl !== coverUrl);

	// Width / height of the loaded cover; 2:3 until then and for generated covers
	let loadedRatio = $state<number | null>(null);
	let ratio = $derived(showImage && loadedRatio ? loadedRatio : DEFAULT_RATIO);

	// A few percent of height per book, so a row of same-size covers doesn't read as a grid
	let heightFactor = $derived(0.94 + 0.06 * unit(book.id, 0x9e3779b9));
	let hue = $derived(Math.floor(unit(book.id, 0x27d4eb2f) * 360));

	let hasEbook = $derived(book.hasEbook ?? !!book.ebookPath);
	let absListenUrl = $derived(book.absItemId && absBaseUrl ? `${absBaseUrl}/item/${book.absItemId}` : null);
	let prerelease = $derived(isPrerelease(book.releaseDate));

	let accessibleName = $derived(
		[book.title, book.authorName, book.status ? t('shelfBook.status', { name: book.status.name }) : null]
			.filter(Boolean)
			.join(', ')
	);

	function measure(img: HTMLImageElement) {
		if (!img.naturalWidth || !img.naturalHeight) return;
		// Clamp odd scans so nothing turns into a sliver or a slab
		loadedRatio = Math.min(1.5, Math.max(0.5, img.naturalWidth / img.naturalHeight));
	}

	// A cover cached before hydration has already fired load; read it on mount
	function measureIfLoaded(img: HTMLImageElement) {
		if (img.complete) measure(img);
	}

	function handleClick(e: MouseEvent) {
		// Modified clicks keep the browser's own behaviour (new tab, new window) outside select mode
		if (!selectable && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) return;
		e.preventDefault();
		onClick?.(book);
	}
</script>

<li class="shelf-book" class:selected data-book-card={book.id}>
	<div class="cover-area">
		<div class="cover" style="--ar: {ratio}; --v: {heightFactor};">
			<span class="contact-shadow" aria-hidden="true"></span>

			<a
				href="/books/{book.id}"
				class="cover-link"
				aria-label={accessibleName}
				title={book.title}
				onclick={handleClick}
			>
				{#if showImage}
					<img
						data-book-cover
						src={coverUrl}
						alt=""
						loading="lazy"
						{@attach measureIfLoaded}
						onload={(e) => measure(e.currentTarget as HTMLImageElement)}
						onerror={() => (failedUrl = coverUrl)}
					/>
				{:else}
					<span class="generated" data-book-cover style="--hue: {hue};" aria-hidden="true">
						<span class="generated-title">{book.title}</span>
						{#if book.authorName}
							<span class="generated-author">{book.authorName}</span>
						{/if}
					</span>
				{/if}

				<span class="spine" aria-hidden="true"></span>

				{#if prerelease}
					<span class="prerelease" title={t('shelfBook.releases', { date: formatReleaseDate(book.releaseDate, currentLocale()) })}>{t('shelfBook.prerelease')}</span>
				{/if}

				{#if book.status}
					<span
						class="ribbon"
						class:beside-band={prerelease}
						style="--ribbon: {book.status.color || '#6c757d'};"
						title={book.status.name}
						aria-hidden="true"
					></span>
				{/if}
			</a>

			{#if selectable}
				<input
					type="checkbox"
					class="select-box"
					checked={selected}
					onchange={() => onSelect?.(book.id)}
					aria-label={t('shelfBook.select', { title: book.title })}
				/>
			{/if}

			{#if hasEbook || absListenUrl}
				<div class="badges">
					{#if hasEbook}
						<a
							href="/reader/{book.id}"
							data-sveltekit-reload
							class="badge"
							style="background-color: #3b82f6;"
							title={t('shelfBook.readEbook')}
							aria-label={t('shelfBook.read', { title: book.title })}
						>
							<BookOpen class="w-3.5 h-3.5" />
						</a>
					{/if}
					{#if absListenUrl}
						<a
							href={absListenUrl}
							target="_blank"
							rel="noopener noreferrer"
							class="badge"
							style="background-color: #8b5cf6;"
							title={t('shelfBook.listenOnAbs')}
							aria-label={t('shelfBook.listenTo', { title: book.title })}
						>
							<Headphones class="w-3.5 h-3.5" />
						</a>
					{/if}
				</div>
			{/if}
		</div>
	</div>

	<div class="shelf-ledge"></div>

	<!-- Same destination as the cover; kept out of the tab order and the accessibility tree -->
	<a href="/books/{book.id}" class="label" tabindex="-1" aria-hidden="true" onclick={handleClick}>
		<span class="label-title">{book.title}</span>
		{#if book.authorName}
			<span class="label-author">{book.authorName}</span>
		{/if}
	</a>
</li>

<style>
	.shelf-book {
		flex: 1 0 var(--shelf-cell);
		min-width: 0;
		display: flex;
		flex-direction: column;
	}

	.cover-area {
		height: var(--shelf-h);
		display: flex;
		align-items: flex-end;
		justify-content: center;
		padding: 0 9px;
	}

	.cover {
		position: relative;
		aspect-ratio: var(--ar);
		width: min(100%, calc(var(--shelf-h) * var(--ar) * var(--v)));
		transition: transform 0.2s ease;
	}

	.shelf-book:hover .cover,
	.shelf-book:focus-within .cover {
		transform: translateY(-4px);
	}

	.shelf-book.selected .cover {
		transform: translateY(-6px);
	}

	.contact-shadow {
		position: absolute;
		left: -4%;
		right: -4%;
		bottom: -5px;
		height: 10px;
		background: radial-gradient(ellipse at center, var(--shadow-color) 0%, transparent 70%);
		transition: opacity 0.2s ease;
	}

	.shelf-book:hover .contact-shadow,
	.shelf-book:focus-within .contact-shadow,
	.shelf-book.selected .contact-shadow {
		opacity: 0.6;
	}

	.cover-link {
		position: relative;
		display: block;
		width: 100%;
		height: 100%;
		border-radius: 2px 4px 4px 2px;
		box-shadow:
			0 1px 2px var(--shadow-color),
			0 8px 16px -8px var(--shadow-color);
	}

	.cover-link:focus-visible,
	.shelf-book.selected .cover-link {
		outline: 2px solid var(--accent);
		outline-offset: 3px;
	}

	.cover-link img,
	.generated {
		display: block;
		width: 100%;
		height: 100%;
		border-radius: inherit;
	}

	.cover-link img {
		object-fit: cover;
		background-color: var(--bg-tertiary);
	}

	/* Plain cloth-like cover for books without an image: a muted colour fixed per book */
	.generated {
		position: relative;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 6px;
		padding: 14% 12%;
		overflow: hidden;
		text-align: center;
		color: hsl(var(--hue) 35% 94%);
		background-color: hsl(var(--hue) 32% 36%);
	}

	.generated::after {
		content: '';
		position: absolute;
		inset: 6px;
		border: 1px solid hsl(var(--hue) 35% 94% / 0.35);
		border-radius: 1px;
	}

	.generated-title {
		font-family: Georgia, 'Times New Roman', serif;
		font-size: 13px;
		line-height: 1.25;
		display: -webkit-box;
		-webkit-line-clamp: 4;
		line-clamp: 4;
		-webkit-box-orient: vertical;
		overflow: hidden;
		overflow-wrap: anywhere;
	}

	.generated-author {
		font-size: 10px;
		opacity: 0.75;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	/* Light catching the spine side, with a shallow hinge line */
	.spine {
		position: absolute;
		top: 0;
		bottom: 0;
		left: 0;
		width: 9%;
		border-radius: 2px 0 0 2px;
		background: linear-gradient(to right, rgb(255 255 255 / 0.22), rgb(255 255 255 / 0) 70%);
		box-shadow: inset -1px 0 0 rgb(0 0 0 / 0.14);
		pointer-events: none;
	}

	.prerelease {
		position: absolute;
		top: 0;
		left: 0;
		right: 0;
		height: 16px;
		display: flex;
		align-items: center;
		/* Starts after the spine so the ribbon, moved to the corner, never covers the words */
		justify-content: flex-start;
		padding-left: 11%;
		font-size: 9px;
		font-weight: 600;
		letter-spacing: 0.02em;
		text-transform: uppercase;
		white-space: nowrap;
		background-color: #ffc107;
		color: #212529;
		border-radius: 2px 4px 0 0;
	}

	/* Bookmark ribbon in the status colour, hanging from the top edge */
	.ribbon {
		position: absolute;
		top: -6px;
		right: 14%;
		width: 10px;
		height: 28px;
		background-color: var(--ribbon);
		clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 80%, 0 100%);
	}

	.ribbon.beside-band {
		right: 5%;
	}

	.select-box {
		position: absolute;
		top: 6px;
		left: 6px;
		width: 20px;
		height: 20px;
		border-radius: 4px;
		accent-color: var(--accent);
		cursor: pointer;
	}

	.badges {
		position: absolute;
		left: 6px;
		bottom: 6px;
		display: flex;
		gap: 4px;
	}

	.badge {
		display: flex;
		align-items: center;
		padding: 4px;
		border-radius: 6px;
		color: #fff;
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.3);
		transition: transform 0.15s ease;
	}

	.badge:hover {
		transform: scale(1.06);
	}

	.badge:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 1px;
	}

	.label {
		display: flex;
		flex-direction: column;
		gap: 1px;
		min-width: 0;
		padding: 8px 6px 0;
		text-align: center;
		text-decoration: none;
	}

	.label-title,
	.label-author {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.label-title {
		font-size: 12px;
		font-weight: 500;
		line-height: 1.3;
		color: var(--text-primary);
	}

	.label-author {
		font-size: 11px;
		line-height: 1.3;
		color: var(--text-muted);
	}

	.label:hover .label-title {
		text-decoration: underline;
	}

	@media (prefers-reduced-motion: reduce) {
		.cover,
		.contact-shadow,
		.badge {
			transition: none;
		}
	}
</style>
