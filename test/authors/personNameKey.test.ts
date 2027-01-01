import { describe, it, expect } from 'vitest';
import { personNameKey } from '#lib/utils/nameNormalization.ts';

const same = (a: string, b: string) => expect(personNameKey(a), `${a} / ${b}`).toBe(personNameKey(b));
const differ = (a: string, b: string) => expect(personNameKey(a), `${a} / ${b}`).not.toBe(personNameKey(b));

describe('personNameKey', () => {
	it('ignores accents and letters Unicode does not decompose', () => {
		same('Émile Zola', 'Emile Zola');
		same('Gabriel García Márquez', 'Gabriel Garcia Marquez');
		same('Ivo Andrić', 'Ivo Andric');
		same('Emily Brontë', 'Emily Bronte');
		same('Søren Kierkegaard', 'Soren Kierkegaard');
		same('Stanisław Lem', 'Stanislaw Lem');
	});

	it('ignores case', () => {
		same('GABRIEL GARCIA MARQUEZ', 'Gabriel García Márquez');
	});

	it('matches the surname written first, with or without a comma', () => {
		same('Canfora Luciano', 'Luciano Canfora');
		same('Steinbeck John', 'John Steinbeck');
		same('Horine, Greg', 'Greg Horine');
		same('Andric Ivo', 'Ivo Andrić');
	});

	it('matches initials however they are spaced', () => {
		same('J.K. Rowling', 'J. K. Rowling');
		same('JK Rowling', 'J. K. Rowling');
		same('Rowling, J. K.', 'J.K. Rowling');
	});

	it('ignores hyphens and apostrophes inside names', () => {
		same('Jean-Paul Sartre', 'Jean Paul Sartre');
		same('Flannery O’Connor', "Flannery O'Connor");
		same("Flannery O'Connor", 'Flannery OConnor');
	});

	it('keeps different people apart', () => {
		differ('John Smith', 'John Smithson');
		differ('Lev Tolstoj', 'Lev Nikolaevič Tolstoj');
		differ('Anne Brontë', 'Emily Brontë');
	});

	it('gives an empty key for a name with no letters or digits', () => {
		expect(personNameKey('  ')).toBe('');
		expect(personNameKey('.,-')).toBe('');
	});
});
