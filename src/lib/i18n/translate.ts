import { en, it, type MessageKey } from './messages.ts';
import { DEFAULT_LOCALE, type Locale } from './locale.ts';

const MESSAGES: Record<Locale, Record<MessageKey, string>> = { en, it };

/** The text for a key in a language, with {name} placeholders filled; English when missing */
export function translate(locale: Locale, key: MessageKey, params?: Record<string, string | number>): string {
	const text = MESSAGES[locale]?.[key] ?? MESSAGES[DEFAULT_LOCALE][key] ?? key;
	if (!params) return text;
	return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole));
}
