import { describe, it, expect } from 'vitest';
import { isReleaseDate, toReleaseInput, padReleaseDate, formatDate, parseReleaseDateInput, toLocalDate } from '#lib/utils/date.ts';

describe('isReleaseDate', () => {
	it('accepts a year, a year-month and a full calendar date', () => {
		expect(isReleaseDate('1862')).toBe(true);
		expect(isReleaseDate('1862-03')).toBe(true);
		expect(isReleaseDate('1862-03-30')).toBe(true);
	});

	it('rejects impossible months and days, and free text', () => {
		expect(isReleaseDate('1862-13')).toBe(false);
		expect(isReleaseDate('1862-00')).toBe(false);
		expect(isReleaseDate('1862-02-30')).toBe(false);
		expect(isReleaseDate('March 1862')).toBe(false);
		expect(isReleaseDate('')).toBe(false);
	});
});

describe('toReleaseInput', () => {
	it('keeps partial dates', () => {
		expect(toReleaseInput('1862')).toBe('1862');
		expect(toReleaseInput('1862-03')).toBe('1862-03');
		expect(toReleaseInput('2021-05-04')).toBe('2021-05-04');
	});

	it('turns nothing into an empty field and a legacy UTC-midnight value into its day', () => {
		expect(toReleaseInput(null)).toBe('');
		expect(toReleaseInput(undefined)).toBe('');
		expect(toReleaseInput('2023-12-12 00:00:00.000 +00:00')).toBe('2023-12-12');
	});
});

describe('padReleaseDate', () => {
	it('completes a partial date to the first day for consumers that need a full date', () => {
		expect(padReleaseDate('1862')).toBe('1862-01-01');
		expect(padReleaseDate('1862-03')).toBe('1862-03-01');
		expect(padReleaseDate('2021-05-04')).toBe('2021-05-04');
	});
});

describe('formatDate with partial dates', () => {
	it('shows only what is known', () => {
		expect(formatDate('1862')).toBe('1862');
		expect(formatDate('1862-03')).toBe('March 1862');
		expect(formatDate('2021-05-04')).toBe('May 4, 2021');
	});
});

describe('parseReleaseDateInput', () => {
	it('stores a valid value trimmed, nothing as null, and refuses the rest', () => {
		expect(parseReleaseDateInput(' 1862 ')).toBe('1862');
		expect(parseReleaseDateInput('2023-12-12 00:00:00.000 +00:00')).toBe('2023-12-12');
		expect(parseReleaseDateInput('')).toBeNull();
		expect(parseReleaseDateInput(null)).toBeNull();
		expect(parseReleaseDateInput('March 1862')).toBe(false);
		expect(parseReleaseDateInput(1862)).toBe(false);
	});
});

describe('toLocalDate with partial dates', () => {
	it('reads a year or year-month as its first local day, even west of UTC', () => {
		const saved = process.env.TZ;
		process.env.TZ = 'America/New_York';
		try {
			const year = toLocalDate('1862');
			expect([year.getFullYear(), year.getMonth(), year.getDate()]).toEqual([1862, 0, 1]);
			const month = toLocalDate('1862-03');
			expect([month.getFullYear(), month.getMonth(), month.getDate()]).toEqual([1862, 2, 1]);
		} finally {
			if (saved === undefined) delete process.env.TZ;
			else process.env.TZ = saved;
		}
	});
});
