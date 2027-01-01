import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { forgetLatestRelease, getLatestRelease } from '#lib/server/services/updateCheckService.ts';
import { GET } from '../../src/routes/api/version/latest/+server';

function github(body: unknown, status = 200) {
	return vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}

describe('update check', () => {
	beforeEach(() => forgetLatestRelease());
	afterEach(() => vi.unstubAllGlobals());

	it("reads this fork's latest release and remembers it for hours", async () => {
		const fetchMock = github({ tag_name: 'v2.70.1', html_url: 'https://github.com/PieroM97/BookShelf/releases/tag/v2.70.1' });
		vi.stubGlobal('fetch', fetchMock);

		const now = Date.now();
		expect(await getLatestRelease(now)).toEqual({ version: '2.70.1', url: 'https://github.com/PieroM97/BookShelf/releases/tag/v2.70.1' });
		expect(fetchMock.mock.calls[0][0]).toBe('https://api.github.com/repos/PieroM97/BookShelf/releases/latest');

		await getLatestRelease(now + 60 * 60 * 1000);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		await getLatestRelease(now + 7 * 60 * 60 * 1000);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it('gives null when GitHub fails, and asks again after an hour', async () => {
		const fetchMock = github({ message: 'rate limited' }, 403);
		vi.stubGlobal('fetch', fetchMock);
		const now = Date.now();
		expect(await getLatestRelease(now)).toBeNull();
		await getLatestRelease(now + 30 * 60 * 1000);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		await getLatestRelease(now + 61 * 60 * 1000);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it('ignores odd tags and links that are not GitHub pages', async () => {
		vi.stubGlobal('fetch', github({ tag_name: 'nightly', html_url: 'https://github.com/x' }));
		expect(await getLatestRelease()).toBeNull();

		forgetLatestRelease();
		vi.stubGlobal('fetch', github({ tag_name: 'v3.0.0', html_url: 'javascript:alert(1)' }));
		expect(await getLatestRelease()).toEqual({ version: '3.0.0', url: 'https://github.com/PieroM97/BookShelf/releases' });
	});

	it('survives a network error', async () => {
		vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
		expect(await getLatestRelease()).toBeNull();
	});

	it('answers signed-in users only', async () => {
		vi.stubGlobal('fetch', github({ tag_name: 'v2.70.1', html_url: 'https://github.com/PieroM97/BookShelf/releases/tag/v2.70.1' }));
		type Handler = (event: unknown) => Promise<Response>;
		await expect((GET as Handler)({ locals: { user: null } })).rejects.toMatchObject({ status: 401 });
		const res = await (GET as Handler)({ locals: { user: { id: 1 } } });
		expect(await res.json()).toEqual({ version: '2.70.1', url: 'https://github.com/PieroM97/BookShelf/releases/tag/v2.70.1' });
	});
});
