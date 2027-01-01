/**
 * The metadata provider switches, API keys and Audible store saved on Admin → Settings → Metadata,
 * applied to the provider registry before each use (search, details, the provider list) and
 * written by PUT /api/metadata/providers.
 */
import { getMetadataProviderSettings, setSettings } from '#lib/server/services/settingsService.ts';
import { metadataProviders, type AudibleProviderConfig } from './index';

const AUDIBLE_DOMAINS: readonly NonNullable<AudibleProviderConfig['domain']>[] = ['com', 'co.uk', 'de', 'fr', 'it', 'es', 'ca', 'com.au', 'co.jp', 'in'];

function audibleDomain(value: string): NonNullable<AudibleProviderConfig['domain']> {
	return (AUDIBLE_DOMAINS as readonly string[]).includes(value) ? (value as NonNullable<AudibleProviderConfig['domain']>) : 'com';
}

export async function applyStoredProviderSettings(): Promise<void> {
	const s = await getMetadataProviderSettings();
	metadataProviders.configure({
		googlebooks: { enabled: s.googlebooks.enabled, priority: 1, apiKey: s.googlebooks.apiKey },
		openlibrary: { enabled: s.openlibrary.enabled, priority: 2 },
		hardcover: { enabled: s.hardcover.enabled, priority: 3, apiKey: s.hardcover.apiKey },
		comicvine: { enabled: s.comicvine.enabled, priority: 4, apiKey: s.comicvine.apiKey },
		audible: { enabled: s.audible.enabled, priority: 5, domain: audibleDomain(s.audible.domain) }
	});
}

export interface ProviderSettingsInput {
	googlebooks?: { enabled?: unknown; apiKey?: unknown };
	openlibrary?: { enabled?: unknown };
	hardcover?: { enabled?: unknown; apiKey?: unknown };
	comicvine?: { enabled?: unknown; apiKey?: unknown };
	audible?: { enabled?: unknown; domain?: unknown };
}

/**
 * Saves the fields given (others keep their saved value) and applies the result. Returns an
 * error message for a field of the wrong type instead of saving anything.
 */
export async function saveProviderSettings(input: ProviderSettingsInput): Promise<string | null> {
	const values: Record<string, string> = {};
	for (const name of ['googlebooks', 'openlibrary', 'hardcover', 'comicvine', 'audible'] as const) {
		const given = input[name] as Record<string, unknown> | undefined;
		if (given === undefined) continue;
		if (typeof given !== 'object' || given === null) return `${name} must be an object`;
		if (given.enabled !== undefined) {
			if (typeof given.enabled !== 'boolean') return `${name}.enabled must be true or false`;
			values[`metadata.${name}_enabled`] = String(given.enabled);
		}
		if ('apiKey' in given && name !== 'openlibrary' && name !== 'audible') {
			if (typeof given.apiKey !== 'string') return `${name}.apiKey must be a string`;
			values[`metadata.${name}_api_key`] = given.apiKey.trim();
		}
		if (name === 'audible' && given.domain !== undefined) {
			if (typeof given.domain !== 'string' || !(AUDIBLE_DOMAINS as readonly string[]).includes(given.domain)) {
				return `audible.domain must be one of: ${AUDIBLE_DOMAINS.join(', ')}`;
			}
			values['metadata.audible_domain'] = given.domain;
		}
	}
	await setSettings(values as Parameters<typeof setSettings>[0]);
	await applyStoredProviderSettings();
	return null;
}
