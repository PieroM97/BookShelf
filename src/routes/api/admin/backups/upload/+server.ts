/**
 * POST /api/admin/backups/upload - add a backup archive to the backups folder (admin only)
 *
 * The body is the .tar.gz itself (not a form). The whole archive is checked before it is kept:
 * names, entry types, manifest, version and database. Archives larger than BODY_SIZE_LIMIT can be
 * copied into the backups folder by hand instead; they show up in the list.
 */
import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { httpStatusOf, saveUploadedBackup } from '#lib/server/services/backupService.ts';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Admin access required');
	if (!request.body) throw error(400, 'No file received');
	try {
		const { file, summary } = await saveUploadedBackup(request.body);
		return json({ file, summary }, { status: 201 });
	} catch (e) {
		const status = httpStatusOf(e);
		if (status) throw error(status, (e as Error).message);
		throw e;
	}
};
