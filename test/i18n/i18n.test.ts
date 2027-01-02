import { describe, it, expect } from 'vitest';
import { pickLocale, isLocale } from '#lib/i18n/locale.ts';
import { translate, translatePlural } from '#lib/i18n/translate.ts';
import { en, it as italian, fr, de, AREAS } from '#lib/i18n/messages.ts';
import { formatDate, formatReleaseDate } from '#lib/utils/date.ts';

describe('pickLocale', () => {
	it('prefers a valid cookie', () => {
		expect(pickLocale('it', 'en-US,en;q=0.9')).toBe('it');
		expect(pickLocale('en', 'it-IT')).toBe('en');
	});

	it('falls back to the best supported browser language', () => {
		expect(pickLocale(undefined, 'it-IT,it;q=0.9,en;q=0.8')).toBe('it');
		expect(pickLocale('xx', 'es-ES,es;q=0.9,it;q=0.5,en;q=0.4')).toBe('it');
		expect(pickLocale(null, 'es-ES, en;q=0.1, it;q=0.2')).toBe('it');
		expect(pickLocale(null, 'fr-CH,fr;q=0.9,en;q=0.8')).toBe('fr');
		expect(pickLocale(null, 'de-AT,de;q=0.9,en;q=0.8')).toBe('de');
		expect(pickLocale(null, 'es-ES, de;q=0.5, fr;q=0.7')).toBe('fr');
	});

	it('uses English when nothing matches or the header is junk', () => {
		expect(pickLocale(null, 'es-ES,pt;q=0.9')).toBe('en');
		expect(pickLocale(null, null)).toBe('en');
		expect(pickLocale(null, ';;;q=abc,,')).toBe('en');
		expect(pickLocale(null, 'it;q=0')).toBe('en');
	});

	it('knows its locales', () => {
		expect(isLocale('it')).toBe(true);
		expect(isLocale('fr')).toBe(true);
		expect(isLocale('de')).toBe(true);
		expect(isLocale('IT')).toBe(false);
		expect(isLocale(42)).toBe(false);
	});
});

describe('translate', () => {
	it('gives the text in the language, with placeholders filled', () => {
		expect(translate('it', 'nav.myBooks')).toBe('I miei libri');
		expect(translate('en', 'login.signInWith', { provider: 'Authentik' })).toBe('Sign in with Authentik');
		expect(translate('it', 'login.signInWith', { provider: 'Authentik' })).toBe('Accedi con Authentik');
		expect(translate('fr', 'nav.myBooks')).toBe('Mes livres');
		expect(translate('de', 'login.signInWith', { provider: 'Authentik' })).toBe('Mit Authentik anmelden');
	});

	it('names a country without an Italian preposition it cannot inflect', () => {
		// "da Italia" is wrong Italian ("dall'Italia", "dagli Stati Uniti"): the country goes first
		expect(translate('it', 'dashboard.countryBooksAll', { country: 'Italia' })).toBe('Italia: tutti i libri');
		expect(translate('it', 'dashboard.countryBooksAll', { country: 'Stati Uniti' })).toBe('Stati Uniti: tutti i libri');
		// Same in French ("des États-Unis") and German ("aus den USA")
		expect(translate('fr', 'dashboard.countryBooksAll', { country: 'États-Unis' })).toBe('États-Unis : tous les livres');
		expect(translate('de', 'dashboard.countryBooksAll', { country: 'USA' })).toBe('USA: alle Bücher');
	});

	it('leaves unknown placeholders as they are', () => {
		expect(translate('en', 'login.signInWith', {})).toBe('Sign in with {provider}');
	});

	it('has every English key in each language, with the same placeholders', () => {
		const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
		for (const [lang, table] of Object.entries({ it: italian, fr, de })) {
			for (const key of Object.keys(en) as (keyof typeof en)[]) {
				expect(table[key], `${lang} ${key}`).toBeTruthy();
				expect(holes(table[key]), `${lang} ${key}`).toBe(holes(en[key]));
			}
		}
	});

	it('picks the singular or plural form', () => {
		expect(translatePlural('en', 'common.books', 1)).toBe('1 book');
		expect(translatePlural('en', 'common.books', 0)).toBe('0 books');
		expect(translatePlural('it', 'common.books', 1)).toBe('1 libro');
		expect(translatePlural('it', 'common.books', 12)).toBe('12 libri');
		expect(translatePlural('fr', 'common.books', 1)).toBe('1 livre');
		expect(translatePlural('de', 'common.books', 0)).toBe('0 Bücher');
	});
});

describe('message areas', () => {
	it('define each key once, under one area', () => {
		const seen = new Map<string, string>();
		for (const [area, table] of Object.entries(AREAS)) {
			for (const key of Object.keys(table.en)) {
				expect(seen.get(key), `${key} is in ${seen.get(key)} and ${area}`).toBeUndefined();
				seen.set(key, area);
			}
		}
		expect(seen.size).toBe(Object.keys(en).length);
	});

	it('list the same keys in English and every other language', () => {
		for (const [area, table] of Object.entries(AREAS)) {
			for (const lang of ['it', 'fr', 'de'] as const) {
				expect(Object.keys(table[lang]).sort(), `${area} ${lang}`).toEqual(Object.keys(table.en).sort());
			}
		}
	});

	it('give both forms of every plural', () => {
		for (const key of Object.keys(en)) {
			const base = key.match(/^(.*)\.(one|other)$/)?.[1];
			if (!base) continue;
			expect(Object.keys(en), key).toContain(`${base}.one`);
			expect(Object.keys(en), key).toContain(`${base}.other`);
		}
	});
});

describe('dates in the interface language', () => {
	it('names the month in the language asked for, English by default', () => {
		expect(formatDate('2026-03-05')).toBe('March 5, 2026');
		expect(formatDate('2026-03-05', 'long', 'it')).toBe('5 marzo 2026');
		expect(formatDate('2026-03', 'long', 'it')).toBe('marzo 2026');
		expect(formatReleaseDate('2026-11-17')).toBe('Nov 17, 2026');
		expect(formatReleaseDate('2026-11-17', 'it')).toBe('17 nov 2026');
		expect(formatDate('2026-03-05', 'long', 'fr')).toBe('5 mars 2026');
		expect(formatDate('2026-03-05', 'long', 'de')).toBe('5. März 2026');
	});
});
