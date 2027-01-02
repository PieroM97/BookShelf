/**
 * An author's photo from English Wikipedia, only when the match is confident: the article is
 * titled with the author's name (directly, through a redirect that only fixes accents, case or
 * punctuation, or as "Name (author)" and the like), is not a disambiguation page, and its
 * introduction describes a writer.
 * A wrong person's photo is worse than none.
 */
import { fetchLookupJson, describeLookupError, matchKey, type LookupResult } from './lookupResult';

const WIKI_API = 'https://en.wikipedia.org/w/api.php';
const QUALIFIERS = ['author', 'writer', 'novelist', 'poet'];

const WRITING_OCCUPATION_RE =
	/\b(writers?|novelists?|authors?|poets?|playwrights?|dramatists?|essayists?|journalists?|screenwriters?|cartoonists?|illustrators?|lyricists?|biographers?|historians?|philosophers?|comics artists?)\b/i;

interface WikiQueryResponse {
	query?: {
		pages?: Record<
			string,
			{
				missing?: string;
				title?: string;
				extract?: string;
				fullurl?: string;
				thumbnail?: { source?: string };
				pageprops?: { disambiguation?: string; wikibase_item?: string };
			}
		>;
	};
}

export interface AuthorPhoto {
	imageUrl: string;
	wikipediaUrl: string;
}

/**
 * True when a Wikipedia article title names the author: the title without a trailing
 * "(qualifier)" equals the name, accents, case and punctuation aside. A redirect to any other
 * title (the author's best-known book, a spouse, a shared pseudonym) does not count.
 */
export function titleNamesAuthor(title: string, name: string): boolean {
	return matchKey(title.replace(/\s*\([^)]*\)\s*$/, '')) === matchKey(name);
}

/** True when a Wikipedia introduction names a writing occupation (whole words) */
export function isWritingOccupation(intro: string): boolean {
	return WRITING_OCCUPATION_RE.test(intro);
}

export interface AuthorArticle {
	title: string;
	url: string;
	thumbnail: string | null;
	wikibaseItem: string | null;
}

/**
 * The author's English Wikipedia article, only when the match is confident (see the file
 * comment); null when there is none. Throws when Wikipedia cannot be reached. Shared by the
 * photo lookup and the country lookup.
 */
export async function findAuthorArticle(name: string): Promise<AuthorArticle | null> {
	const trimmed = name.trim().replace(/\s+/g, ' ');
	if (!trimmed) return null;

	for (const title of [trimmed, ...QUALIFIERS.map((q) => `${trimmed} (${q})`)]) {
		const params = new URLSearchParams({
			action: 'query',
			titles: title,
			redirects: '1',
			prop: 'extracts|pageimages|info|pageprops',
			exintro: '1',
			explaintext: '1',
			exsentences: '3',
			pithumbsize: '400',
			inprop: 'url',
			format: 'json'
		});
		const response = await fetchLookupJson<WikiQueryResponse>(`${WIKI_API}?${params}`);
		const page = Object.values(response.query?.pages ?? {})[0];
		if (!page || page.missing !== undefined || page.pageprops?.disambiguation !== undefined) continue;
		if (!titleNamesAuthor(page.title ?? '', trimmed)) continue;
		if (!isWritingOccupation(page.extract ?? '')) continue;
		if (!page.fullurl) continue;
		return {
			title: page.title ?? trimmed,
			url: page.fullurl,
			thumbnail: page.thumbnail?.source ?? null,
			wikibaseItem: page.pageprops?.wikibase_item ?? null
		};
	}
	return null;
}

export async function findAuthorPhoto(name: string): Promise<LookupResult<AuthorPhoto>> {
	try {
		const article = await findAuthorArticle(name);
		// The writer's article is found: no picture there means no photo, not a namesake's
		if (!article?.thumbnail) return { status: 'no_match' };
		return { status: 'found', value: { imageUrl: article.thumbnail, wikipediaUrl: article.url } };
	} catch (err) {
		return { status: 'failed', error: describeLookupError(err) };
	}
}
