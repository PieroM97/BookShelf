import { describe, it, expect } from 'vitest';
import { resolveClientAddress, rememberClientAddress, getClientIP } from '#lib/server/middleware/rateLimiter.ts';

const headers = (xff?: string) => new Headers(xff ? { 'x-forwarded-for': xff } : {});

describe('resolveClientAddress', () => {
	it('ignores X-Forwarded-For from a client on the internet', () => {
		expect(resolveClientAddress('8.8.8.7', headers('1.2.3.4'), {})).toBe('8.8.8.7');
	});

	it('takes the entry the nearest proxy added when the connection comes from a proxy', () => {
		expect(resolveClientAddress('172.18.0.2', headers('6.6.6.6, 81.2.69.160'), {})).toBe('81.2.69.160');
		expect(resolveClientAddress('127.0.0.1', headers('81.2.69.160'), {})).toBe('81.2.69.160');
	});

	it('keeps the proxy address when the header holds no address', () => {
		expect(resolveClientAddress('172.18.0.2', headers('garbage'), {})).toBe('172.18.0.2');
		expect(resolveClientAddress('172.18.0.2', headers(), {})).toBe('172.18.0.2');
	});

	it('leaves it to the adapter when ADDRESS_HEADER is configured', () => {
		expect(resolveClientAddress('81.2.69.160', headers('6.6.6.6'), { ADDRESS_HEADER: 'x-forwarded-for' })).toBe('81.2.69.160');
	});
});

describe('getClientIP', () => {
	it('reads what the hook recorded, never the request headers', () => {
		const spoofed = new Request('http://x/', { headers: { 'x-forwarded-for': '1.2.3.4' } });
		expect(getClientIP(spoofed)).toBe('unknown');
		rememberClientAddress(spoofed, '8.8.8.7');
		expect(getClientIP(spoofed)).toBe('8.8.8.7');
	});
});
