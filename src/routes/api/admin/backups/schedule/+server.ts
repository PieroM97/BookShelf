/**
 * PUT /api/admin/backups/schedule - automatic backups (admin only)
 *
 * Body: { intervalHours: 0 | 6 | 12 | 24 | 168, includeEbooks: boolean, retention: 1-100 }
 */
import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getBackupSchedule, httpStatusOf, saveBackupSchedule } from '#lib/server/services/backupService.ts';

export const PUT: RequestHandler = async ({ locals, request }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Admin access required');
	const body = (await request.json().catch(() => null)) as { intervalHours?: unknown; includeEbooks?: unknown; retention?: unknown } | null;
	if (!body || typeof body.intervalHours !== 'number' || typeof body.retention !== 'number' || typeof body.includeEbooks !== 'boolean') {
		throw error(400, 'Send intervalHours, includeEbooks and retention');
	}
	try {
		await saveBackupSchedule({ intervalHours: body.intervalHours, includeEbooks: body.includeEbooks, retention: body.retention });
	} catch (e) {
		const status = httpStatusOf(e);
		if (status) throw error(status, (e as Error).message);
		throw e;
	}
	return json({ schedule: await getBackupSchedule() });
};
