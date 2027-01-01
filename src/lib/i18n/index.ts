/**
 * t('nav.myBooks') in a component gives the text in the request's language. It reads the
 * locale from the page data (root layout), so it is right per request on the server and
 * follows a language change on the client.
 */
import { page } from '$app/state';
import { invalidateAll } from '$app/navigation';
import type { MessageKey } from './messages.ts';
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, type Locale } from './locale.ts';
import { translate, translatePlural } from './translate.ts';

export { LOCALES, LOCALE_NAMES, type Locale } from './locale.ts';
export type { MessageKey } from './messages.ts';

export function currentLocale(): Locale {
	const locale = page.data?.locale;
	return isLocale(locale) ? locale : DEFAULT_LOCALE;
}

export function t(key: MessageKey, params?: Record<string, string | number>): string {
	return translate(currentLocale(), key, params);
}

/** Every key 'x' that has both 'x.one' and 'x.other' */
type PluralBase<K = MessageKey> = K extends `${infer Base}.one` ? (`${Base}.other` extends MessageKey ? Base : never) : never;
export type PluralKey = PluralBase;

/** tp('common.books', 3) gives '3 books' / '3 libri': 'x.one' when count is 1, else 'x.other' */
export function tp(key: PluralKey, count: number, params?: Record<string, string | number>): string {
	return translatePlural(currentLocale(), key, count, params);
}

/** Remember the language for a year in this browser and reload the page data in it */
export async function setLocale(locale: Locale): Promise<void> {
	const secure = location.protocol === 'https:' ? '; Secure' : '';
	document.cookie = `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
	document.documentElement.lang = locale;
	await invalidateAll();
}
