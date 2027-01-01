/**
 * The newest release of this fork on GitHub, for the update banner. The server asks and
 * remembers the answer, so pages keep CSP connect-src 'self' and GitHub gets a few requests a
 * day from the server instead of one from every browser.
 */
import { APP_CONFIG } from '#lib/config/app.ts';

export interface LatestRelease {
	version: string;
	url: string;
}

const FOUND_TTL = 6 * 60 * 60 * 1000;
const FAILED_TTL = 60 * 60 * 1000;

let cached: { at: number; value: LatestRelease | null } | null = null;

/** The latest release, at most one GitHub request every few hours; null when GitHub can't be reached */
export async function getLatestRelease(now = Date.now()): Promise<LatestRelease | null> {
	if (cached && now - cached.at < (cached.value ? FOUND_TTL : FAILED_TTL)) return cached.value;

	let value: LatestRelease | null = null;
	try {
		const res = await fetch(`https://api.github.com/repos/${APP_CONFIG.repository}/releases/latest`, {
			headers: { Accept: 'application/vnd.github+json', 'User-Agent': `BookShelf/${APP_CONFIG.version}` },
			signal: AbortSignal.timeout(5000)
		});
		if (res.ok) {
			const data = (await res.json()) as { tag_name?: unknown; html_url?: unknown };
			const version = typeof data.tag_name === 'string' ? data.tag_name.replace(/^v/, '') : '';
			if (/^\d+\.\d+\.\d+$/.test(version)) {
				// Only a GitHub page goes into the banner's link
				const url = typeof data.html_url === 'string' && data.html_url.startsWith('https://github.com/')
					? data.html_url
					: APP_CONFIG.links.releases;
				value = { version, url };
			}
		}
	} catch {
		value = null;
	}

	cached = { at: now, value };
	return value;
}

/** For tests */
export function forgetLatestRelease(): void {
	cached = null;
}
