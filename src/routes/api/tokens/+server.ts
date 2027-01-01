import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	createToken,
	listTokens,
	revokeAllTokens,
	TOKEN_PERMISSIONS
} from '#lib/server/services/apiTokenService.ts';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}

	const tokens = await listTokens(locals.user.id);
	return json(tokens);
};

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}

	const body = await request.json();
	const { name, permissions, expiresAt } = body;

	if (!name || typeof name !== 'string' || name.trim().length === 0) {
		throw error(400, 'Token name is required');
	}

	if (name.length > 100) {
		throw error(400, 'Token name must be 100 characters or less');
	}

	let parsedExpiresAt: string | null = null;
	if (expiresAt) {
		const date = new Date(expiresAt);
		if (isNaN(date.getTime())) {
			throw error(400, 'Invalid expiration date');
		}
		if (date < new Date()) {
			throw error(400, 'Expiration date must be in the future');
		}
		parsedExpiresAt = date.toISOString();
	}

	// null = full access; otherwise a list of known permissions (["read"] = read-only)
	let parsedPermissions: string[] | null = null;
	if (permissions !== undefined && permissions !== null) {
		const known: readonly string[] = TOKEN_PERMISSIONS;
		if (!Array.isArray(permissions) || permissions.length === 0 || !permissions.every((p) => typeof p === 'string' && known.includes(p))) {
			throw error(400, `permissions must be null or a list of: ${TOKEN_PERMISSIONS.join(', ')}`);
		}
		parsedPermissions = [...new Set(permissions as string[])];
	}

	const result = await createToken(
		locals.user.id,
		name.trim(),
		parsedPermissions,
		parsedExpiresAt
	);

	if (!result.success) {
		throw error(500, result.error || 'Failed to create token');
	}

	return json(
		{
			token: result.token,
			...result.tokenInfo
		},
		{ status: 201 }
	);
};

export const DELETE: RequestHandler = async ({ locals }) => {
	if (!locals.user) {
		throw error(401, 'Unauthorized');
	}

	const result = await revokeAllTokens(locals.user.id);
	return json({ success: true, revokedCount: result.count });
};
