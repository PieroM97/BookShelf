/**
 * Account Password API
 * POST /api/account/password - Change password
 */

import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { changePassword } from '#lib/server/services/userService.ts';

export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	if (!locals.user) {
		throw error(401, 'Not authenticated');
	}

	const body = await request.json();
	const { currentPassword, newPassword } = body;

	if (!currentPassword || !newPassword) {
		throw error(400, 'Current password and new password are required');
	}

	const result = await changePassword(locals.user.id, currentPassword, newPassword, cookies.get('session'));

	if (!result.success) {
		throw error(400, result.error || 'Failed to change password');
	}

	const message = result.signedOut
		? `Password changed. Signed out ${result.signedOut} other ${result.signedOut === 1 ? 'session' : 'sessions'}.`
		: 'Password changed successfully';
	return json({ success: true, message, signedOut: result.signedOut ?? 0 });
};
