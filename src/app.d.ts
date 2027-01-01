// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		interface Error {
			message: string;
			code?: string;
		}
		interface Locals {
			user: {
				id: number;
				username: string;
				email: string;
				role: string;
				firstName: string | null;
				lastName: string | null;
				avatarPath: string | null;
			} | null;
			/** Interface language, picked in hooks.server.ts from the cookie or Accept-Language */
			locale: import('#lib/i18n/locale.ts').Locale;
		}
		interface PageData {
			user: App.Locals['user'];
		}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
