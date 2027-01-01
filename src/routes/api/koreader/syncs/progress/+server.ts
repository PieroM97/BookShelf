/**
 * KOReader Progress Sync
 *
 * PUT /api/koreader/syncs/progress - Update reading progress
 *
 * Headers:
 *   x-auth-user: KOReader username
 *   x-auth-key: MD5 hash of KOReader password
 *
 * Body:
 *   {
 *     "document": "md5-hash-of-document",
 *     "progress": "location-string",
 *     "percentage": 0.45,
 *     "device": "device-name",
 *     "device_id": "device-id"
 *   }
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	authenticateKoreader,
	koreaderAuthFailure,
	saveProgress,
	type KoreaderProgressData
} from '#lib/server/services/koreaderService.ts';

export const PUT: RequestHandler = async ({ request }) => {
	const auth = await authenticateKoreader(request);
	if (!auth.ok) return koreaderAuthFailure(auth);

	let data: KoreaderProgressData;
	try {
		data = await request.json();
	} catch {
		return json({ message: 'Invalid JSON' }, { status: 400 });
	}

	if (!data.document) {
		return json({ message: 'Missing document hash' }, { status: 400 });
	}

	// KOReader always sends both; a push without them must not overwrite a real position
	if (typeof data.percentage !== 'number' || data.progress === undefined || data.progress === null) {
		return json({ message: 'Missing progress or percentage' }, { status: 400 });
	}

	const result = await saveProgress(auth.userId, {
		document: data.document,
		progress: String(data.progress), // A page can arrive as a number, 0 included
		percentage: data.percentage,
		device: data.device || 'unknown',
		device_id: data.device_id || 'unknown',
		timestamp: data.timestamp
	});

	return json(result);
};
