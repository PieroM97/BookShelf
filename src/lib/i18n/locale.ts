/**
 * Which interface language a request gets: the bookshelf_lang cookie (set from the account
 * menu), else the browser's Accept-Language, else English. No server-only imports: the
 * client uses the same names to switch language.
 */
export const LOCALES = ['en', 'it', 'fr', 'de'] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';
export const LOCALE_COOKIE = 'bookshelf_lang';

/** Each language in its own name, for the picker */
export const LOCALE_NAMES: Record<Locale, string> = { en: 'English', it: 'Italiano', fr: 'Français', de: 'Deutsch' };

export function isLocale(value: unknown): value is Locale {
	return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/** The cookie's language if valid, else the first supported one the browser asks for, else English */
export function pickLocale(cookie: string | null | undefined, acceptLanguage: string | null | undefined): Locale {
	if (isLocale(cookie)) return cookie;
	const wanted = (acceptLanguage ?? '')
		.split(',')
		.map((part) => {
			const [tag, ...params] = part.trim().split(';');
			const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
			return { lang: tag.toLowerCase().split('-')[0], q: q ? Number(q.slice(2)) : 1 };
		})
		.filter((w) => w.lang && !Number.isNaN(w.q) && w.q > 0)
		.sort((a, b) => b.q - a.q);
	const match = wanted.find((w) => isLocale(w.lang));
	return match && isLocale(match.lang) ? match.lang : DEFAULT_LOCALE;
}
