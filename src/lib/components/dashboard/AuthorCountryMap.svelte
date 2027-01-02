<script lang="ts">
	import { onMount } from 'svelte';
	import type { AuthorCountries } from '#lib/server/services/libraryOverviewService.ts';
	import type { WorldMapCountry } from '#lib/maps/worldMap.ts';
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
</script>

<div class="author-map">
	<div class="map-box" bind:this={box} bind:clientWidth={boxWidth} role="presentation" onpointerleave={() => (hover = null)}>
		{#if map}
			<!-- Over the sea: nothing to describe (a country's own handler runs first) -->
			<svg
				viewBox="0 0 {map.width} {map.height}"
				role="img"
				aria-label={t('dashboard.authorsMapHint')}
				onpointermove={(e) => {
					if (!(e.target instanceof SVGPathElement)) hover = null;
				}}
			>
				{#each map.countries as country (country.code)}
					<path
						role="presentation"
						d={country.d}
						fill={fill(counts.get(country.code))}
						class:has-books={counts.has(country.code)}
						onpointermove={(e) => point(e, country.code)}
						onpointerdown={(e) => point(e, country.code)}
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
						<span class="swatch" style="background: {fill(country.count)};"></span>
						<span class="name">{countryName(country.code, currentLocale())}</span>
						<span class="count">{country.count}</span>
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

	path.has-books:hover {
		filter: brightness(1.15);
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

	.map-top li {
		display: flex;
		align-items: center;
		gap: 0.375rem;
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
</style>
