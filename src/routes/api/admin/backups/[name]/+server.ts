/**
 * One backup archive (admin only)
 *
 * GET    /api/admin/backups/[name] - download it
 * DELETE /api/admin/backups/[name] - delete it
 *
 * Only names BookShelf gives its backups are accepted, held inside the backups folder.
 */
import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createReadStream } from 'fs';
import { stat } from 'fs/promises';
import { Readable } from 'stream';
import { backupPath, deleteBackup, httpStatusOf } from '#lib/server/services/backupService.ts';

export const GET: RequestHandler = async ({ locals, params }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Admin access required');
	const path = backupPath(params.name);
	if (!path) throw error(400, 'Not a backup file name');
	const st = await stat(path).catch(() => null);
	if (!st?.isFile()) throw error(404, 'Backup not found');

	const stream = Readable.toWeb(createReadStream(path)) as unknown as ReadableStream<Uint8Array>;
	return new Response(stream, {
		headers: {
			'Content-Type': 'application/gzip',
			'Content-Length': String(st.size),
			'Content-Disposition': `attachment; filename="${params.name}"`,
			'Cache-Control': 'no-store'
		}
	});
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.user || locals.user.role !== 'admin') throw error(403, 'Admin access required');
	try {
		await deleteBackup(params.name);
		return json({ success: true });
	} catch (e) {
		const status = httpStatusOf(e);
		if (status) throw error(status, (e as Error).message);
		throw e;
	}
};
