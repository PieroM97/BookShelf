import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { getAbsLinkBaseUrl } from '#lib/server/services/absService.ts';
import { getConnection, getSyncCadence, getUnplacedCount, toConnectionView } from '#lib/server/services/absConnectionService.ts';
import { secretBoxRefusal } from '#lib/server/services/secretBox.ts';
import { getHardcoverConnectionView } from '#lib/server/services/hardcoverConnectionService.ts';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	// Audiobookshelf card (2.36.0): every role but guest, only when the admin has set ABS up
	const absBaseUrl = await getAbsLinkBaseUrl();
	let absCard = null;
	if (absBaseUrl && locals.user.role !== 'guest') {
		const [conn, cadence, unplaced] = await Promise.all([
			getConnection(locals.user.id),
			getSyncCadence(),
			getUnplacedCount(locals.user.id)
		]);
		absCard = {
			available: true,
			baseUrl: absBaseUrl,
			secretAvailable: secretBoxRefusal() === null,
			connection: toConnectionView(conn),
			cadence,
			unplaced
		};
	}

	// Hardcover card: every role but guest (each member syncs their own Hardcover library)
	const hardcoverCard =
		locals.user.role !== 'guest' ? { connection: await getHardcoverConnectionView(locals.user.id, locals.user.role), secretAvailable: secretBoxRefusal() === null } : null;

	return { absCard, hardcoverCard };
};
