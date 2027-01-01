/**
 * Admin User API (single user)
 * GET /api/admin/users/:id - Get user details
 * PATCH /api/admin/users/:id - Update user ({ action: 'unlock' | 'verifyEmail' } for those actions)
 * DELETE /api/admin/users/:id - Delete user
 */

import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getUserById, updateUser, deleteUser, unlockUser, verifyUserEmail } from '#lib/server/services/userService.ts';
import { deleteUserSessions } from '#lib/server/services/authService.ts';

export const GET: RequestHandler = async ({ params, locals }) => {
	// Check admin permission
	if (!locals.user || locals.user.role !== 'admin') {
		throw error(403, 'Admin access required');
	}

	const id = parseInt(params.id);
	if (isNaN(id)) {
		throw error(400, 'Invalid user ID');
	}

	const user = await getUserById(id);
	if (!user) {
		throw error(404, 'User not found');
	}

	return json({ user });
};

export const PATCH: RequestHandler = async ({ params, request, locals, cookies }) => {
	// Check admin permission
	if (!locals.user || locals.user.role !== 'admin') {
		throw error(403, 'Admin access required');
	}

	const id = parseInt(params.id);
	if (isNaN(id)) {
		throw error(400, 'Invalid user ID');
	}

	// Read once: a second request.json() throws, which made every edit of your own account fail
	const body = await request.json();

	// Prevent admin from changing their own role
	if (locals.user.id === id && body.role && body.role !== locals.user.role) {
		throw error(400, 'Cannot change your own role');
	}

	// Handle unlock action
	if (body.action === 'unlock') {
		const result = await unlockUser(id);
		if (!result.success) {
			throw error(400, result.error || 'Failed to unlock user');
		}
		return json({ success: true, message: 'User unlocked' });
	}

	// Mark the email verified, for an account no verification email can reach
	if (body.action === 'verifyEmail') {
		const result = await verifyUserEmail(id);
		if (!result.success) {
			throw error(400, result.error || 'Failed to verify email');
		}
		return json({ success: true, message: 'Email marked as verified' });
	}

	const { username, email, password, role, firstName, lastName } = body;

	const result = await updateUser(id, {
		username,
		email,
		password,
		role,
		firstName,
		lastName
	});

	if (!result.success) {
		throw error(400, result.error || 'Failed to update user');
	}

	// A new password signs the account out everywhere (an admin setting their own keeps this browser)
	if (password) {
		await deleteUserSessions(id, locals.user.id === id ? cookies.get('session') : undefined);
	}

	return json({ success: true, user: result.user });
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	// Check admin permission
	if (!locals.user || locals.user.role !== 'admin') {
		throw error(403, 'Admin access required');
	}

	const id = parseInt(params.id);
	if (isNaN(id)) {
		throw error(400, 'Invalid user ID');
	}

	// Prevent admin from deleting themselves
	if (locals.user.id === id) {
		throw error(400, 'Cannot delete your own account');
	}

	const result = await deleteUser(id);
	if (!result.success) {
		throw error(400, result.error || 'Failed to delete user');
	}

	return json({ success: true, message: 'User deleted' });
};
