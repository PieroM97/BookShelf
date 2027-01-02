import type { PageServerLoad } from './$types';
import { error } from '@sveltejs/kit';
import { getCountryBookCards } from '#lib/server/services/libraryOverviewService.ts';
import { getAbsLinkBaseUrl } from '#lib/server/services/absService.ts';
import { isCurrentCountryCode } from '#lib/utils/countries.ts';

/** Every book of the viewer's library by an author from the country, in the home map row's order */
export const load: PageServerLoad = async ({ params, locals }) => {
	const code = params.code.toUpperCase();
	if (!isCurrentCountryCode(code)) throw error(404, 'Country not found');
	if (!locals.user) throw error(401, 'Unauthorized');

	const [books, absBaseUrl] = await Promise.all([getCountryBookCards(locals.user.id, code), getAbsLinkBaseUrl()]);
	return { code, books, absBaseUrl };
};
