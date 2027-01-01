import { describe, it, expect } from 'vitest';
import { getMetadataProviderSettings } from '#lib/server/services/settingsService.ts';
import { metadataProviders } from '#lib/server/services/metadataProviders/index.ts';
import { PUT, GET } from '../../src/routes/api/metadata/providers/+server.ts';

const admin = { id: 1, role: 'admin' };

async function put(settings: unknown): Promise<number> {
	try {
		const res = await PUT({
			request: new Request('http://x/api/metadata/providers', { method: 'PUT', body: JSON.stringify({ settings }) }),
			locals: { user: admin }
		} as unknown as Parameters<typeof PUT>[0]);
		return res.status;
	} catch (err) {
		if (typeof err === 'object' && err && 'status' in err) return (err as { status: number }).status;
		throw err;
	}
}

const info = (name: string) => metadataProviders.getProviderInfo().find((p) => p.name === name)!;

describe('metadata provider settings', () => {
	it('saves what the provider API is sent, so it survives a restart', async () => {
		expect(await put({ hardcover: { enabled: true, apiKey: ' hc-key ' }, audible: { domain: 'it' } })).toBe(200);
		const stored = await getMetadataProviderSettings();
		expect(stored.hardcover).toEqual({ enabled: true, apiKey: 'hc-key' });
		expect(stored.audible.domain).toBe('it');
		expect(info('hardcover')).toMatchObject({ enabled: true, hasApiKey: true });
	});

	it('clears a removed API key instead of keeping the old one', async () => {
		expect(await put({ hardcover: { apiKey: '' } })).toBe(200);
		expect((await getMetadataProviderSettings()).hardcover.apiKey).toBe('');
		expect(info('hardcover').hasApiKey).toBe(false);
	});

	it('refuses wrong types and unknown Audible stores', async () => {
		expect(await put({ googlebooks: { enabled: 'yes' } })).toBe(400);
		expect(await put({ audible: { domain: 'evil.example' } })).toBe(400);
	});

	it('lists providers as saved', async () => {
		await put({ openlibrary: { enabled: false } });
		const res = await GET({ locals: { user: admin } } as unknown as Parameters<typeof GET>[0]);
		const body = await res.json();
		expect(body.providers.find((p: { name: string }) => p.name === 'openlibrary').enabled).toBe(false);
		await put({ openlibrary: { enabled: true } });
	});
});
