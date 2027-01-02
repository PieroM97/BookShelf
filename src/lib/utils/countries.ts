/**
 * Countries as ISO 3166-1 alpha-2 codes (upper case), named in the interface language.
 * Client-safe: the author edit form and the home map both use it.
 */

const CODE = /^[A-Za-z]{2}$/;

// Codes Intl names that are not countries: unions, pseudo-locales, unknown region, ISO exceptional reservations
const NOT_COUNTRIES = new Set(['AC', 'CP', 'CQ', 'DG', 'EA', 'EU', 'EZ', 'IC', 'QO', 'TA', 'UN', 'XA', 'XB', 'ZZ']);

/**
 * True for the code of a country today. Withdrawn codes (SU, YU, DD, CS) and aliases (FX, UK)
 * are canonicalised by Intl.Locale to another region, so they are refused: they match no map
 * shape and would show as a second "Russia" or "France".
 */
export function isCurrentCountryCode(code: string): boolean {
	if (!/^[A-Z]{2}$/.test(code) || NOT_COUNTRIES.has(code)) return false;
	try {
		return new Intl.Locale(`und-${code}`).region === code;
	} catch {
		return false;
	}
}

/** Two ASCII letters, any case, trimmed → upper case, when it is a country's current code; anything else → null */
export function normalizeCountryCode(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const trimmed = value.trim();
	if (!CODE.test(trimmed)) return null;
	const code = trimmed.toUpperCase();
	return isCurrentCountryCode(code) ? code : null;
}

function regionNames(locale: string): Intl.DisplayNames | null {
	try {
		return new Intl.DisplayNames([locale], { type: 'region', fallback: 'none' });
	} catch {
		return null;
	}
}

/** The country's name in the locale; the code itself when the runtime does not know it */
export function countryName(code: string, locale: string): string {
	try {
		return regionNames(locale)?.of(code) ?? code;
	} catch {
		return code;
	}
}

/** Every country the runtime can name, sorted by name in the locale */
export function countryOptions(locale: string): { code: string; name: string }[] {
	const names = regionNames(locale);
	if (!names) return [];
	const options: { code: string; name: string }[] = [];
	for (let a = 65; a <= 90; a++) {
		for (let b = 65; b <= 90; b++) {
			const code = String.fromCharCode(a, b);
			if (!isCurrentCountryCode(code)) continue;
			const name = names.of(code);
			if (name && name !== code) options.push({ code, name });
		}
	}
	return options.sort((x, y) => x.name.localeCompare(y.name, locale));
}
