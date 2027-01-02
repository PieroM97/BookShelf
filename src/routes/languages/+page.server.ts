import type { PageServerLoad } from './$types';
import { getLanguageCounts } from '#lib/server/services/languageService.ts';

/**
 * Each language of the viewer's library with its book count; a card opens the Books list filtered
 * to it. The review list loads afterwards from /api/languages/review (it reads ebook files).
 */
export const load: PageServerLoad = async ({ locals }) => ({
	languages: await getLanguageCounts(locals.user?.id),
	signedIn: !!locals.user
});
