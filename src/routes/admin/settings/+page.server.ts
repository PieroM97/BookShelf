import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';

/** System Settings opens on its first section; each section page checks the role itself */
export const load: PageServerLoad = async () => {
	throw redirect(302, '/admin/settings/general');
};
