import { describe, it, expect, beforeAll } from 'vitest';
import { foldText } from '#lib/server/db/textFold.ts';
import { advancedSearch, autocomplete } from '#lib/server/services/searchService.ts';
import { getBooks } from '#lib/server/services/bookService.ts';
import { previewFilter } from '#lib/server/services/magicShelfService.ts';
import { getAuthors } from '#lib/server/services/authorService.ts';
import { seedDefaults, createUser, createAuthor, addBook } from '../helpers/fixtures';

describe('foldText', () => {
	it('drops accents and case', () => {
		expect(foldText('Les Misérables')).toBe('les miserables');
		expect(foldText('ÉLAN Vital')).toBe('elan vital');
		expect(foldText('Über Straße')).toBe('uber strasse');
		expect(foldText('Perché no?')).toBe('perche no?');
	});

	it('spells out ligatures and letters without a base form', () => {
		expect(foldText('Œuvres complètes')).toBe('oeuvres completes');
		expect(foldText('Łódź')).toBe('lodz');
		expect(foldText('Søren')).toBe('soren');
	});

	it('treats typographic apostrophes as plain ones', () => {
		expect(foldText('L’Étranger')).toBe("l'etranger");
	});

	it('leaves plain ASCII as lower case', () => {
		expect(foldText('Dune 2')).toBe('dune 2');
	});
});

describe('accent-insensitive search', () => {
	let userId: number;
	const viewer = () => ({ id: userId, role: 'member' });
	const titles = (items: { title: string }[]) => items.map((b) => b.title).sort();

	beforeAll(async () => {
		await seedDefaults();
		userId = await createUser('reader');
		const hugo = await createAuthor('Victor Hugo');
		const camus = await createAuthor('Albert Camus');
		await addBook({ title: 'Les Misérables', ownerId: userId, authorIds: [hugo] });
		await addBook({ title: 'L’Étranger', ownerId: userId, authorIds: [camus] });
		await addBook({ title: 'Dune', ownerId: userId });
		await addBook({ title: 'Germinal', ownerId: userId, authorIds: [await createAuthor('Émile Zola')] });
	});

	it('advanced search finds a title typed without accents', async () => {
		const result = await advancedSearch({ title: 'les miserables' }, viewer());
		expect(titles(result.items)).toEqual(['Les Misérables']);
	});

	it('advanced search matches accents typed where the title has none, and curly apostrophes', async () => {
		expect(titles((await advancedSearch({ title: "l'etranger" }, viewer())).items)).toEqual(['L’Étranger']);
		expect(titles((await advancedSearch({ title: 'DÜNE' }, viewer())).items)).toEqual(['Dune']);
	});

	it('advanced search finds an author typed without accents', async () => {
		const result = await advancedSearch({ authorName: 'emile zola' }, viewer());
		expect(titles(result.items)).toEqual(['Germinal']);
	});

	it('the quick search finds books and authors typed without accents', async () => {
		const result = await autocomplete('miserables', viewer());
		expect(result.books.map((b) => b.title)).toEqual(['Les Misérables']);
		const people = await autocomplete('EMILE', viewer());
		expect(people.authors.map((a) => a.name)).toContain('Émile Zola');
	});

	it('My Books search finds a title typed without accents', async () => {
		const result = await getBooks({ search: 'miserables', userId });
		expect(result.items.map((b) => b.title)).toEqual(['Les Misérables']);
	});

	it('the Authors page search finds a name typed without accents', async () => {
		const result = await getAuthors({ search: 'emile', viewer: viewer() });
		expect(result.items.map((a) => a.name)).toContain('Émile Zola');
	});

	it('a magic shelf "contains" rule ignores accents', async () => {
		const result = await previewFilter({ field: 'title', operator: 'contains', value: 'miserables' }, { userId });
		expect(titles(result.books)).toEqual(['Les Misérables']);
	});
});
