import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { accountHref } from '#lib/utils/accountSections.ts';

/** Widgets moved to the Sharing section of the account area */
export const load: PageServerLoad = async () => {
	throw redirect(301, accountHref('sharing', 'widgets'));
};
