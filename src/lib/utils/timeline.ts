/**
 * Zoom maths for the home page's publication timeline. A domain is a range of years (end
 * exclusive, fractional while zooming); the bar size follows the visible span: centuries,
 * decades, then single years.
 */

export type TimelineLevel = 'century' | 'decade' | 'year';

export const LEVEL_UNIT: Record<TimelineLevel, number> = { century: 100, decade: 10, year: 1 };

/** Narrowest view, in years */
export const MIN_SPAN = 12;

export interface Domain {
	start: number;
	end: number;
}

export interface YearCount {
	year: number;
	count: number;
	titles: string[];
}

export interface TimelineBin {
	start: number;
	end: number;
	count: number;
	titles: string[];
}

const TITLES_PER_BIN = 3;

export function levelForSpan(span: number): TimelineLevel {
	if (span > 250) return 'century';
	if (span > 30) return 'decade';
	return 'year';
}

/**
 * The whole library: first to last year, padded to the unit the view opens on, at least MIN_SPAN
 * wide. Padding can widen the span into the next level (1776–2025 → 1770–2030, 260 years: centuries),
 * so it is padded again until the level holds and no opening bar is cut at an edge.
 */
export function fullExtent(minYear: number, maxYear: number): Domain {
	let start = minYear;
	let end = maxYear + 1;
	for (let i = 0; i < 3; i++) {
		const unit = LEVEL_UNIT[levelForSpan(end - start)];
		const padded = { start: Math.floor(start / unit) * unit, end: Math.ceil(end / unit) * unit };
		if (padded.start === start && padded.end === end) break;
		start = padded.start;
		end = padded.end;
	}
	if (end - start >= MIN_SPAN) return { start, end };
	const widened = Math.floor((start + end) / 2 - MIN_SPAN / 2);
	return { start: widened, end: widened + MIN_SPAN };
}

/** Shifts a domain inside the extent, keeping its span (the extent's when wider) */
export function clampDomain(d: Domain, extent: Domain): Domain {
	const span = Math.min(d.end - d.start, extent.end - extent.start);
	const start = Math.min(Math.max(d.start, extent.start), extent.end - span);
	return { start, end: start + span };
}

/** Scales the span by factor (< 1 zooms in) around the anchor year, which keeps its place on screen */
export function zoomDomain(d: Domain, factor: number, anchor: number, extent: Domain): Domain {
	const span = d.end - d.start;
	const next = Math.min(Math.max(span * factor, MIN_SPAN), extent.end - extent.start);
	const start = anchor - ((anchor - d.start) / span) * next;
	return clampDomain({ start, end: start + next }, extent);
}

export function panDomain(d: Domain, deltaYears: number, extent: Domain): Domain {
	return clampDomain({ start: d.start + deltaYears, end: d.end + deltaYears }, extent);
}

/** The bars for a view: every bin of its level that overlaps it, empty ones included */
export function binsFor(years: YearCount[], d: Domain): TimelineBin[] {
	const unit = LEVEL_UNIT[levelForSpan(d.end - d.start)];
	const bins: TimelineBin[] = [];
	for (let start = Math.floor(d.start / unit) * unit; start < d.end; start += unit) {
		bins.push({ start, end: start + unit, count: 0, titles: [] });
	}
	if (bins.length === 0) return bins;
	const first = bins[0].start;
	for (const y of years) {
		const bin = bins[Math.floor((y.year - first) / unit)];
		if (!bin || y.year < first) continue;
		bin.count += y.count;
		for (const title of y.titles) if (bin.titles.length < TITLES_PER_BIN) bin.titles.push(title);
	}
	return bins;
}
