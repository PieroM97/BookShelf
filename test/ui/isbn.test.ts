import { describe, it, expect } from 'vitest';
import { isbn13FromBarcode, toIsbn13 } from '#lib/utils/isbn.ts';

describe('isbn13FromBarcode', () => {
	it('accepts a book barcode with a valid check digit', () => {
		expect(isbn13FromBarcode('9780306406157')).toBe('9780306406157');
		expect(isbn13FromBarcode('9791090636071')).toBe('9791090636071');
	});

	it('rejects a wrong check digit', () => {
		expect(isbn13FromBarcode('9780306406158')).toBeNull();
	});

	it('ignores barcodes that are not books', () => {
		expect(isbn13FromBarcode('4006381333931')).toBeNull();
	});

	it('drops a 2- or 5-digit price add-on after the ISBN', () => {
		expect(isbn13FromBarcode('978030640615712')).toBe('9780306406157');
		expect(isbn13FromBarcode('978030640615751299')).toBe('9780306406157');
		expect(isbn13FromBarcode('9780306406157 51299')).toBe('9780306406157');
	});

	it('rejects empty, short and non-numeric input', () => {
		expect(isbn13FromBarcode('')).toBeNull();
		expect(isbn13FromBarcode('abc')).toBeNull();
		expect(isbn13FromBarcode('978030640615')).toBeNull();
		expect(isbn13FromBarcode('97803064061571')).toBeNull();
	});
});

describe('toIsbn13', () => {
	it('keeps a typed ISBN-13, with or without hyphens', () => {
		expect(toIsbn13('978-0-306-40615-7')).toBe('9780306406157');
		expect(toIsbn13('9780306406157')).toBe('9780306406157');
	});

	it('converts a typed ISBN-10, lowercase x included', () => {
		expect(toIsbn13(' 0306406152 ')).toBe('9780306406157');
		expect(toIsbn13('0-8044-2957-x')).toBe('9780804429573');
	});

	it('rejects invalid ISBNs and non-book codes', () => {
		expect(toIsbn13('0306406153')).toBeNull();
		expect(toIsbn13('9780306406158')).toBeNull();
		expect(toIsbn13('4006381333931')).toBeNull();
		expect(toIsbn13('')).toBeNull();
		expect(toIsbn13('hello')).toBeNull();
	});
});
