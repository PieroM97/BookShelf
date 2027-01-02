import { describe, it, expect } from 'vitest';
import { normalizeCountryCode, countryName, countryOptions, isCurrentCountryCode } from '#lib/utils/countries.ts';

describe('normalizeCountryCode', () => {
	it('upper-cases a trimmed two-letter code', () => {
		expect(normalizeCountryCode(' fr ')).toBe('FR');
	});

	it('rejects withdrawn and alias codes', () => {
		expect(normalizeCountryCode('SU')).toBeNull();
		expect(normalizeCountryCode('yu')).toBeNull();
		expect(normalizeCountryCode('FX')).toBeNull();
		expect(normalizeCountryCode('UK')).toBeNull();
	});

	it('rejects anything that is not two letters', () => {
		expect(normalizeCountryCode('FRA')).toBeNull();
		expect(normalizeCountryCode('')).toBeNull();
		expect(normalizeCountryCode('F1')).toBeNull();
		expect(normalizeCountryCode(null)).toBeNull();
		expect(normalizeCountryCode(12)).toBeNull();
	});
});

describe('isCurrentCountryCode', () => {
	it('accepts the codes of countries today', () => {
		for (const code of ['FR', 'GB', 'RU', 'RS', 'XK', 'TW', 'HK', 'KG']) expect(isCurrentCountryCode(code)).toBe(true);
	});

	it('refuses withdrawn codes and aliases', () => {
		for (const code of ['SU', 'YU', 'DD', 'CS', 'FX', 'UK', 'ZR', 'BU']) expect(isCurrentCountryCode(code)).toBe(false);
	});
});

describe('countryName', () => {
	it('names the country in the given language', () => {
		expect(countryName('IT', 'it')).toBe('Italia');
		expect(countryName('FR', 'en')).toBe('France');
	});
});

describe('countryOptions', () => {
	it('lists real countries by name, never a bare code', () => {
		const options = countryOptions('en');
		expect(options).toContainEqual({ code: 'FR', name: 'France' });
		expect(options.some((o) => o.name === o.code)).toBe(false);
		expect(new Set(options.map((o) => o.name)).size).toBe(options.length);
		expect(options.map((o) => o.code)).not.toContain('FX');
		const names = options.map((o) => o.name);
		expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')));
	});
});
