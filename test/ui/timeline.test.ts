import { describe, it, expect } from 'vitest';
import { levelForSpan, fullExtent, zoomDomain, panDomain, clampDomain, binsFor, MIN_SPAN } from '#lib/utils/timeline.ts';

describe('levelForSpan', () => {
	it('shows centuries, then decades, then years as the span narrows', () => {
		expect(levelForSpan(300)).toBe('century');
		expect(levelForSpan(251)).toBe('century');
		expect(levelForSpan(250)).toBe('decade');
		expect(levelForSpan(100)).toBe('decade');
		expect(levelForSpan(31)).toBe('decade');
		expect(levelForSpan(30)).toBe('year');
	});
});

describe('fullExtent', () => {
	it('pads a long span to whole centuries', () => {
		expect(fullExtent(1500, 2024)).toEqual({ start: 1500, end: 2100 });
	});

	it('pads a shorter span to whole decades', () => {
		expect(fullExtent(1862, 2024)).toEqual({ start: 1860, end: 2030 });
	});

	it('pads again when padding moves the span to centuries', () => {
		expect(fullExtent(1776, 2025)).toEqual({ start: 1700, end: 2100 });
	});

	it('is never narrower than the smallest span', () => {
		const extent = fullExtent(2001, 2001);
		expect(extent.end - extent.start).toBe(MIN_SPAN);
		expect(extent.start).toBeLessThanOrEqual(2001);
		expect(extent.end).toBeGreaterThan(2001);
	});
});

describe('zoomDomain', () => {
	const extent = { start: 1500, end: 2100 };

	it('keeps the anchor year in place', () => {
		expect(zoomDomain(extent, 0.5, 1800, extent)).toEqual({ start: 1650, end: 1950 });
	});

	it('never zooms in past the smallest span', () => {
		const d = zoomDomain({ start: 1900, end: 1920 }, 0.1, 1910, extent);
		expect(d.end - d.start).toBe(MIN_SPAN);
	});

	it('never zooms out past the full extent', () => {
		expect(zoomDomain({ start: 1600, end: 1900 }, 4, 1700, extent)).toEqual(extent);
	});
});

describe('panDomain and clampDomain', () => {
	const extent = { start: 1500, end: 2100 };

	it('moves by the given years', () => {
		expect(panDomain({ start: 1700, end: 1800 }, 50, extent)).toEqual({ start: 1750, end: 1850 });
	});

	it('stops at the edges, keeping the span', () => {
		expect(panDomain({ start: 1950, end: 2050 }, 200, extent)).toEqual({ start: 2000, end: 2100 });
		expect(clampDomain({ start: 1450, end: 1550 }, extent)).toEqual({ start: 1500, end: 1600 });
	});
});

describe('binsFor', () => {
	const years = [
		{ year: 1851, count: 2, titles: ['A', 'B'] },
		{ year: 1855, count: 2, titles: ['C', 'D'] },
		{ year: 1872, count: 1, titles: ['E'] }
	];

	it('groups the visible years into bins of the level, empty bins included', () => {
		expect(binsFor(years, { start: 1850, end: 1890 })).toEqual([
			{ start: 1850, end: 1860, count: 4, titles: ['A', 'B', 'C'] },
			{ start: 1860, end: 1870, count: 0, titles: [] },
			{ start: 1870, end: 1880, count: 1, titles: ['E'] },
			{ start: 1880, end: 1890, count: 0, titles: [] }
		]);
	});

	it('uses single years when zoomed in', () => {
		const bins = binsFor(years, { start: 1850, end: 1862 });
		expect(bins).toHaveLength(12);
		expect(bins[1]).toEqual({ start: 1851, end: 1852, count: 2, titles: ['A', 'B'] });
	});
});
