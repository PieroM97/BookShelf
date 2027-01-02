import { describe, it, expect } from 'vitest';
import { pickLocale, isLocale } from '#lib/i18n/locale.ts';
import { translate, translatePlural } from '#lib/i18n/translate.ts';
import { en, it as italian, AREAS } from '#lib/i18n/messages.ts';
import { formatDate, formatReleaseDate } from '#lib/utils/date.ts';

describe('pickLocale', () => {
	it('prefers a valid cookie', () => {
		expect(pickLocale('it', 'en-US,en;q=0.9')).toBe('it');
		expect(pickLocale('en', 'it-IT')).toBe('en');
	});

	it('falls back to the best supported browser language', () => {
		expect(pickLocale(undefined, 'it-IT,it;q=0.9,en;q=0.8')).toBe('it');
		expect(pickLocale('xx', 'fr-FR,fr;q=0.9,it;q=0.5,en;q=0.4')).toBe('it');
		expect(pickLocale(null, 'fr-FR, en;q=0.1, it;q=0.2')).toBe('it');
	});

	it('uses English when nothing matches or the header is junk', () => {
		expect(pickLocale(null, 'fr-FR,de;q=0.9')).toBe('en');
		expect(pickLocale(null, null)).toBe('en');
		expect(pickLocale(null, ';;;q=abc,,')).toBe('en');
		expect(pickLocale(null, 'it;q=0')).toBe('en');
	});

	it('knows its locales', () => {
		expect(isLocale('it')).toBe(true);
		expect(isLocale('IT')).toBe(false);
		expect(isLocale(42)).toBe(false);
	});
});

describe('translate', () => {
	it('gives the text in the language, with placeholders filled', () => {
		expect(translate('it', 'nav.myBooks')).toBe('I miei libri');
		expect(translate('en', 'login.signInWith', { provider: 'Authentik' })).toBe('Sign in with Authentik');
		expect(translate('it', 'login.signInWith', { provider: 'Authentik' })).toBe('Accedi con Authentik');
	});

	it('names a country without an Italian preposition it cannot inflect', () => {
		// "da Italia" is wrong Italian ("dall'Italia", "dagli Stati Uniti"): the country goes first
		expect(translate('it', 'dashboard.countryBooksAll', { country: 'Italia' })).toBe('Italia: tutti i libri');
		expect(translate('it', 'dashboard.countryBooksAll', { country: 'Stati Uniti' })).toBe('Stati Uniti: tutti i libri');
	});

	it('leaves unknown placeholders as they are', () => {
		expect(translate('en', 'login.signInWith', {})).toBe('Sign in with {provider}');
	});

	it('has every English key in Italian, with the same placeholders', () => {
		for (const key of Object.keys(en) as (keyof typeof en)[]) {
			expect(italian[key], key).toBeTruthy();
			const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
			expect(holes(italian[key]), key).toBe(holes(en[key]));
		}
	});

	it('picks the singular or plural form', () => {
		expect(translatePlural('en', 'common.books', 1)).toBe('1 book');
		expect(translatePlural('en', 'common.books', 0)).toBe('0 books');
		expect(translatePlural('it', 'common.books', 1)).toBe('1 libro');
		expect(translatePlural('it', 'common.books', 12)).toBe('12 libri');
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

	it('list the same keys in English and Italian', () => {
		for (const [area, table] of Object.entries(AREAS)) {
			expect(Object.keys(table.it).sort(), area).toEqual(Object.keys(table.en).sort());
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
	});
});
