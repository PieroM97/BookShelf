import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { safeFetch, isPublicAddress, SafeFetchError } from '#lib/server/utils/safeFetch.ts';

describe('isPublicAddress', () => {
	it('refuses loopback, private, link-local and reserved addresses in every spelling', () => {
		for (const ip of [
			'127.0.0.1',
			'10.1.2.3',
			'172.16.0.1',
			'192.168.1.1',
			'169.254.169.254',
			'100.64.0.1',
			'0.0.0.0',
			'::',
			'::1',
			'fd00::1',
			'fe80::1',
			'::ffff:127.0.0.1',
			'::ffff:7f00:1',
			'::ffff:169.254.169.254',
			'64:ff9b::a9fe:a9fe',
			'not-an-ip'
		]) {
			expect(isPublicAddress(ip), ip).toBe(false);
		}
	});

	it('accepts public addresses', () => {
		for (const ip of ['8.8.8.8', '151.101.1.140', '2606:4700:4700::1111', '2a00:1450:4001:80b::200e']) {
			expect(isPublicAddress(ip), ip).toBe(true);
		}
	});
});

describe('safeFetch', () => {
	let server: http.Server;
	let port: number;
	const onlyFirstLoopback = (ip: string) => ip === '127.0.0.1';

	beforeAll(async () => {
		server = http.createServer((req, res) => {
			if (req.url === '/image') {
				res.writeHead(200, { 'Content-Type': 'image/png' });
				res.end(Buffer.alloc(2000, 1));
			} else if (req.url === '/to-loopback') {
				res.writeHead(302, { Location: `http://127.0.0.2:${port}/image` });
				res.end();
			} else if (req.url === '/relative') {
				res.writeHead(301, { Location: '/image' });
				res.end();
			} else {
				res.writeHead(404);
				res.end();
			}
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		port = (server.address() as AddressInfo).port;
	});

	afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

	async function kindOf(run: Promise<unknown>): Promise<string> {
		try {
			await run;
			return 'ok';
		} catch (err) {
			return err instanceof SafeFetchError ? err.kind : `unexpected: ${String(err)}`;
		}
	}

	it('refuses a loopback IP even though a server answers there', async () => {
		expect(await kindOf(safeFetch(`http://127.0.0.1:${port}/image`, { maxBytes: 10_000 }))).toBe('blocked');
		expect(await kindOf(safeFetch(`http://[::ffff:7f00:1]:${port}/image`, { maxBytes: 10_000 }))).toBe('blocked');
	});

	it('refuses a name that resolves to a local address, checked at connection time', async () => {
		expect(await kindOf(safeFetch(`http://localhost:${port}/image`, { maxBytes: 10_000 }))).toBe('blocked');
	});

	it('downloads from an allowed address, following relative redirects', async () => {
		const result = await safeFetch(`http://127.0.0.1:${port}/relative`, { maxBytes: 10_000, isAllowedAddress: onlyFirstLoopback });
		expect(result.body.length).toBe(2000);
		expect(result.contentType).toBe('image/png');
		expect(result.url).toBe(`http://127.0.0.1:${port}/image`);
	});

	it('checks every redirect hop again', async () => {
		const run = safeFetch(`http://127.0.0.1:${port}/to-loopback`, { maxBytes: 10_000, isAllowedAddress: onlyFirstLoopback });
		expect(await kindOf(run)).toBe('blocked');
	});

	it('caps the body size', async () => {
		const run = safeFetch(`http://127.0.0.1:${port}/image`, { maxBytes: 1000, isAllowedAddress: onlyFirstLoopback });
		expect(await kindOf(run)).toBe('too_large');
	});

	it('reports HTTP errors and refuses other schemes', async () => {
		expect(await kindOf(safeFetch(`http://127.0.0.1:${port}/missing`, { maxBytes: 1000, isAllowedAddress: onlyFirstLoopback }))).toBe('status');
		expect(await kindOf(safeFetch('file:///etc/passwd', { maxBytes: 1000 }))).toBe('invalid_url');
		expect(await kindOf(safeFetch('gopher://example.com/', { maxBytes: 1000 }))).toBe('invalid_url');
	});
});

describe('POST /api/covers/download', () => {
	it('refuses cloud metadata and other local-network addresses with a 400', async () => {
		const { POST } = await import('../../src/routes/api/covers/download/+server.ts');
		for (const url of ['http://169.254.169.254/latest/meta-data/', 'http://localhost/cover.jpg', 'http://[::1]/c.jpg']) {
			const request = new Request('http://x/api/covers/download', { method: 'POST', body: JSON.stringify({ url, bookId: '../../x' }) });
			let status = 0;
			let message = '';
			try {
				await POST({ request } as unknown as Parameters<typeof POST>[0]);
			} catch (err) {
				status = (err as { status: number }).status;
				message = (err as { body: { message: string } }).body.message;
			}
			expect(status, url).toBe(400);
			expect(message).toMatch(/local network/);
		}
	});
});
