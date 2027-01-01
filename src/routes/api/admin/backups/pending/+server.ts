/**
 * DELETE /api/admin/backups/pending - throw away a restore waiting for a restart (admin only)
 */
import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { cancelPendingRestore, httpStatusOf } from '#lib/server/services/backupService.ts';

export const DELETE: RequestHandler = async ({ locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Admin access required');
	try {
		if (!cancelPendingRestore()) throw error(404, 'No restore is waiting');
		return json({ success: true });
	} catch (e) {
		const status = httpStatusOf(e);
		if (status) throw error(status, (e as Error).message);
		throw e;
	}
};
