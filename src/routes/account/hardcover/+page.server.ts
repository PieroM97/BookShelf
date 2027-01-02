import type { PageServerLoad } from './$types';
import { error, redirect } from '@sveltejs/kit';
import { getHardcoverConnection } from '#lib/server/services/hardcoverConnectionService.ts';
import { hasPermission, Permission } from '#lib/server/services/permissionService.ts';

// The list itself comes from /api/account/hardcover/matches once the page is open: it reads
// Hardcover titles, which should not hold the page back
export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) throw redirect(302, '/login');
	if (locals.user.role === 'guest') throw error(403, 'Guests cannot use Hardcover');
	const conn = await getHardcoverConnection(locals.user.id);
	return {
		connected: !!conn,
		hcUsername: conn?.hcUsername ?? null,
		canAddBooks: hasPermission(locals.user, Permission.ADD_BOOKS)
	};
};
