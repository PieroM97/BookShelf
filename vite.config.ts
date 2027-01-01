import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import adapter from '@sveltejs/adapter-node';
import { defineConfig } from 'vite';
import { readFileSync } from 'fs';

// Read version from package.json at build time
const pkg = JSON.parse(readFileSync('./package.json', 'utf-8'));

export default defineConfig({
	plugins: [
		sveltekit({
			adapter: adapter(),
			preprocess: vitePreprocess(),
			// SvelteKit's origin check is fixed at build time, and one Docker image serves installs
			// reached at many addresses (IP, hostname, reverse proxy). It stays off here; the hook
			// checks the Origin at run time instead (src/lib/server/utils/originCheck.ts: ORIGIN,
			// the Host the browser used, and TRUSTED_ORIGINS).
			csrf: {
				trustedOrigins: ['*']
			}
		})
	],
	define: {
		// Inject version as a global constant at build time
		__APP_VERSION__: JSON.stringify(pkg.version)
	},
	build: {
		target: 'es2022'
	},
	server: {
		port: 5173,
		host: true
	}
});
