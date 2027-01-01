import { describe, it, expect } from 'vitest';
import { formatDate, isCompletedDate, isYearOnly, toCompletedInput } from '#lib/utils/date.ts';

describe('completed date: a year alone or a full date', () => {
	it('accepts a year or a calendar date, nothing in between', () => {
		expect(isCompletedDate('2019')).toBe(true);
		expect(isCompletedDate('2019-03-30')).toBe(true);
		expect(isCompletedDate('2019-03')).toBe(false);
		expect(isCompletedDate('201')).toBe(false);
		expect(isCompletedDate('2019-02-30')).toBe(false);
		expect(isCompletedDate('')).toBe(false);
	});

	it('tells a year-only value apart', () => {
		expect(isYearOnly('2019')).toBe(true);
		expect(isYearOnly(' 2019 ')).toBe(true);
		expect(isYearOnly('2019-01-01')).toBe(false);
		expect(isYearOnly(null)).toBe(false);
	});

	it('keeps a year when a form opens, so saving untouched never invents a day', () => {
		expect(toCompletedInput('2019')).toBe('2019');
		expect(toCompletedInput('2019-03-30')).toBe('2019-03-30');
		expect(toCompletedInput('2019-12-12 00:00:00.000 +00:00')).toBe('2019-12-12');
		expect(toCompletedInput(null)).toBe('');
	});

	it('shows a year as the year', () => {
		expect(formatDate('2019', 'long', 'it')).toBe('2019');
	});
});
