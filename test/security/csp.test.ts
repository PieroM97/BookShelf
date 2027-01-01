import { describe, it, expect } from 'vitest';
import { FALLBACK_CSP, addSources, nonceOf, snippetOrigins, withNonce } from '#lib/server/utils/csp.ts';

const UMAMI = '<script defer src="https://cloud.umami.is/script.js" data-website-id="abc"></script>';

describe('nonceOf', () => {
	it("finds the nonce SvelteKit put on its start-up script", () => {
		expect(nonceOf('<div></div><script nonce="r4nd0m+/=">__sveltekit_x = {}</script>')).toBe('r4nd0m+/=');
	});

	it('is null when the chunk has no nonced script', () => {
		expect(nonceOf('<script>plain()</script><p nonce="not-a-script"></p>')).toBeNull();
	});
});

describe('withNonce', () => {
	it('adds the nonce to every script tag of the snippet', () => {
		const out = withNonce(`${UMAMI}<SCRIPT>init()</SCRIPT>`, 'n1');
		expect(out).toBe('<script nonce="n1" defer src="https://cloud.umami.is/script.js" data-website-id="abc"></script><script nonce="n1">init()</SCRIPT>');
	});

	it('keeps a nonce the snippet already has, and leaves it alone without a nonce', () => {
		expect(withNonce('<script nonce="own" src="/a.js"></script>', 'n1')).toBe('<script nonce="own" src="/a.js"></script>');
		expect(withNonce(UMAMI, null)).toBe(UMAMI);
	});
});

describe('snippetOrigins', () => {
	it('collects the origins of src and data-host-url', () => {
		const snippet = `${UMAMI.replace('data-website-id', 'data-host-url="https://stats.example.org/x" data-website-id')}<script src="/local.js"></script>`;
		expect(snippetOrigins(snippet)).toEqual(['https://cloud.umami.is', 'https://stats.example.org']);
	});

	it('ignores relative and non-http sources', () => {
		expect(snippetOrigins('<script src="/s.js"></script><script src="javascript:alert(1)"></script>')).toEqual([]);
	});
});

describe('addSources', () => {
	const kit = "default-src 'self'; script-src 'self' 'nonce-abc'; connect-src 'self'";

	it('appends sources to an existing directive, once', () => {
		expect(addSources(kit, 'connect-src', ['https://cloud.umami.is', "'self'"])).toBe(
			"default-src 'self'; script-src 'self' 'nonce-abc'; connect-src 'self' https://cloud.umami.is"
		);
	});

	it('adds the directive when the policy lacks it, and changes nothing without sources', () => {
		expect(addSources(FALLBACK_CSP, 'connect-src', ['https://a.example'])).toBe(`${FALLBACK_CSP}; connect-src https://a.example`);
		expect(addSources(kit, 'connect-src', [])).toBe(kit);
	});
});
