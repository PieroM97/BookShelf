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

describe('inlineParts: italic and links', () => {
	it('splits *italic* out of the text', () => {
		expect(inlineParts('a new *Languages* entry')).toEqual([
			{ kind: 'text', value: 'a new ' },
			{ kind: 'italic', value: 'Languages' },
			{ kind: 'text', value: ' entry' }
		]);
	});

	it('leaves a lone or spaced asterisk as text', () => {
		expect(inlineParts('2 * 3 * 4')).toEqual([{ kind: 'text', value: '2 * 3 * 4' }]);
		expect(inlineParts('a*b')).toEqual([{ kind: 'text', value: 'a*b' }]);
	});

	it('keeps bold and italic apart', () => {
		expect(inlineParts('**Profile photo**: *Change photo* picks')).toEqual([
			{ kind: 'bold', value: 'Profile photo' },
			{ kind: 'text', value: ': ' },
			{ kind: 'italic', value: 'Change photo' },
			{ kind: 'text', value: ' picks' }
		]);
	});

	it('turns [text](url) into a link for web and in-app addresses only', () => {
		expect(inlineParts('see [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).')).toEqual([
			{ kind: 'text', value: 'see ' },
			{ kind: 'link', value: 'Keep a Changelog', href: 'https://keepachangelog.com/en/1.0.0/' },
			{ kind: 'text', value: '.' }
		]);
		expect(inlineParts('[Stats](/stats)')).toEqual([{ kind: 'link', value: 'Stats', href: '/stats' }]);
		expect(inlineParts('[x](javascript:alert(1))')).toEqual([{ kind: 'text', value: '[x](javascript:alert(1))' }]);
	});
});
