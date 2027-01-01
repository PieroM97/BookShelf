import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import adapter from '@sveltejs/adapter-node';
import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const pkgPath = resolve('package.json');
const readVersion = (): string => JSON.parse(readFileSync(pkgPath, 'utf-8')).version;

// Read version from package.json when the config loads (build, or dev server start)
const version = readVersion();

// `define` is fixed when the dev server starts, so a version bump would leave the sidebar showing
// the old number until someone restarts it. Restart the dev server when the version changes.
function restartOnVersionChange(): Plugin {
	return {
		name: 'restart-on-version-change',
		apply: 'serve',
		configureServer(server) {
			server.watcher.add(pkgPath);
			server.watcher.on('change', (file) => {
				if (resolve(file) !== pkgPath) return;
				let next: string;
				try {
					next = readVersion();
				} catch {
					return; // half-written file: wait for the next change event
				}
				if (next !== version) void server.restart();
			});
		}
	};
}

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
		}),
		restartOnVersionChange()
	],
	define: {
		// Inject version as a global constant
		__APP_VERSION__: JSON.stringify(version)
	},
	build: {
		target: 'es2022'
	},
	server: {
		port: 5173,
		host: true
	}
});
