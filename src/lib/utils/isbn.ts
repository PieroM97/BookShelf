/**
 * ISBN checks for the barcode scanner, safe to run in the browser. A book's barcode is an
 * EAN-13 starting with 978 or 979; a 2- or 5-digit price add-on may follow it.
 */

function ean13CheckDigit(first12: string): number {
	let sum = 0;
	for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 ? 3 : 1);
	return (10 - (sum % 10)) % 10;
}

function validIsbn13(digits: string): string | null {
	if (!/^97[89]\d{10}$/.test(digits)) return null;
	return ean13CheckDigit(digits) === Number(digits[12]) ? digits : null;
}

/** The ISBN-13 a scanned barcode carries, or null when it is not a valid book barcode */
export function isbn13FromBarcode(raw: string): string | null {
	const digits = raw.replace(/\s/g, '');
	if (!/^\d+$/.test(digits)) return null;
	if (digits.length === 13) return validIsbn13(digits);
	// EAN-13 followed by an EAN-2 or EAN-5 add-on (price, issue number)
	if (digits.length === 15 || digits.length === 18) return validIsbn13(digits.slice(0, 13));
	return null;
}

/** The ISBN-10 of the same edition for a 978 ISBN-13; null for 979, which has none */
export function isbn13To10(isbn13: string): string | null {
	if (!/^978\d{10}$/.test(isbn13)) return null;
	const first9 = isbn13.slice(3, 12);
	let sum = 0;
	for (let i = 0; i < 9; i++) sum += Number(first9[i]) * (10 - i);
	const check = (11 - (sum % 11)) % 11;
	return first9 + (check === 10 ? 'X' : String(check));
}

/**
 * A typed or pasted ISBN-10 or ISBN-13 as ISBN-13, or null when invalid. Allows spaces, any
 * kind of dash, and a leading "ISBN", "ISBN-10:" or "ISBN-13:" as printed on the copyright page.
 */
export function toIsbn13(input: string): string | null {
	const value = input
		.trim()
		.replace(/^ISBN(?:[-\s‐-―]?1[03])?\s*:?/i, '')
		.replace(/[\s\-‐-―]/g, '')
		.toUpperCase();
	if (/^\d{13}$/.test(value)) return validIsbn13(value);
	if (!/^\d{9}[\dX]$/.test(value)) return null;

	let sum = 0;
	for (let i = 0; i < 10; i++) sum += (value[i] === 'X' ? 10 : Number(value[i])) * (10 - i);
	if (sum % 11 !== 0) return null;

	const first12 = '978' + value.slice(0, 9);
	return first12 + ean13CheckDigit(first12);
}
