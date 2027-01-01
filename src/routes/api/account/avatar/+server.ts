/**
 * Profile photo of the signed-in user
 * POST   /api/account/avatar - multipart field "avatar" (already cropped to a square by the browser)
 * DELETE /api/account/avatar - back to the initial circle
 */

import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { AVATAR_MAX_BYTES, AvatarError, removeUserAvatar, setUserAvatar } from '#lib/server/services/avatarService.ts';

// Room for the multipart boundaries and headers around the file itself
const MAX_BODY_BYTES = AVATAR_MAX_BYTES + 64 * 1024;

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		throw error(401, 'Not authenticated');
	}

	// Turn away a body that can't be a valid photo before parsing it (BODY_SIZE_LIMIT may be far higher)
	if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
		throw error(413, 'Profile photo is too large (max 10 MB)');
	}

	const formData = await request.formData().catch(() => null);
	const file = formData?.get('avatar');
	if (!(file instanceof File) || file.size === 0) {
		throw error(400, 'No photo provided');
	}
	if (file.size > AVATAR_MAX_BYTES) {
		throw error(400, 'Profile photo is too large (max 10 MB)');
	}

	try {
		const avatarPath = await setUserAvatar(locals.user.id, Buffer.from(await file.arrayBuffer()));
		return json({ avatarPath });
	} catch (err) {
		if (err instanceof AvatarError) {
			throw error(400, err.message);
		}
		console.error('Profile photo upload failed:', err);
		throw error(500, 'Failed to save profile photo');
	}
};

export const DELETE: RequestHandler = async ({ locals }) => {
	if (!locals.user) {
		throw error(401, 'Not authenticated');
	}

	try {
		await removeUserAvatar(locals.user.id);
		return json({ avatarPath: null });
	} catch (err) {
		console.error('Profile photo removal failed:', err);
		throw error(500, 'Failed to remove profile photo');
	}
};
