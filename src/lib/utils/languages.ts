/**
 * Book languages are stored as English names ('Italian'), but EPUB files, imports and metadata
 * providers also bring ISO codes ('it', 'ita', 'it-IT') and native names ('Italiano').
 * normalizeLanguage folds all of them into one name, so the Languages page and the Books
 * filter count them as one language. No server-only imports: the client uses it too.
 */

/** ISO 639-1, 639-2/T and 639-2/B codes → stored name */
export const LANGUAGE_CODE_NAMES: Record<string, string> = {
	en: 'English', eng: 'English',
	es: 'Spanish', spa: 'Spanish',
	fr: 'French', fra: 'French', fre: 'French',
	de: 'German', deu: 'German', ger: 'German',
	it: 'Italian', ita: 'Italian',
	pt: 'Portuguese', por: 'Portuguese',
	ru: 'Russian', rus: 'Russian',
	ja: 'Japanese', jpn: 'Japanese',
	zh: 'Chinese', zho: 'Chinese', chi: 'Chinese',
	ko: 'Korean', kor: 'Korean',
	ar: 'Arabic', ara: 'Arabic',
	hi: 'Hindi', hin: 'Hindi',
	nl: 'Dutch', nld: 'Dutch', dut: 'Dutch',
	sv: 'Swedish', swe: 'Swedish',
	pl: 'Polish', pol: 'Polish'
};

/** Names in the language itself, and the Italian ones a form may have saved, → stored name */
const OTHER_NAMES: Record<string, string> = {
	inglese: 'English',
	'español': 'Spanish', espanol: 'Spanish', spagnolo: 'Spanish',
	'français': 'French', francais: 'French', francese: 'French',
	deutsch: 'German', tedesco: 'German',
	italiano: 'Italian',
	'português': 'Portuguese', portugues: 'Portuguese', portoghese: 'Portuguese',
	'русский': 'Russian', russo: 'Russian',
	'日本語': 'Japanese', giapponese: 'Japanese',
	'中文': 'Chinese', cinese: 'Chinese',
	'한국어': 'Korean', coreano: 'Korean',
	'العربية': 'Arabic', arabo: 'Arabic',
	nederlands: 'Dutch', olandese: 'Dutch',
	svenska: 'Swedish', svedese: 'Swedish',
	polski: 'Polish', polacco: 'Polish'
};

const STORED_NAMES = new Map(
	[...new Set(Object.values(LANGUAGE_CODE_NAMES)), 'Other'].map((name) => [name.toLowerCase(), name])
);

/** The stored name for a language value; another value stays as given (trimmed); empty → null */
export function normalizeLanguage(value: string | null | undefined): string | null {
	const raw = value?.trim();
	if (!raw) return null;
	const lower = raw.toLowerCase();
	const known = STORED_NAMES.get(lower) ?? OTHER_NAMES[lower];
	if (known) return known;
	// A code, with or without a region: 'it', 'ita', 'it-IT', 'pt_BR'
	const code = /^([a-z]{2,3})(?:[-_][a-z0-9]{2,8})*$/.exec(lower)?.[1];
	return (code && LANGUAGE_CODE_NAMES[code]) || raw;
}

/** A stored name this app knows ('Italian'), not 'Other' or a value kept as given ('und', 'Esperanto') */
export function isKnownLanguage(name: string | null): name is string {
	return name !== null && name !== 'Other' && STORED_NAMES.get(name.toLowerCase()) === name;
}

/**
 * ISBN prefixes (EAN prefix + registration group) whose books are in one language. A group is the
 * country or language area of the publisher, not of the text, so this is a guess: an English
 * edition from an Italian publisher still reads 978-88. Groups with several languages (India,
 * Switzerland, Belgium as a whole, former Yugoslavia) are left out.
 */
const ISBN_GROUP_LANGUAGES: Record<string, string> = {
	'9780': 'English', '9781': 'English', '9798': 'English',
	'9782': 'French', '97910': 'French',
	'9783': 'German',
	'9784': 'Japanese',
	'9785': 'Russian',
	'9787': 'Chinese', '978957': 'Chinese', '978986': 'Chinese', '978962': 'Chinese', '978988': 'Chinese',
	'97883': 'Polish',
	'97884': 'Spanish', '978950': 'Spanish', '978987': 'Spanish', '978956': 'Spanish', '978958': 'Spanish',
	'978959': 'Spanish', '978968': 'Spanish', '978970': 'Spanish', '978607': 'Spanish', '978980': 'Spanish',
	'978612': 'Spanish', '9789972': 'Spanish', '9789974': 'Spanish', '9789978': 'Spanish', '9789942': 'Spanish',
	'9789945': 'Spanish', '9789968': 'Spanish', '9789962': 'Spanish',
	'97885': 'Portuguese', '97865': 'Portuguese', '978972': 'Portuguese', '978989': 'Portuguese',
	'97888': 'Italian', '97912': 'Italian',
	'97889': 'Korean', '97911': 'Korean',
	'97890': 'Dutch', '97894': 'Dutch',
	'97891': 'Swedish',
	'978977': 'Arabic', '9789953': 'Arabic', '978614': 'Arabic', '978603': 'Arabic', '9789960': 'Arabic',
	'9789957': 'Arabic', '9789948': 'Arabic', '9789933': 'Arabic'
};

/** An ISBN-10 or ISBN-13 (hyphens and spaces allowed) as 13 digits; null when it is neither */
export function isbnAs13(isbn: string | null | undefined): string | null {
	const clean = (isbn ?? '').replace(/[\s-]/g, '').toUpperCase();
	if (/^97[89]\d{10}$/.test(clean)) return clean;
	// ISBN-10: its first 9 digits after 978 (the check digit changes, the group does not)
	if (/^\d{9}[\dX]$/.test(clean)) return `978${clean.slice(0, 9)}0`;
	return null;
}

/** The language of an ISBN's registration group ('978-88-…' → 'Italian'); null when the group has none */
export function languageFromIsbn(isbn: string | null | undefined): string | null {
	const digits = isbnAs13(isbn);
	if (!digits) return null;
	for (let length = 7; length >= 4; length--) {
		const language = ISBN_GROUP_LANGUAGES[digits.slice(0, length)];
		if (language) return language;
	}
	return null;
}

/** The two-letter code of a stored name ('Italian' → 'it'); null for a name with none */
export function languageShortCode(name: string): string | null {
	return Object.entries(LANGUAGE_CODE_NAMES).find(([code, n]) => code.length === 2 && n === name)?.[0] ?? null;
}

/** The Books filter's value for books with no language */
export const NO_LANGUAGE = 'none';
