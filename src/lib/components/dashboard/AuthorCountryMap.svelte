<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import type { AuthorCountries } from '#lib/server/services/libraryOverviewService.ts';
	import type { WorldMapCountry } from '#lib/maps/worldMap.ts';
	import type { StripBook } from '#lib/types/index.ts';
	import StripCover from '#lib/components/book/strips/StripCover.svelte';
	import { X } from '@lucide/svelte';
	import { countryName } from '#lib/utils/countries.ts';
	import { t, tp, currentLocale } from '#lib/i18n/index.ts';

	let { data }: { data: AuthorCountries } = $props();

	const TOP = 5;

	// The shapes (~90 KB) load after the page, in their own chunk
	let map = $state<{ width: number; height: number; countries: WorldMapCountry[] } | null>(null);
	// A chunk from the previous version is gone right after an update: say so instead of loading for ever
	let mapFailed = $state(false);
	onMount(async () => {
		try {
			map = (await import('#lib/maps/worldMap.ts')).WORLD_MAP;
		} catch {
			mapFailed = true;
		}
	});

	const counts = $derived(new Map(data.countries.map((c) => [c.code, c.count])));
	const max = $derived(Math.max(1, ...data.countries.map((c) => c.count)));
	const top = $derived(data.countries.slice(0, TOP));

	/** Accent share: 20% for one book up to 100% for the most, on a log scale */
	function share(count: number): number {
		return max <= 1 ? 100 : Math.round(20 + (80 * Math.log(count)) / Math.log(max));
	}

	function fill(count: number | undefined): string {
		return count ? `color-mix(in srgb, var(--accent) ${share(count)}%, var(--map-empty))` : 'var(--map-empty)';
	}

	let box = $state<HTMLDivElement | null>(null);
	let boxWidth = $state(0);
	let tooltipWidth = $state(0);
	let hover = $state<{ code: string; x: number; y: number } | null>(null);

	// Centred above the pointer, but kept inside the card, which clips
	const tooltipLeft = $derived(hover ? Math.max(0, Math.min(hover.x - tooltipWidth / 2, boxWidth - tooltipWidth)) : 0);

	function point(e: PointerEvent, code: string) {
		if (!box) return;
		const rect = box.getBoundingClientRect();
		hover = { code, x: e.clientX - rect.left, y: e.clientY - rect.top };
	}

	function label(code: string): string {
		return tp('dashboard.mapBooks', counts.get(code) ?? 0, { country: countryName(code, currentLocale()) });
	}

	// The country whose books show under the map, and each country's row once fetched. The panel
	// reads the selected country's entry only, so a late answer for another country never shows
	type Row = { total: number; books: StripBook[] };
	let selected = $state<string | null>(null);
	let rows = $state<Record<string, Row | 'loading' | 'failed'>>({});

	// The selected country is drawn last, so its outline is not hidden under its neighbours
	const drawn = $derived(
		map && selected ? [...map.countries.filter((c) => c.code !== selected), ...map.countries.filter((c) => c.code === selected)] : (map?.countries ?? [])
	);

	// Bumped when the cache is dropped, so an answer to an older request is thrown away
	let generation = 0;

	async function load(code: string) {
		const asked = generation;
		rows[code] = 'loading';
		let row: Row | 'failed';
		try {
			const response = await fetch(`/api/stats/author-countries/${code}`);
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			row = (await response.json()) as Row;
		} catch {
			row = 'failed';
		}
		if (asked === generation) rows[code] = row;
	}

	// The home page reloads its data after a quick edit or new settings: the open country's
	// books are fetched again, and the others when next opened
	let firstData = true;
	$effect(() => {
		void data;
		if (firstData) {
			firstData = false;
			return;
		}
		untrack(() => {
			generation++;
			rows = {};
			if (selected && !counts.has(selected)) selected = null;
			if (selected) void load(selected);
		});
	});

	// Closing with the × puts the keyboard back on the country's name in the list, or on the map
	let root = $state<HTMLDivElement | null>(null);
	const topButtons: Record<string, HTMLButtonElement> = {};

	function close() {
		const code = selected;
		selected = null;
		const button = code ? topButtons[code] : undefined;
		if (button) button.focus();
		else root?.focus();
	}

	function pick(code: string) {
		if (!counts.has(code)) return;
		const row = rows[code];
		// Clicking the open country closes it, unless its books failed to load: then it retries
		if (selected === code && row !== 'failed') {
			selected = null;
			return;
		}
		selected = code;
		if (row === undefined || row === 'failed') void load(code);
	}

	/** The book page's back link returns to this page, as for the home page's book cards */
	function rememberReturn(e: MouseEvent) {
		const link = e.target instanceof Element ? e.target.closest('a[href^="/books/"]') : null;
		const id = link?.getAttribute('href')?.split('/')[2];
		if (id) sessionStorage.setItem(`book-return-${id}`, window.location.pathname + window.location.search);
	}
