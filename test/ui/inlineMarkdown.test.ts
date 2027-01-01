import { describe, it, expect } from 'vitest';
import { inlineParts } from '#lib/utils/inlineMarkdown.ts';

describe('inlineParts', () => {
	it('splits bold and code out of the text', () => {
		expect(inlineParts('Set goals under **Stats → Goals** in `goals.md`.')).toEqual([
			{ kind: 'text', value: 'Set goals under ' },
			{ kind: 'bold', value: 'Stats → Goals' },
			{ kind: 'text', value: ' in ' },
			{ kind: 'code', value: 'goals.md' },
			{ kind: 'text', value: '.' }
		]);
	});

	it('keeps plain text, unmatched markers and markup as text', () => {
		expect(inlineParts('plain')).toEqual([{ kind: 'text', value: 'plain' }]);
		expect(inlineParts('a ** b ` c')).toEqual([{ kind: 'text', value: 'a ** b ` c' }]);
		expect(inlineParts('<img src=x onerror=alert(1)>')).toEqual([{ kind: 'text', value: '<img src=x onerror=alert(1)>' }]);
	});
});
