import { describe, it, expect, beforeAll } from 'vitest';
import { externalLink } from '#lib/utils/externalLink.ts';
import { createAuthor, updateAuthor } from '#lib/server/services/authorService.ts';
import { createNarrator, updateNarrator } from '#lib/server/services/narratorService.ts';

describe('externalLink', () => {
	it('keeps http and https addresses', () => {
		expect(externalLink('https://example.com/about')).toBe('https://example.com/about');
		expect(externalLink('  http://example.com ')).toBe('http://example.com/');
	});

	it('adds https:// to a bare host', () => {
		expect(externalLink('example.com/about?x=1')).toBe('https://example.com/about?x=1');
		expect(externalLink('www.author-site.co.uk')).toBe('https://www.author-site.co.uk/');
	});

	it('refuses anything that could run script or is not a web address', () => {
		for (const bad of [
			'javascript:alert(1)',
			' JaVaScRiPt:alert(1)',
			'java\tscript:alert(1)',
			'data:text/html,<script>alert(1)</script>',
			'vbscript:msgbox(1)',
			'mailto:someone@example.com',
			'/relative/path',
			'//evil.example',
			'not a link',
			'',
			null,
			undefined
		]) {
			expect(externalLink(bad)).toBeNull();
		}
	});
});

describe('saving author and narrator links', () => {
	let authorId: number;
	let narratorId: number;

	beforeAll(async () => {
		authorId = (await createAuthor({ name: 'Link Test Author', website: 'javascript:alert(1)', wikipediaUrl: 'en.wikipedia.org/wiki/X' })).id;
		narratorId = (await createNarrator({ name: 'Link Test Narrator', website: 'data:text/html,x' })).id;
	});

	it('stores only safe links on create', async () => {
		const author = await updateAuthor(authorId, {});
		expect(author?.website).toBeNull();
		expect(author?.wikipediaUrl).toBe('https://en.wikipedia.org/wiki/X');
	});

	it('stores only safe links on update', async () => {
		expect((await updateAuthor(authorId, { website: 'javascript:void(0)' }))?.website).toBeNull();
		expect((await updateAuthor(authorId, { website: 'author.example' }))?.website).toBe('https://author.example/');
		expect((await updateNarrator(narratorId, { website: 'javascript:alert(1)' }))?.website).toBeNull();
		expect((await updateNarrator(narratorId, { website: 'https://narrator.example' }))?.website).toBe('https://narrator.example/');
	});
});
