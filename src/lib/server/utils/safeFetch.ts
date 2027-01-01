/**
 * GET a URL a user supplied (cover and photo downloads) without letting it reach the server's own
 * network: loopback, private ranges, link-local (cloud metadata at 169.254.169.254), CGNAT, IPv6
 * unique-local and the like, in any spelling (IPv4-mapped IPv6 included).
 *
 * The address is checked where the connection is made, in the DNS lookup of the request itself,
 * so a name that resolves to a public address for a check and to a private one for the request
 * (DNS rebinding) is still refused. Redirects are followed by hand and each hop is checked again.
 * The body is capped, and the whole exchange times out.
 */
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import type { LookupFunction } from 'node:net';

export type SafeFetchErrorKind = 'invalid_url' | 'blocked' | 'status' | 'too_large' | 'network';

export class SafeFetchError extends Error {
	constructor(
		message: string,
		readonly kind: SafeFetchErrorKind,
		readonly status?: number
	) {
		super(message);
	}
}

/** A message for the person who typed the URL; `what` names the thing, e.g. "cover image" */
export function downloadErrorMessage(err: SafeFetchError, what: string): string {
	switch (err.kind) {
		case 'invalid_url':
			return 'Invalid URL format';
		case 'blocked':
			return 'Invalid URL: addresses on the local network are not allowed';
		case 'status':
			return `Failed to fetch image (HTTP ${err.status})`;
		case 'too_large':
			return 'Image file too large (max 10MB)';
		default:
			return `Failed to download ${what}`;
	}
}

export interface SafeFetchOptions {
	headers?: Record<string, string>;
	maxBytes: number;
	timeoutMs?: number;
	maxRedirects?: number;
	/** Tests only: which resolved addresses may be connected to (default: public ones) */
	isAllowedAddress?: (ip: string) => boolean;
}

export interface SafeFetchResult {
	status: number;
	contentType: string;
	body: Buffer;
	/** The address that answered, after redirects */
	url: string;
}

const NON_PUBLIC_V4: Array<[string, number]> = [
	['0.0.0.0', 8], // "this network"
	['10.0.0.0', 8],
	['100.64.0.0', 10], // carrier-grade NAT
	['127.0.0.0', 8],
	['169.254.0.0', 16], // link-local, cloud metadata
	['172.16.0.0', 12],
	['192.0.0.0', 24],
	['192.0.2.0', 24],
	['192.88.99.0', 24],
	['192.168.0.0', 16],
	['198.18.0.0', 15],
	['198.51.100.0', 24],
	['203.0.113.0', 24],
	['224.0.0.0', 4], // multicast
	['240.0.0.0', 4] // reserved, broadcast
];

const NON_PUBLIC_V6: Array<[string, number]> = [
	['::', 128],
	['::1', 128],
	['64:ff9b::', 96], // NAT64, can embed a private IPv4
	['100::', 64],
	['2001::', 32], // Teredo
	['2001:db8::', 32],
	['2002::', 16], // 6to4, can embed a private IPv4
	['fc00::', 7], // unique local
	['fe80::', 10], // link-local
	['ff00::', 8] // multicast
];

// BlockList also checks IPv4-mapped IPv6 (::ffff:127.0.0.1, ::ffff:7f00:1) against the IPv4 rules
const nonPublic = new net.BlockList();
for (const [address, prefix] of NON_PUBLIC_V4) nonPublic.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of NON_PUBLIC_V6) nonPublic.addSubnet(address, prefix, 'ipv6');

/** True for an address on the public internet; false for private, local or reserved ones and non-IPs */
export function isPublicAddress(ip: string): boolean {
	const family = net.isIP(ip);
	if (family === 0) return false;
	return !nonPublic.check(ip, family === 4 ? 'ipv4' : 'ipv6');
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const BLOCKED_CODE = 'EBOOKSHELF_BLOCKED';

function parseHttpUrl(value: string): URL {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		throw new SafeFetchError('Invalid URL format', 'invalid_url');
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') {
		throw new SafeFetchError('Invalid URL format', 'invalid_url');
	}
	return url;
}

