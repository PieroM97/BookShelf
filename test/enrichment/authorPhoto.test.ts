import { describe, it, expect, vi, afterEach } from 'vitest';
import { existsSync, rmSync } from 'fs';
import { join } from 'path';
import { findAuthorPhoto, isWritingOccupation } from '#lib/server/services/authorPhotoService.ts';
import { downloadPhoto, PhotoDownloadError } from '#lib/server/services/photoStore.ts';
import { safeFetch } from '#lib/server/utils/safeFetch.ts';

// Photo downloads go through safeFetch (no global fetch): the real one by default, a canned answer where a test says so
vi.mock('#lib/server/utils/safeFetch.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/server/utils/safeFetch.ts')>();
	return { ...actual, safeFetch: vi.fn(actual.safeFetch) };
});

interface FakePage {
	extract?: string;
	thumbnail?: string;
	disambiguation?: boolean;
}

/**
 * Fake English Wikipedia: pages by exact title; anything else is missing. `redirects` maps a
 * requested title to the page it redirects to (as the API does with redirects=1).
 */
function stubWikipedia(
	pages: Record<string, FakePage>,
	opts: { down?: boolean; apiError?: boolean; redirects?: Record<string, string> } = {}
) {
	const asked: string[] = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(async (input: string | URL) => {
			const url = new URL(String(input));
			if (opts.down) throw new TypeError('fetch failed');
			const requested = url.searchParams.get('titles') ?? '';
			asked.push(requested);
			if (opts.apiError) {
				const error = { error: { code: 'internal_api_error_DBQueryError', info: 'A database query error has occurred.' } };
				return new Response(JSON.stringify(error), { status: 200, headers: { 'Content-Type': 'application/json' } });
			}
			const title = opts.redirects?.[requested] ?? requested;
			const redirects = title !== requested ? { redirects: [{ from: requested, to: title }] } : {};
			const page = pages[title];
			const body = page
				? {
						query: {
							...redirects,
							pages: {
								'42': {
									pageid: 42,
									title,
									extract: page.extract ?? '',
									fullurl: `https://en.wikipedia.org/wiki/${title.replace(/ /g, '_')}`,
									...(page.thumbnail ? { thumbnail: { source: page.thumbnail, width: 400, height: 500 } } : {}),
									...(page.disambiguation ? { pageprops: { disambiguation: '' } } : {})
								}
							}
						}
					}
				: { query: { pages: { '-1': { title, missing: '' } } } };
			return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
		})
	);
	return asked;
}

afterEach(() => {
	vi.unstubAllGlobals();
});

const HUGO_THUMB = 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/e6/Victor_Hugo.jpg/400px-Victor_Hugo.jpg';

describe('isWritingOccupation', () => {
	it('recognises writing occupations as whole words', () => {
		expect(isWritingOccupation('Andy Weir is an American novelist and former software engineer.')).toBe(true);
		expect(isWritingOccupation('He was a comics artist and illustrator.')).toBe(true);
		expect(isWritingOccupation('Harry Kane is an English professional footballer.')).toBe(false);
		expect(isWritingOccupation('He was an authority on Roman law.')).toBe(false);
	});
});

