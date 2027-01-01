import { describe, it, expect } from 'vitest';
import { primarySeriesChanged, replacePrimarySeries } from '#lib/utils/bookSeriesEdit.ts';

const saga = { id: 1, bookNum: 2, bookNumEnd: null };
const omnibus = { id: 2, bookNum: 1, bookNumEnd: 3 };
const universe = { id: 3, bookNum: 7, bookNumEnd: null };

describe('replacePrimarySeries', () => {
	it('puts a book in a series when it had none', () => {
		expect(replacePrimarySeries([], { id: 1, bookNum: 4 })).toEqual([{ id: 1, bookNum: 4, bookNumEnd: null }]);
	});

	it('changes the number in the same series', () => {
		expect(replacePrimarySeries([saga, universe], { id: 1, bookNum: 3 })).toEqual([
			{ id: 1, bookNum: 3, bookNumEnd: null },
			universe
		]);
	});

	it('replaces the primary series and keeps the others', () => {
		expect(replacePrimarySeries([saga, universe], { id: 5, bookNum: null })).toEqual([
			{ id: 5, bookNum: null, bookNumEnd: null },
			universe
		]);
	});

	it('moves a series the book is already in to the front instead of listing it twice', () => {
		expect(replacePrimarySeries([saga, universe], { id: 3, bookNum: 8 })).toEqual([{ id: 3, bookNum: 8, bookNumEnd: null }]);
	});

	it('keeps an omnibus range only while series and number stay the same', () => {
		expect(replacePrimarySeries([omnibus], { id: 2, bookNum: 1 })).toEqual([omnibus]);
		expect(replacePrimarySeries([omnibus], { id: 2, bookNum: 2 })).toEqual([{ id: 2, bookNum: 2, bookNumEnd: null }]);
	});

	it('removes the primary series, and the next one becomes primary', () => {
		expect(replacePrimarySeries([saga, universe], null)).toEqual([universe]);
		expect(replacePrimarySeries([], null)).toEqual([]);
	});
});

describe('primarySeriesChanged', () => {
	it('sees no change for the same series and number', () => {
		expect(primarySeriesChanged([saga], { id: 1, bookNum: 2 })).toBe(false);
		expect(primarySeriesChanged([], null)).toBe(false);
	});

	it('sees a new series, a new number or a removal', () => {
		expect(primarySeriesChanged([saga], { id: 3, bookNum: 2 })).toBe(true);
		expect(primarySeriesChanged([saga], { id: 1, bookNum: null })).toBe(true);
		expect(primarySeriesChanged([saga], null)).toBe(true);
		expect(primarySeriesChanged([], { id: 1, bookNum: null })).toBe(true);
	});
});
