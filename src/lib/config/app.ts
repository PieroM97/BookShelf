// Application configuration
// Version and copyright info used across the app

// Version is injected by Vite at build time from package.json
// See vite.config.ts for the define configuration
declare const __APP_VERSION__: string;

export const APP_CONFIG = {
	name: 'BookShelf',
	version: __APP_VERSION__,
	copyright: {
		owner: 'Pomme',
		year: 2027
	},
	/** This fork on GitHub: the update check reads its latest release */
	repository: 'PieroM97/BookShelf',
	links: {
		github: 'https://github.com/iamernie/BookShelf',
		// This fork's own manual (its docs/ folder, published by the Deploy Documentation workflow)
		docs: 'https://pierom97.github.io/BookShelf',
		releases: 'https://github.com/PieroM97/BookShelf/releases'
	},
	// Formatted strings for display
	get versionString() {
		return `v${this.version}`;
	},
	get copyrightString() {
		return `${this.copyright.year} ${this.copyright.owner}`;
	}
};
