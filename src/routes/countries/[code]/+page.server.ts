import type { PageServerLoad } from './$types';
import { error } from '@sveltejs/kit';
import { getBooksByAuthorCountry } from '#lib/server/services/libraryOverviewService.ts';
import { getBooksCardData } from '#lib/server/services/bookService.ts';
import { getAbsLinkBaseUrl } from '#lib/server/services/absService.ts';
import { isCurrentCountryCode } from '#lib/utils/countries.ts';

/** Every book of the viewer's library by an author from the country, in the home map row's order */
export const load: PageServerLoad = async ({ params, locals }) => {
	const code = params.code.toUpperCase();
	if (!isCurrentCountryCode(code)) throw error(404, 'Country not found');
	if (!locals.user) throw error(401, 'Unauthorized');

	const ids = await getBooksByAuthorCountry(locals.user.id, code);
	const [books, absBaseUrl] = await Promise.all([getBooksCardData(ids, locals.user.id), getAbsLinkBaseUrl()]);
	return { code, books, absBaseUrl };
};
