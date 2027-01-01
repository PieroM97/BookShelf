import { describe, it, expect } from 'vitest';
import { nextRating, ratingAtPointer, starFill, stepRating } from '#lib/utils/rating.ts';

describe('starFill', () => {
	it('fills whole stars up to the rating', () => {
		expect([1, 2, 3, 4, 5].map((s) => starFill(3, s))).toEqual(['full', 'full', 'full', 'empty', 'empty']);
	});

	it('half-fills the star a .5 rating ends in', () => {
		expect([1, 2, 3, 4, 5].map((s) => starFill(3.5, s))).toEqual(['full', 'full', 'full', 'half', 'empty']);
		expect(starFill(0.5, 1)).toBe('half');
	});

	it('rounds other values to the nearest half', () => {
		expect(starFill(3.74, 4)).toBe('half');
		expect(starFill(3.76, 4)).toBe('full');
		expect(starFill(3.2, 4)).toBe('empty');
	});

	it('leaves every star empty without a rating', () => {
		expect(starFill(null, 1)).toBe('empty');
		expect(starFill(undefined, 1)).toBe('empty');
		expect(starFill(0, 1)).toBe('empty');
	});
});

describe('ratingAtPointer', () => {
	it('gives a half star on the left half of a star', () => {
		expect(ratingAtPointer(4, 2, 14)).toBe(3.5);
		expect(ratingAtPointer(1, 0, 14)).toBe(0.5);
	});

	it('gives the whole star on its right half', () => {
		expect(ratingAtPointer(4, 7, 14)).toBe(4);
		expect(ratingAtPointer(4, 14, 14)).toBe(4);
	});

	it('treats a zero-width star as whole', () => {
		expect(ratingAtPointer(2, 0, 0)).toBe(2);
	});
});

describe('nextRating', () => {
	it('picks the new rating', () => {
		expect(nextRating(3, 4.5)).toBe(4.5);
		expect(nextRating(null, 2)).toBe(2);
	});

	it('clears the rating when the current one is picked again', () => {
		expect(nextRating(3.5, 3.5)).toBeNull();
	});
});

describe('stepRating', () => {
	it('moves by half a star', () => {
		expect(stepRating(3, 1)).toBe(3.5);
		expect(stepRating(3, -1)).toBe(2.5);
		expect(stepRating(null, 1)).toBe(0.5);
	});

	it('stays between 0 and 5', () => {
		expect(stepRating(5, 1)).toBe(5);
		expect(stepRating(0, -1)).toBe(0);
		expect(stepRating(0.5, -1)).toBe(0);
	});
});
