import { describe, it, expect, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, books } from '#lib/server/db/index.ts';
import { normalizeLanguage, languageShortCode, languageFromIsbn, isKnownLanguage, NO_LANGUAGE } from '#lib/utils/languages.ts';
import { getLanguageCounts, storedLanguageValues } from '#lib/server/services/languageService.ts';
import { getBooks } from '#lib/server/services/bookService.ts';
import { seedDefaults, createUser, addBook, setState } from '../helpers/fixtures';

beforeAll(seedDefaults);

describe('normalizeLanguage', () => {
	it('folds codes, regions, case and native names into the stored name', () => {
		expect(normalizeLanguage('it')).toBe('Italian');
		expect(normalizeLanguage('ita')).toBe('Italian');
		expect(normalizeLanguage('it-IT')).toBe('Italian');
		expect(normalizeLanguage('pt_BR')).toBe('Portuguese');
		expect(normalizeLanguage('fre')).toBe('French');
		expect(normalizeLanguage('italian')).toBe('Italian');
		expect(normalizeLanguage(' Italiano ')).toBe('Italian');
		expect(normalizeLanguage('Français')).toBe('French');
		expect(normalizeLanguage('English')).toBe('English');
	});

	it('keeps an unknown language as given and turns blanks into null', () => {
		expect(normalizeLanguage('Esperanto')).toBe('Esperanto');
		expect(normalizeLanguage('xx')).toBe('xx');
		expect(normalizeLanguage('  ')).toBeNull();
		expect(normalizeLanguage(null)).toBeNull();
	});

	it('gives the two-letter code of a stored name', () => {
		expect(languageShortCode('Italian')).toBe('it');
		expect(languageShortCode('Esperanto')).toBeNull();
	});
});

describe('languageFromIsbn', () => {
	it('reads the language of the registration group, longest prefix first', () => {
		expect(languageFromIsbn('978-88-04-66829-9')).toBe('Italian');
		expect(languageFromIsbn('9782070612758')).toBe('French');
		expect(languageFromIsbn('978-3-446-23625-0')).toBe('German');
		expect(languageFromIsbn('9780441013593')).toBe('English');
		expect(languageFromIsbn('978-84-376-0494-7')).toBe('Spanish');
		expect(languageFromIsbn('978-950-07-0000-1')).toBe('Spanish'); // Argentina, not 978-9
		expect(languageFromIsbn('978-972-0-00000-0')).toBe('Portuguese'); // Portugal
		expect(languageFromIsbn('979-12-200-0000-1')).toBe('Italian');
		expect(languageFromIsbn('979-10-000-0000-1')).toBe('French');
	});

	it('reads an ISBN-10 through its 978 group', () => {
		expect(languageFromIsbn('88-04-66829-X')).toBe('Italian');
		expect(languageFromIsbn('0441013597')).toBe('English');
	});

	it('gives nothing for groups with several languages or for non-ISBNs', () => {
		expect(languageFromIsbn('978-81-000-0000-0')).toBeNull(); // India
		expect(languageFromIsbn('978-80-000-0000-0')).toBeNull(); // Czech Republic and Slovakia
		expect(languageFromIsbn('B00ABC1234')).toBeNull();
		expect(languageFromIsbn('')).toBeNull();
		expect(languageFromIsbn(null)).toBeNull();
	});

	it('knows which values are real languages', () => {
		expect(isKnownLanguage('Italian')).toBe(true);
		expect(isKnownLanguage('Other')).toBe(false);
		expect(isKnownLanguage('und')).toBe(false);
		expect(isKnownLanguage('italian')).toBe(false);
	});
});

describe('books by language', () => {
	let me: number;
	let other: number;
	const ids: Record<string, number> = {};

	async function book(title: string, language: string | null, owner: number) {
		const id = await addBook({ title, ownerId: owner });
		await db.update(books).set({ language }).where(eq(books.id, id));
		await setState(owner, id, { status: 'UNREAD' });
		return id;
	}

	beforeAll(async () => {
		me = await createUser('lang-me');
		other = await createUser('lang-other');
		ids.italian = await book('Il nome della rosa', 'Italian', me);
		ids.it = await book('Se questo è un uomo', 'it', me);
		ids.ita = await book('La coscienza di Zeno', 'ita-IT', me);
		ids.english = await book('Dune', 'English', me);
		ids.none = await book('Untitled', null, me);
		ids.otherFrench = await book('Les Misérables', 'French', other);
	});

	it('counts each language of the viewer library once, most books first, no language last', async () => {
		expect(await getLanguageCounts(me)).toEqual([
			{ language: 'Italian', bookCount: 3 },
			{ language: 'English', bookCount: 1 },
			{ language: null, bookCount: 1 }
		]);
	});

	it('leaves out languages only other people have', async () => {
		const mine = await getLanguageCounts(me);
		expect(mine.some((l) => l.language === 'French')).toBe(false);
	});

	it('matches every stored value of a language', async () => {
		expect((await storedLanguageValues('Italian')).sort()).toEqual(['Italian', 'it', 'ita-IT']);
		expect(await storedLanguageValues('it')).toContain('Italian');
	});

	it('filters the Books list by language, whatever form it is stored in', async () => {
		const italian = await getBooks({ userId: me, language: 'Italian', limit: 50 });
		expect(italian.items.map((b) => b.id).sort()).toEqual([ids.italian, ids.it, ids.ita].sort());

		const none = await getBooks({ userId: me, language: NO_LANGUAGE, limit: 50 });
		expect(none.items.map((b) => b.id)).toEqual([ids.none]);

		const missing = await getBooks({ userId: me, language: 'Japanese', limit: 50 });
		expect(missing.total).toBe(0);
	});
});
