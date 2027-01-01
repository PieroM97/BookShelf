import { describe, it, expect } from 'vitest';
import { skipsSetupRedirect } from '#lib/server/utils/setupRedirect.ts';

// Before the first admin account exists every page is sent to /setup, except the setup itself and the health check:
// install scripts, updaters and Docker ask /health on a brand-new server and need its JSON, not a redirect.
describe('skipsSetupRedirect', () => {
	it('lets the health check answer before setup', () => {
		expect(skipsSetupRedirect('/health')).toBe(true);
	});

	it('lets the setup page and its API through', () => {
		expect(skipsSetupRedirect('/setup')).toBe(true);
		expect(skipsSetupRedirect('/api/setup/admin')).toBe(true);
	});

	it('sends every other page to setup', () => {
		expect(skipsSetupRedirect('/')).toBe(false);
		expect(skipsSetupRedirect('/books')).toBe(false);
		expect(skipsSetupRedirect('/healthz')).toBe(false);
		expect(skipsSetupRedirect('/health/extra')).toBe(false);
	});
});
