import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { accountHref } from '#lib/utils/accountSections.ts';

/** The account area opens on its first section */
export const load: PageServerLoad = async () => {
	throw redirect(302, accountHref('profile'));
};
