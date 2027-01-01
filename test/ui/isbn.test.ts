import { describe, it, expect } from 'vitest';
import { isbn13FromBarcode, isbn13To10, toIsbn13 } from '#lib/utils/isbn.ts';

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

	it('accepts an "ISBN" prefix and the dashes a copied ISBN may carry', () => {
		expect(toIsbn13('ISBN 978-0-306-40615-7')).toBe('9780306406157');
		expect(toIsbn13('isbn-13: 9780306406157')).toBe('9780306406157');
		expect(toIsbn13('ISBN-10: 0-306-40615-2')).toBe('9780306406157');
		expect(toIsbn13('978\u20100\u2011306\u201340615\u20147')).toBe('9780306406157');
	});

	it('does not read digits out of other text', () => {
		expect(toIsbn13('book 0306406152')).toBeNull();
		expect(toIsbn13('0306406152 ISBN')).toBeNull();
	});

	it('rejects invalid ISBNs and non-book codes', () => {
		expect(toIsbn13('0306406153')).toBeNull();
		expect(toIsbn13('9780306406158')).toBeNull();
		expect(toIsbn13('4006381333931')).toBeNull();
		expect(toIsbn13('')).toBeNull();
		expect(toIsbn13('hello')).toBeNull();
	});
});

describe('isbn13To10', () => {
	it('gives the ISBN-10 of a 978 ISBN, X check digit included', () => {
		expect(isbn13To10('9780306406157')).toBe('0306406152');
		expect(isbn13To10('9780804429573')).toBe('080442957X');
	});

	it('is null for 979 ISBNs, which have no ISBN-10', () => {
		expect(isbn13To10('9791090636071')).toBeNull();
	});
});
