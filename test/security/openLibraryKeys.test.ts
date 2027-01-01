import { describe, it, expect, vi, afterEach } from 'vitest';
import { OpenLibraryProvider } from '#lib/server/services/metadataProviders/openLibraryProvider.ts';

afterEach(() => vi.restoreAllMocks());

describe('Open Library details', () => {
	it('never sends a request for a key that is not an Open Library key', async () => {
		const fetchSpy = vi.spyOn(globalThis, 'fetch');
		const provider = new OpenLibraryProvider();
		for (const key of ['@evil.example/x', '.evil.example/works/OL1W', '/works/OL1W/../../x', 'http://evil.example/', '/works/OL1W?x=1']) {
			expect(await provider.fetchDetails(key)).toBeNull();
		}
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('asks openlibrary.org for a real work key', async () => {
		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 404 }));
		await new OpenLibraryProvider().fetchDetails('/works/OL45804W');
		expect(String(fetchSpy.mock.calls[0][0])).toBe('https://openlibrary.org/works/OL45804W.json');
	});
});
