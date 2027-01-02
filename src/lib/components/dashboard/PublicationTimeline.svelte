<script lang="ts">
	import { ZoomIn, ZoomOut, Maximize2 } from '@lucide/svelte';
	import type { PublicationYears } from '#lib/server/services/libraryOverviewService.ts';
	import {
		binsFor,
		clampDomain,
		fullExtent,
		levelForSpan,
		panDomain,
		zoomDomain,
		LEVEL_UNIT,
		MIN_SPAN,
		type Domain,
		type TimelineBin
	} from '#lib/utils/timeline.ts';
	import { t, tp } from '#lib/i18n/index.ts';

	let { data }: { data: PublicationYears } = $props();

	const CHART_HEIGHT = 170;
	const AXIS_HEIGHT = 22;
	const TOP_PAD = 16;
	const MIN_LABEL_PX = 38;
	const ANIMATION_MS = 300;

	const extent = $derived(fullExtent(data.years[0]?.year ?? 0, data.years.at(-1)?.year ?? 0));
	// Follows the library's extent (set again when the data changes); the gestures below move it
	let domain = $derived<Domain>(extent);
	let width = $state(0);

	const span = $derived(domain.end - domain.start);
	const level = $derived(levelForSpan(span));
	const bins = $derived(binsFor(data.years, domain));
	const maxCount = $derived(Math.max(1, ...bins.map((b) => b.count)));
	const zoomedIn = $derived(span < extent.end - extent.start - 1e-6);

	const levelLabel = $derived(
		level === 'century' ? t('dashboard.timelineCenturies') : level === 'decade' ? t('dashboard.timelineDecades') : t('dashboard.timelineYears')
	);

	const x = (year: number) => ((year - domain.start) / span) * width;
	const yearAt = (px: number) => domain.start + (px / Math.max(width, 1)) * span;
	const barHeight = (count: number) => (count / maxCount) * (CHART_HEIGHT - TOP_PAD);

	// Axis labels: every bin when there is room, else every k-th one counted from year 0, so labels do not jump while panning
	const labelEvery = $derived.by(() => {
		const binPx = (LEVEL_UNIT[level] / span) * width;
		return binPx <= 0 ? 1 : Math.max(1, Math.ceil(MIN_LABEL_PX / binPx));
	});
	const showLabel = (bin: TimelineBin) => Math.round(bin.start / LEVEL_UNIT[level]) % labelEvery === 0;

	function period(bin: TimelineBin): string {
		return bin.end - bin.start === 1 ? String(bin.start) : `${bin.start}–${bin.end - 1}`;
	}

	// ---------- Animated moves (click on a bar, buttons) ----------

	let frame = 0;
	$effect(() => () => cancelAnimationFrame(frame));
	function animateTo(target: Domain) {
		cancelAnimationFrame(frame);
		const from = { ...domain };
		const to = clampDomain(target, extent);
		const started = performance.now();
		const step = (now: number) => {
			const p = Math.min(1, (now - started) / ANIMATION_MS);
			const e = 1 - Math.pow(1 - p, 3);
			domain = { start: from.start + (to.start - from.start) * e, end: from.end + (to.end - from.end) * e };
			if (p < 1) frame = requestAnimationFrame(step);
		};
		frame = requestAnimationFrame(step);
	}

	function zoomBy(factor: number) {
		const centre = (domain.start + domain.end) / 2;
		animateTo(zoomDomain(domain, factor, centre, extent));
	}

	function zoomInto(bin: TimelineBin) {
		if (level === 'year' || bin.count === 0) return;
		let target = { start: bin.start, end: bin.end };
		if (bin.end - bin.start < MIN_SPAN) {
			const mid = (bin.start + bin.end) / 2;
			target = { start: mid - MIN_SPAN / 2, end: mid + MIN_SPAN / 2 };
		}
		animateTo(target);
	}

	// ---------- Gestures: drag to pan, pinch and Ctrl/⌘ + wheel to zoom ----------

	let svg = $state<SVGSVGElement | null>(null);
	const pointers = new Map<number, number>();
	let gesture: { domain: Domain; x: number; distance: number; anchor: number } | null = null;
	let dragged = false;

	function localX(clientX: number): number {
		return clientX - (svg?.getBoundingClientRect().left ?? 0);
	}

	function beginGesture() {
		const xs = [...pointers.values()];
		const mid = xs.reduce((a, b) => a + b, 0) / xs.length;
		gesture = { domain: { ...domain }, x: mid, distance: xs.length > 1 ? Math.abs(xs[0] - xs[1]) : 0, anchor: yearAt(mid) };
	}

	function onPointerDown(e: PointerEvent) {
		if (e.pointerType === 'mouse' && e.button !== 0) return;
		cancelAnimationFrame(frame);
		pointers.set(e.pointerId, localX(e.clientX));
		if (pointers.size === 1) dragged = false;
		beginGesture();
	}

	function onPointerMove(e: PointerEvent) {
		// Over a gap or an empty bin: nothing to describe (a bar's own handler runs first)
		if (!(e.target instanceof SVGRectElement)) hover = null;
		if (!pointers.has(e.pointerId) || !gesture) return;
		// Released outside the chart before the drag began (no capture yet): the up never came here
		if (e.buttons === 0) return onPointerUp(e);
		pointers.set(e.pointerId, localX(e.clientX));
		const xs = [...pointers.values()];
		if (xs.length > 1 && gesture.distance > 0) {
			const distance = Math.abs(xs[0] - xs[1]);
			if (distance > 0) {
				dragged = true;
				domain = zoomDomain(gesture.domain, gesture.distance / distance, gesture.anchor, extent);
			}
			return;
		}
		const dx = xs[0] - gesture.x;
		if (!dragged && Math.abs(dx) < 4) return;
		if (!dragged) svg?.setPointerCapture(e.pointerId);
		dragged = true;
		hover = null;
		const spanNow = gesture.domain.end - gesture.domain.start;
		domain = panDomain(gesture.domain, -(dx / Math.max(width, 1)) * spanNow, extent);
	}

	function onPointerUp(e: PointerEvent) {
		pointers.delete(e.pointerId);
		if (pointers.size > 0) beginGesture();
		else gesture = null;
	}

	function onBarClick(bin: TimelineBin) {
		if (dragged) return;
		zoomInto(bin);
	}

	// Plain wheel scrolls the page; Ctrl/⌘ + wheel (and a trackpad pinch, which browsers send as one) zooms
	$effect(() => {
		if (!svg) return;
		const el = svg;
		const onWheel = (e: WheelEvent) => {
			if (!e.ctrlKey && !e.metaKey) return;
			e.preventDefault();
			cancelAnimationFrame(frame);
			const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
			// One mouse-wheel notch (~100) zooms by ×0.6; trackpad pinches send small deltas and zoom smoothly
			domain = zoomDomain(domain, Math.exp(delta * 0.005), yearAt(localX(e.clientX)), extent);
		};
		el.addEventListener('wheel', onWheel, { passive: false });
		return () => el.removeEventListener('wheel', onWheel);
	});

	// ---------- Tooltip ----------

	let hover = $state<{ bin: TimelineBin; x: number } | null>(null);
	let tooltipWidth = $state(0);

	// Beside the pointer, never over the bar it describes, and inside the card (which clips)
	const tooltipLeft = $derived.by(() => {
		if (!hover) return 0;
		const right = hover.x + 12;
		const left = right + tooltipWidth <= width ? right : hover.x - 12 - tooltipWidth;
		return Math.max(0, Math.min(left, width - tooltipWidth));
	});

	// A zoom or a pan moves the bars: the tooltip would describe a bin no longer there
	$effect(() => {
		void domain;
		hover = null;
	});

	function onBarHover(e: PointerEvent, bin: TimelineBin) {
		if (gesture && dragged) return;
		hover = bin.count > 0 ? { bin, x: localX(e.clientX) } : null;
	}

	// Touch has no hover: a tap on a bar shows it (at year level; above, the tap also zooms in)
	function onBarPointerDown(e: PointerEvent, bin: TimelineBin) {
		if (e.pointerType !== 'mouse') onBarHover(e, bin);
	}
