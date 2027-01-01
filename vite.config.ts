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
			},
			// Pages only run BookShelf's own scripts and those carrying this request's nonce (the
			// theme script in app.html, SvelteKit's start-up script, the analytics snippet: see
			// src/lib/server/utils/csp.ts). Styles stay open: Svelte and the readers use inline styles.
			csp: {
				mode: 'auto',
				directives: {
					'default-src': ['self'],
					// pdf.js decodes some images with WebAssembly; that allows no JavaScript eval
					'script-src': ['self', 'wasm-unsafe-eval'],
					// The one inline handler allowed: Svelte's onload/onerror="this.__e=event" on server-rendered
					// images, which keeps an image event that fires before hydration. No other on*="" runs.
					'script-src-attr': ['unsafe-hashes', 'sha256-7dQwUgLau1NFCCGjfn9FsYptB6ZtWxJin6VohGIu20I='],
					// blob: carries an EPUB's own stylesheets into the reader
					'style-src': ['self', 'unsafe-inline', 'blob:', 'https://fonts.googleapis.com'],
					'font-src': ['self', 'data:', 'blob:', 'https://fonts.gstatic.com'],
					// Covers and photos offered by metadata providers load from their sites
					'img-src': ['self', 'data:', 'blob:', 'https:', 'http:'],
					'media-src': ['self', 'data:', 'blob:'],
					'connect-src': ['self'],
					'worker-src': ['self', 'blob:'],
					// EPUB chapters render in frames from blob:, data: or srcdoc
					'frame-src': ['self', 'blob:', 'data:'],
					'manifest-src': ['self'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'frame-ancestors': ['self']
				}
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
