/**
 * Backups (admin only)
 *
 * GET  /api/admin/backups - the backups folder, the running job, a pending restore and the schedule
 * POST /api/admin/backups - start a backup in the background: { includeEbooks?: boolean }
 */
import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getBackupOverview, httpStatusOf, startManualBackup } from '#lib/server/services/backupService.ts';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Admin access required');
	return json(await getBackupOverview(), { headers: { 'Cache-Control': 'no-store' } });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Admin access required');
	const body = (await request.json().catch(() => ({}))) as { includeEbooks?: unknown };
	try {
		const job = startManualBackup(body.includeEbooks === true);
		return json({ job }, { status: 202 });
	} catch (e) {
		const status = httpStatusOf(e);
		if (status) throw error(status, (e as Error).message);
		throw e;
	}
};
