import { describe, it, expect } from 'vitest';
import { pickLocale, isLocale } from '#lib/i18n/locale.ts';
import { translate } from '#lib/i18n/translate.ts';
import { en, it as italian } from '#lib/i18n/messages.ts';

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
});