describe('findAuthorPhoto', () => {
	it('takes the photo of the article named after the author', async () => {
		stubWikipedia({
			'Victor Hugo': { extract: 'Victor-Marie Hugo was a French Romantic author, poet, essayist and playwright.', thumbnail: HUGO_THUMB }
		});
		expect(await findAuthorPhoto('Victor Hugo')).toEqual({
			status: 'found',
			value: { imageUrl: HUGO_THUMB, wikipediaUrl: 'https://en.wikipedia.org/wiki/Victor_Hugo' }
		});
	});

	it('passes over a disambiguation page to the "(author)" article', async () => {
		const asked = stubWikipedia({
			'Jane Doe': { extract: 'Jane Doe may refer to:', disambiguation: true },
			'Jane Doe (author)': { extract: 'Jane Doe is a Canadian writer of crime fiction.', thumbnail: 'https://upload.wikimedia.org/jd.jpg' }
		});
		const result = await findAuthorPhoto('Jane Doe');
		expect(result).toEqual({
			status: 'found',
			value: { imageUrl: 'https://upload.wikimedia.org/jd.jpg', wikipediaUrl: 'https://en.wikipedia.org/wiki/Jane_Doe_(author)' }
		});
		expect(asked.slice(0, 2)).toEqual(['Jane Doe', 'Jane Doe (author)']);
	});

	it('takes no photo of a namesake who is not a writer', async () => {
		stubWikipedia({
			'John Smith': { extract: 'John Smith is an English footballer.', thumbnail: 'https://upload.wikimedia.org/js.jpg' }
		});
		expect(await findAuthorPhoto('John Smith')).toEqual({ status: 'no_match' });
	});

	it('reports no match for a writer whose article has no picture', async () => {
		stubWikipedia({ 'Obscure Poet': { extract: 'Obscure Poet was a Welsh poet.' } });
		expect(await findAuthorPhoto('Obscure Poet')).toEqual({ status: 'no_match' });
	});

	it('reports a failure when Wikipedia cannot be reached', async () => {
		stubWikipedia({}, { down: true });
		const result = await findAuthorPhoto('Victor Hugo');
		expect(result.status).toBe('failed');
	});

	it('reports a failure, not "no match", when the API answers HTTP 200 with an error', async () => {
		stubWikipedia({}, { apiError: true });
		const result = await findAuthorPhoto('Victor Hugo');
		expect(result.status).toBe('failed');
	});

	it('refuses a redirect to an article titled differently, such as the book the author is known for', async () => {
		const asked = stubWikipedia(
			{
				'The Martian (Weir novel)': {
					extract: 'The Martian is a 2011 science fiction debut novel written by American author Andy Weir.',
					thumbnail: 'https://upload.wikimedia.org/the-martian-cover.jpg'
				}
			},
			{ redirects: { 'Andy Weir': 'The Martian (Weir novel)' } }
		);
		expect(await findAuthorPhoto('Andy Weir')).toEqual({ status: 'no_match' });
		expect(asked).toContain('Andy Weir (author)');
	});

	it('follows a redirect that only fixes accents or punctuation in the name', async () => {
		const MARQUEZ_THUMB = 'https://upload.wikimedia.org/garcia-marquez.jpg';
		stubWikipedia(
			{
				'Gabriel García Márquez': {
					extract: 'Gabriel José García Márquez was a Colombian novelist, short-story writer, screenwriter, and journalist.',
					thumbnail: MARQUEZ_THUMB
				}
			},
			{ redirects: { 'Gabriel Garcia Marquez': 'Gabriel García Márquez' } }
		);
		const result = await findAuthorPhoto('Gabriel Garcia Marquez');
		expect(result).toEqual({
			status: 'found',
			value: { imageUrl: MARQUEZ_THUMB, wikipediaUrl: 'https://en.wikipedia.org/wiki/Gabriel_García_Márquez' }
		});
	});

	it('does not search for an empty name', async () => {
		const asked = stubWikipedia({});
		expect(await findAuthorPhoto('   ')).toEqual({ status: 'no_match' });
		expect(asked).toEqual([]);
	});
});

describe('downloadPhoto', () => {
	it('refuses an answer that is not an image', async () => {
		vi.mocked(safeFetch).mockResolvedValueOnce({ status: 200, contentType: 'text/html', body: Buffer.from('<html></html>'), url: 'https://example.org/page' });
		await expect(downloadPhoto('https://example.org/page', 'author', 7)).rejects.toBeInstanceOf(PhotoDownloadError);
	});

	it('refuses a URL that is not http(s)', async () => {
		await expect(downloadPhoto('file:///etc/passwd', 'author', 7)).rejects.toBeInstanceOf(PhotoDownloadError);
	});

	it('refuses an address on the local network', async () => {
		await expect(downloadPhoto('http://169.254.169.254/latest/meta-data/', 'author', 7)).rejects.toThrow(/local network/);
	});

	it('stores the image under /photos with the author id in the name', async () => {
		const png = Buffer.from('89504e470d0a1a0a', 'hex');
		const source = 'https://upload.wikimedia.org/x/Victor_Hugo.jpg?utm_source=en.wikipedia.org';
		vi.mocked(safeFetch).mockResolvedValueOnce({ status: 200, contentType: 'image/png', body: png, url: source });
		const path = await downloadPhoto('https://upload.wikimedia.org/x/Victor_Hugo.jpg?utm_source=en.wikipedia.org', 'author', 7);
		const file = join('static', path);
		try {
			expect(path).toMatch(/^\/photos\/author_7_\d+_[0-9a-f]{16}\.jpg$/);
			expect(existsSync(file)).toBe(true);
		} finally {
			rmSync(file, { force: true });
		}
	});
});