/** DNS lookup that refuses the connection when the name resolves to any address that is not allowed */
function guardedLookup(isAllowed: (ip: string) => boolean): LookupFunction {
	return (hostname, options, callback) => {
		dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
			if (err) {
				callback(err, '');
				return;
			}
			const list = addresses as dns.LookupAddress[];
			if (list.length === 0 || list.some((entry) => !isAllowed(entry.address))) {
				callback(Object.assign(new Error(`${hostname} resolves to an address that is not allowed`), { code: BLOCKED_CODE }), '');
				return;
			}
			if (options.all) callback(null, list);
			else callback(null, list[0].address, list[0].family);
		});
	};
}

function toSafeFetchError(err: unknown): SafeFetchError {
	if (err instanceof SafeFetchError) return err;
	const e = err as { code?: string; name?: string; message?: string };
	if (e?.code === BLOCKED_CODE) return new SafeFetchError('This address is not allowed', 'blocked');
	if (e?.name === 'AbortError' || e?.name === 'TimeoutError') return new SafeFetchError('The download timed out', 'network');
	return new SafeFetchError(e?.message || 'The download failed', 'network');
}

interface Hop {
	status: number;
	location?: string;
	contentType: string;
	body: Buffer;
}

function requestOnce(url: URL, options: SafeFetchOptions, isAllowed: (ip: string) => boolean, signal: AbortSignal): Promise<Hop> {
	// An IP literal never goes through the lookup, so it is checked here
	const host = url.hostname.replace(/^\[|\]$/g, '');
	if (net.isIP(host) && !isAllowed(host)) {
		return Promise.reject(new SafeFetchError('This address is not allowed', 'blocked'));
	}

	const transport = url.protocol === 'https:' ? https : http;
	return new Promise<Hop>((resolve, reject) => {
		const req = transport.request(url, { method: 'GET', headers: options.headers, lookup: guardedLookup(isAllowed), signal }, (res) => {
			const status = res.statusCode ?? 0;
			const contentType = String(res.headers['content-type'] ?? '');
			if (REDIRECT_STATUSES.has(status) || status < 200 || status >= 300) {
				res.resume();
				resolve({ status, location: res.headers.location, contentType, body: Buffer.alloc(0) });
				return;
			}
			const tooLarge = () => new SafeFetchError(`The file is larger than ${Math.round(options.maxBytes / 1024 / 1024)} MB`, 'too_large');
			if (Number(res.headers['content-length']) > options.maxBytes) {
				res.destroy();
				reject(tooLarge());
				return;
			}
			const chunks: Buffer[] = [];
			let size = 0;
			res.on('data', (chunk: Buffer) => {
				size += chunk.length;
				if (size > options.maxBytes) {
					res.destroy();
					reject(tooLarge());
					return;
				}
				chunks.push(chunk);
			});
			res.on('end', () => resolve({ status, contentType, body: Buffer.concat(chunks) }));
			res.on('error', (err) => reject(toSafeFetchError(err)));
		});
		req.on('error', (err) => reject(toSafeFetchError(err)));
		req.end();
	});
}

export async function safeFetch(input: string, options: SafeFetchOptions): Promise<SafeFetchResult> {
	const isAllowed = options.isAllowedAddress ?? isPublicAddress;
	const maxRedirects = options.maxRedirects ?? 5;
	const signal = AbortSignal.timeout(options.timeoutMs ?? 30_000);

	let url = parseHttpUrl(input);
	for (let redirects = 0; ; redirects++) {
		const hop = await requestOnce(url, options, isAllowed, signal);
		if (REDIRECT_STATUSES.has(hop.status) && hop.location) {
			if (redirects >= maxRedirects) throw new SafeFetchError('Too many redirects', 'network');
			let next: string;
			try {
				next = new URL(hop.location, url).href;
			} catch {
				throw new SafeFetchError('The server sent an invalid redirect', 'network');
			}
			url = parseHttpUrl(next);
			continue;
		}
		if (hop.status < 200 || hop.status >= 300) {
			throw new SafeFetchError(`The server answered HTTP ${hop.status}`, 'status', hop.status);
		}
		return { status: hop.status, contentType: hop.contentType, body: hop.body, url: url.href };
	}
}
