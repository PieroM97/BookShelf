import { describe, it, expect } from 'vitest';
import { isCrossSiteRequest, publicOrigin, trustedOriginsFromEnv } from '#lib/server/utils/originCheck.ts';

function request(method: string, headers: Record<string, string>): Request {
	return new Request('http://internal:3000/api/books', { method, headers });
}

const appUrl = new URL('https://books.example.com/api/books');

describe('isCrossSiteRequest', () => {
	it('lets same-origin requests through', () => {
		expect(isCrossSiteRequest(request('POST', { origin: 'https://books.example.com' }), appUrl, [])).toBe(false);
	});

	it('lets the address the browser used through, even when ORIGIN names another one', () => {
		const lan = request('POST', { origin: 'http://192.168.1.10:3000', host: '192.168.1.10:3000' });
		expect(isCrossSiteRequest(lan, appUrl, [])).toBe(false);
	});

	it('lets extra trusted origins through', () => {
		const other = request('PUT', { origin: 'https://library.example.org', host: 'internal:3000' });
		expect(isCrossSiteRequest(other, appUrl, ['https://library.example.org'])).toBe(false);
	});

	it('refuses another site, port or subdomain', () => {
		for (const origin of ['https://evil.example', 'http://192.168.1.10:8080', 'https://blog.example.com', 'null']) {
			const req = request('POST', { origin, host: '192.168.1.10:3000' });
			expect(isCrossSiteRequest(req, appUrl, [])).toBe(true);
		}
		expect(isCrossSiteRequest(request('DELETE', { origin: 'https://evil.example' }), appUrl, [])).toBe(true);
	});

	it('leaves reads and requests without an Origin (apps, scripts) alone', () => {
		expect(isCrossSiteRequest(request('GET', { origin: 'https://evil.example' }), appUrl, [])).toBe(false);
		expect(isCrossSiteRequest(request('POST', {}), appUrl, [])).toBe(false);
	});
});

describe('trustedOriginsFromEnv', () => {
	it('reads ORIGIN and TRUSTED_ORIGINS as bare origins', () => {
		const env = { ORIGIN: 'https://books.example.com/', TRUSTED_ORIGINS: ' http://nas.local:3000/x , not a url,https://b.example' };
		expect(trustedOriginsFromEnv(env)).toEqual(['https://books.example.com', 'http://nas.local:3000', 'https://b.example']);
	});

	it('is empty when neither is set', () => {
		expect(trustedOriginsFromEnv({})).toEqual([]);
	});
});

describe('publicOrigin', () => {
	it('uses ORIGIN for links in emails, whatever Host the request named', () => {
		const forged = new URL('http://attacker.example/api/auth/forgot-password');
		expect(publicOrigin(forged, { ORIGIN: 'https://books.example.com/' })).toBe('https://books.example.com');
	});

	it('falls back to the request address without ORIGIN', () => {
		expect(publicOrigin(new URL('http://192.168.1.5:3000/x'), {})).toBe('http://192.168.1.5:3000');
	});
});
