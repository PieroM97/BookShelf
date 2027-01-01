import { describe, it, expect } from 'vitest';
import { fitWithin } from '#lib/utils/barcodeDecoder.ts';

describe('fitWithin', () => {
	it('shrinks a large phone photo to the longest side given, keeping its shape', () => {
		expect(fitWithin(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 });
		expect(fitWithin(3024, 4032, 2000)).toEqual({ width: 1500, height: 2000 });
	});

	it('leaves a photo that already fits as it is', () => {
		expect(fitWithin(1600, 1200, 2000)).toEqual({ width: 1600, height: 1200 });
		expect(fitWithin(2000, 1000, 2000)).toEqual({ width: 2000, height: 1000 });
	});
});
