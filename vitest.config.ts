import { defineConfig } from 'vitest/config';

// Server-side tests only: no SvelteKit plugin. Every test file gets its own temporary,
// freshly migrated SQLite database (see test/setup/db.ts).
export default defineConfig({
	define: {
		__APP_VERSION__: JSON.stringify('test')
	},
	test: {
		environment: 'node',
		include: ['test/**/*.test.ts'],
		setupFiles: ['test/setup/db.ts'],
		pool: 'forks'
	}
});
