import { describe, it, expect } from 'vitest';
import { WORLD_MAP } from '#lib/maps/worldMap.ts';

describe('WORLD_MAP', () => {
	const codes = WORLD_MAP.countries.map((c) => c.code);

	it('has the countries whose Natural Earth code is missing or special', () => {
		for (const code of ['FR', 'NO', 'XK', 'IT', 'US', 'RU', 'CY', 'SO']) expect(codes).toContain(code);
	});

	it('leaves Antarctica out', () => {
		expect(codes).not.toContain('AQ');
	});

	it('keys every country once by an upper-case ISO code, with a path', () => {
		expect(new Set(codes).size).toBe(codes.length);
		for (const c of WORLD_MAP.countries) {
			expect(c.code).toMatch(/^[A-Z]{2}$/);
			expect(c.d).toMatch(/^M[\d.]+ [\d.]+l/);
		}
	});
});
