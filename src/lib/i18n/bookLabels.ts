/**
 * Labels for fixed values stored on books: contributor roles and languages are saved as their
 * English ids ('Translator', 'Italian') and shown in the interface language. A value outside
 * these lists (set by an import or a metadata provider) shows as stored.
 */
import { t } from './index.ts';
import type { MessageKey } from './messages.ts';

export const AUTHOR_ROLES = ['Author', 'Co-Author', 'Editor', 'Translator', 'Illustrator', 'Contributor', 'Foreword By', 'Afterword By'] as const;

const ROLE_KEYS: Record<string, MessageKey> = {
	'Author': 'bookDetail.roleAuthor',
	'Co-Author': 'bookDetail.roleCoAuthor',
	'Editor': 'bookDetail.roleEditor',
	'Translator': 'bookDetail.roleTranslator',
	'Illustrator': 'bookDetail.roleIllustrator',
	'Contributor': 'bookDetail.roleContributor',
	'Foreword By': 'bookDetail.roleForeword',
	'Afterword By': 'bookDetail.roleAfterword'
};

export function roleLabel(role: string): string {
	const key = ROLE_KEYS[role];
	return key ? t(key) : role;
}

export const BOOK_LANGUAGES = ['English', 'Spanish', 'French', 'German', 'Italian', 'Portuguese', 'Russian', 'Japanese', 'Chinese', 'Korean', 'Arabic', 'Hindi', 'Dutch', 'Swedish', 'Polish', 'Other'] as const;

const LANGUAGE_KEYS: Record<string, MessageKey> = {
	English: 'bookEdit.langEnglish',
	Spanish: 'bookEdit.langSpanish',
	French: 'bookEdit.langFrench',
	German: 'bookEdit.langGerman',
	Italian: 'bookEdit.langItalian',
	Portuguese: 'bookEdit.langPortuguese',
	Russian: 'bookEdit.langRussian',
	Japanese: 'bookEdit.langJapanese',
	Chinese: 'bookEdit.langChinese',
	Korean: 'bookEdit.langKorean',
	Arabic: 'bookEdit.langArabic',
	Hindi: 'bookEdit.langHindi',
	Dutch: 'bookEdit.langDutch',
	Swedish: 'bookEdit.langSwedish',
	Polish: 'bookEdit.langPolish',
	Other: 'bookEdit.langOther'
};

export function languageLabel(language: string): string {
	const key = LANGUAGE_KEYS[language];
	return key ? t(key) : language;
}
