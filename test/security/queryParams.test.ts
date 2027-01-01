import { describe, it, expect } from 'vitest';
import { intParam, limitParam, pageParam, MAX_PAGE_SIZE } from '#lib/server/utils/queryParams.ts';

const u = (q: string) => new URL(`http://x/api/books?${q}`);

describe('list query numbers', () => {
	it('caps the page size', () => {
		expect(limitParam(u('limit=1000000'), 24)).toBe(MAX_PAGE_SIZE);
		expect(limitParam(u('limit=48'), 24)).toBe(48);
		expect(limitParam(u('limit=80'), 10, 50)).toBe(50);
	});

	it('falls back on missing or garbage values and never goes below 1', () => {
		expect(limitParam(u(''), 24)).toBe(24);
		expect(limitParam(u('limit=abc'), 24)).toBe(24);
		expect(limitParam(u('limit=0'), 24)).toBe(1);
		expect(pageParam(u('page=-5'))).toBe(1);
		expect(pageParam(u('page=3'))).toBe(3);
		expect(intParam(u('n=7.9'), 'n', 1)).toBe(7);
	});
});