</script>

<div class="author-map" bind:this={root} tabindex="-1">
	<div class="map-box" bind:this={box} bind:clientWidth={boxWidth} role="presentation" onpointerleave={() => (hover = null)}>
		{#if map}
			<!-- Over the sea: nothing to describe (a country's own handler runs first) -->
			<svg
				viewBox="0 0 {map.width} {map.height}"
				role="img"
				aria-label={t('dashboard.authorsMapLabel')}
				class:dim={selected !== null}
				onpointermove={(e) => {
					if (!(e.target instanceof SVGPathElement)) hover = null;
				}}
			>
				{#each drawn as country (country.code)}
					<!-- The shapes take mouse and touch; the keyboard goes through the country list under the map -->
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<path
						role="presentation"
						d={country.d}
						fill={fill(counts.get(country.code))}
						class:has-books={counts.has(country.code)}
						class:selected={country.code === selected}
						onpointermove={(e) => point(e, country.code)}
						onpointerdown={(e) => point(e, country.code)}
						onclick={() => pick(country.code)}
					/>
				{/each}
			</svg>
		{:else}
			<div class="map-loading" style="aspect-ratio: 1000 / 440;">{t(mapFailed ? 'dashboard.mapFailed' : 'dashboard.mapLoading')}</div>
		{/if}

		{#if hover}
			<div class="map-tooltip" bind:clientWidth={tooltipWidth} style="left: {tooltipLeft}px; top: {hover.y}px;">{label(hover.code)}</div>
		{/if}
	</div>

	<div class="map-footer">
		{#if top.length > 0}
			<ol class="map-top">
				{#each top as country (country.code)}
					<li>
						<button
							type="button"
							bind:this={topButtons[country.code]}
							class:selected={country.code === selected}
							aria-pressed={country.code === selected}
							onclick={() => pick(country.code)}
						>
							<span class="swatch" style="background: {fill(country.count)};"></span>
							<span class="name">{countryName(country.code, currentLocale())}</span>
							<span class="count">{country.count}</span>
						</button>
					</li>
				{/each}
			</ol>
			{#if max > 1}
				<div class="map-legend" aria-hidden="true">
					<span>1</span>
					<span class="ramp"></span>
					<span>{max}</span>
				</div>
			{/if}
		{/if}
	</div>

	{#if data.withoutCountry > 0 || data.pendingAuthors > 0}
		<p class="map-note">
			{#if data.withoutCountry > 0}{tp('dashboard.mapWithoutCountry', data.withoutCountry)}{/if}
			{#if data.withoutCountry > 0 && data.pendingAuthors > 0}<span aria-hidden="true">{' · '}</span>{/if}
			{#if data.pendingAuthors > 0}{tp('dashboard.mapPending', data.pendingAuthors)}{/if}
		</p>
	{/if}

	{#if selected}
		{@const row = rows[selected]}
		{@const name = countryName(selected, currentLocale())}
		<div class="country-panel">
			<div class="panel-head">
				<h3>
					{name}
					<span class="panel-count">· {tp('dashboard.countryBooks', counts.get(selected) ?? 0)}</span>
				</h3>
				<button type="button" class="panel-close" onclick={close} aria-label={t('common.close')} title={t('common.close')}>
					<X class="w-4 h-4" />
				</button>
			</div>
			{#if row === undefined || row === 'loading'}
				<p class="panel-line">{t('dashboard.countryBooksLoading')}</p>
			{:else if row === 'failed'}
				<p class="panel-line">{t('dashboard.countryBooksFailed')}</p>
			{:else}
				<!-- Only remembers where to come back to: the covers are links, the keyboard uses them as such -->
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
				<div class="panel-row" onclick={rememberReturn}>
					{#each row.books as book (book.id)}
						<StripCover href="/books/{book.id}" cover={book.coverImageUrl} title={book.title} subtitle={book.authorName} status={book.status} />
					{/each}
					{#if row.total > row.books.length}
						<a class="more-tile" href="/countries/{selected}" title={t('dashboard.countryBooksAll', { country: name })}>
							<span class="more-cover" aria-hidden="true">⋯</span>
							<span class="more-label">{tp('dashboard.countryBooksMore', row.total - row.books.length)}</span>
						</a>
					{/if}
				</div>
			{/if}
		</div>
	{/if}
</div>

<style>
	.author-map {
		--map-empty: color-mix(in srgb, var(--text-muted) 22%, var(--bg-secondary));
	}

	.map-box {
		position: relative;
	}

	svg {
		display: block;
		width: 100%;
		height: auto;
	}

	path {
		stroke: var(--bg-secondary);
		stroke-width: 0.5;
		transition: filter 0.15s;
	}

	path.has-books {
		cursor: pointer;
		transition:
			filter 0.15s,
			opacity 0.2s;
	}

	path.has-books:hover {
		filter: brightness(1.15);
	}

	/* A country is open: the others with books step back */
	svg.dim path.has-books:not(.selected) {
		opacity: 0.45;
	}

	path.selected {
		stroke: var(--text-primary);
		stroke-width: 1.4;
	}

	.map-loading {
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 0.875rem;
		color: var(--text-muted);
	}

	.map-tooltip {
		position: absolute;
		transform: translateY(calc(-100% - 10px));
		padding: 0.25rem 0.5rem;
		border-radius: 0.375rem;
		font-size: 0.75rem;
		white-space: nowrap;
		pointer-events: none;
		background: var(--bg-primary, var(--bg-secondary));
		color: var(--text-primary);
		border: 1px solid var(--border-color);
		box-shadow: 0 4px 12px rgb(0 0 0 / 0.2);
	}

	.map-footer {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		justify-content: space-between;
		gap: 0.75rem 1.5rem;
		margin-top: 0.75rem;
	}

	.map-top {
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem 1rem;
		font-size: 0.8125rem;
		color: var(--text-secondary, var(--text-primary));
	}

	.map-top button {
		display: flex;
		align-items: center;
		gap: 0.375rem;
		padding: 0.125rem 0.375rem;
		margin: -0.125rem -0.375rem;
		border-radius: 0.375rem;
		transition: background-color 0.15s;
	}

	.map-top button:hover {
		background: var(--bg-tertiary);
	}

	.map-top button.selected {
		background: color-mix(in srgb, var(--accent) 18%, transparent);
		color: var(--text-primary);
	}

	.swatch {
		width: 0.625rem;
		height: 0.625rem;
		border-radius: 2px;
	}

	.count {
		font-weight: 600;
		color: var(--text-primary);
	}

	.map-legend {
		display: flex;
		align-items: center;
		gap: 0.375rem;
		font-size: 0.6875rem;
		color: var(--text-muted);
	}

	.ramp {
		width: 5rem;
		height: 0.375rem;
		border-radius: 9999px;
		background: linear-gradient(
			to right,
			color-mix(in srgb, var(--accent) 20%, var(--map-empty)),
			var(--accent)
		);
	}

	.map-note {
		margin-top: 0.5rem;
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.country-panel {
		margin-top: 0.875rem;
		padding-top: 0.75rem;
		border-top: 1px solid var(--border-color);
	}

	.panel-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		margin-bottom: 0.625rem;
	}

	.panel-head h3 {
		font-size: 0.9375rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.panel-count {
		font-weight: 400;
		font-size: 0.8125rem;
		color: var(--text-muted);
	}

	.panel-close {
		display: grid;
		place-items: center;
		width: 1.75rem;
		height: 1.75rem;
		border-radius: 0.375rem;
		color: var(--text-muted);
	}

	.panel-close:hover {
		background: var(--bg-tertiary);
		color: var(--text-primary);
	}

	.panel-line {
		font-size: 0.8125rem;
		color: var(--text-muted);
	}

	/* As the book page's strips (StripCard) */
	.panel-row {
		display: flex;
		gap: 0.75rem;
		overflow-x: auto;
		padding: 0.25rem 0.25rem 0.375rem;
		scroll-snap-type: x proximity;
		scrollbar-width: thin;
	}

	.more-tile {
		flex: 0 0 auto;
		width: 6.5rem;
		scroll-snap-align: start;
		color: var(--text-muted);
	}

	.more-cover {
		display: grid;
		place-items: center;
		aspect-ratio: 2 / 3;
		border-radius: 0.5rem;
		border: 1px dashed var(--border-color);
		background: var(--bg-tertiary);
		font-size: 1.75rem;
		letter-spacing: 0.1em;
		transition:
			color 0.15s,
			border-color 0.15s;
	}

	.more-tile:hover .more-cover {
		color: var(--accent);
		border-color: var(--accent);
	}

	.more-label {
		display: block;
		margin-top: 0.25rem;
		font-size: 0.75rem;
		font-weight: 500;
	}
</style>
