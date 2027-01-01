/**
 * POST /api/admin/backups/[name]/restore - restore a backup (admin only)
 *
 * Runs in the background: checks the archive, takes a pre-restore backup and stages the files.
 * The swap happens at the next start; GET /api/admin/backups reports progress and the pending restore.
 */
import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { httpStatusOf, startRestore } from '#lib/server/services/backupService.ts';

export const POST: RequestHandler = async ({ locals, params }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Admin access required');
	try {
		const job = startRestore(params.name);
		return json({ job }, { status: 202 });
	} catch (e) {
		const status = httpStatusOf(e);
		if (status) throw error(status, (e as Error).message);
		throw e;
	}
};