</script>

<div class="timeline">
	<div class="toolbar">
		<div class="where">
			<span class="level">{levelLabel}</span>
			<span class="range">{Math.round(domain.start)}–{Math.round(domain.end) - 1}</span>
		</div>
		<div class="buttons">
			<button type="button" onclick={() => zoomBy(0.5)} disabled={span <= MIN_SPAN + 1e-6} title={t('dashboard.timelineZoomIn')} aria-label={t('dashboard.timelineZoomIn')}>
				<ZoomIn class="w-4 h-4" />
			</button>
			<button type="button" onclick={() => zoomBy(2)} disabled={!zoomedIn} title={t('dashboard.timelineZoomOut')} aria-label={t('dashboard.timelineZoomOut')}>
				<ZoomOut class="w-4 h-4" />
			</button>
			<button type="button" onclick={() => animateTo(extent)} disabled={!zoomedIn} title={t('dashboard.timelineReset')} aria-label={t('dashboard.timelineReset')}>
				<Maximize2 class="w-4 h-4" />
			</button>
		</div>
	</div>

	<div class="chart" bind:clientWidth={width} role="presentation" onpointerleave={() => (hover = null)}>
		{#if width > 0}
			<svg
				bind:this={svg}
				width={width}
				height={CHART_HEIGHT + AXIS_HEIGHT}
				class:zoomed={zoomedIn}
				role="img"
				aria-label={t('dashboard.timelineChart', { from: Math.round(domain.start), to: Math.round(domain.end) - 1 })}
				onpointerdown={onPointerDown}
				onpointermove={onPointerMove}
				onpointerup={onPointerUp}
				onpointercancel={onPointerUp}
			>
				<line class="baseline" x1="0" x2={width} y1={CHART_HEIGHT} y2={CHART_HEIGHT} />
				{#each bins as bin (bin.start)}
					{@const left = x(bin.start)}
					{@const binWidth = x(bin.end) - left}
					{@const gap = Math.min(4, binWidth * 0.15)}
					{@const h = barHeight(bin.count)}
					{#if bin.count > 0}
						<!-- svelte-ignore a11y_click_events_have_key_events -->
						<rect
							class="bar"
							class:clickable={level !== 'year'}
							class:active={hover?.bin.start === bin.start}
							x={left + gap / 2}
							y={CHART_HEIGHT - h}
							width={Math.max(1, binWidth - gap)}
							height={h}
							rx="2"
							role="presentation"
							onpointermove={(e) => onBarHover(e, bin)}
							onpointerdown={(e) => onBarPointerDown(e, bin)}
							onclick={() => onBarClick(bin)}
						/>
						{#if binWidth >= 18}
							<text class="count" x={left + binWidth / 2} y={CHART_HEIGHT - h - 4}>{bin.count}</text>
						{/if}
					{/if}
					{#if showLabel(bin)}
						<text class="tick" x={left + binWidth / 2} y={CHART_HEIGHT + 15}>{bin.start}</text>
					{/if}
				{/each}
			</svg>
		{/if}

		{#if hover}
			<div class="tooltip" bind:clientWidth={tooltipWidth} style="left: {tooltipLeft}px;">
				<div class="tooltip-head">
					<span>{period(hover.bin)}</span>
					<span class="tooltip-count">{tp('dashboard.timelineBooks', hover.bin.count)}</span>
				</div>
				<ul>
					{#each hover.bin.titles as title}
						<li>{title}</li>
					{/each}
				</ul>
				{#if hover.bin.count > hover.bin.titles.length}
					<div class="tooltip-more">{tp('dashboard.timelineMore', hover.bin.count - hover.bin.titles.length)}</div>
				{/if}
			</div>
		{/if}
	</div>

	<p class="note">
		{t('dashboard.timelineHelp')}{#if data.withoutYear > 0}<span aria-hidden="true">{' · '}</span>{tp('dashboard.timelineWithoutYear', data.withoutYear)}{/if}
	</p>
</div>

<style>
	.toolbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 0.5rem;
	}

	.where {
		display: flex;
		align-items: baseline;
		gap: 0.5rem;
	}

	.level {
		font-size: 0.6875rem;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		padding: 0.125rem 0.5rem;
		border-radius: 9999px;
		color: var(--accent);
		background: color-mix(in srgb, var(--accent) 14%, transparent);
	}

	.range {
		font-size: 0.8125rem;
		font-variant-numeric: tabular-nums;
		color: var(--text-muted);
	}

	.buttons {
		display: flex;
		gap: 0.25rem;
	}

	.buttons button {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 1.75rem;
		height: 1.75rem;
		border-radius: 0.375rem;
		color: var(--text-secondary, var(--text-primary));
		background: var(--bg-tertiary);
		transition: opacity 0.15s;
	}

	.buttons button:hover:not(:disabled) {
		color: var(--accent);
	}

	.buttons button:disabled {
		opacity: 0.35;
		cursor: default;
	}

	.chart {
		position: relative;
		user-select: none;
	}

	svg {
		display: block;
		overflow: hidden;
		touch-action: pan-y;
	}

	svg.zoomed {
		cursor: grab;
	}

	svg.zoomed:active {
		cursor: grabbing;
	}

	.baseline {
		stroke: var(--border-color);
		stroke-width: 1;
	}

	.bar {
		fill: var(--accent);
		opacity: 0.85;
		transition: opacity 0.15s;
	}

	.bar.clickable {
		cursor: zoom-in;
	}

	.bar.active,
	.bar:hover {
		opacity: 1;
	}

	.count {
		font-size: 10px;
		text-anchor: middle;
		fill: var(--text-muted);
		pointer-events: none;
	}

	.tick {
		font-size: 11px;
		text-anchor: middle;
		fill: var(--text-muted);
		font-variant-numeric: tabular-nums;
		pointer-events: none;
	}

	.tooltip {
		position: absolute;
		top: 0;
		min-width: 9rem;
		max-width: 16rem;
		padding: 0.5rem 0.625rem;
		border-radius: 0.5rem;
		font-size: 0.75rem;
		pointer-events: none;
		background: var(--bg-primary, var(--bg-secondary));
		color: var(--text-primary);
		border: 1px solid var(--border-color);
		box-shadow: 0 4px 12px rgb(0 0 0 / 0.2);
		z-index: 1;
	}

	.tooltip-head {
		display: flex;
		justify-content: space-between;
		gap: 0.75rem;
		font-weight: 600;
		margin-bottom: 0.25rem;
	}

	.tooltip-count {
		color: var(--accent);
	}

	.tooltip ul {
		color: var(--text-secondary, var(--text-primary));
	}

	.tooltip li {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.tooltip-more {
		margin-top: 0.125rem;
		color: var(--text-muted);
	}

	.note {
		margin-top: 0.5rem;
		font-size: 0.75rem;
		color: var(--text-muted);
	}
</style>
