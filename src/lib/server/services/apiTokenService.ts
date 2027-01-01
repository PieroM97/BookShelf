import { db, apiTokens, users } from '#lib/server/db/index.ts';
import { eq, and, isNull } from 'drizzle-orm';
import crypto from 'crypto';
import type { AuthUser } from './authService';

const TOKEN_PREFIX = 'bks_';

/** Whether a string has the shape of an API token (it may still be unknown, expired or revoked) */
export function looksLikeApiToken(value: string): boolean {
	return value.startsWith(TOKEN_PREFIX);
}

const TOKEN_BYTES = 32;

export interface ApiTokenInfo {
	id: number;
	name: string;
	tokenPrefix: string;
	permissions: string[] | null;
	lastUsedAt: string | null;
	expiresAt: string | null;
	createdAt: string | null;
}

export interface CreateTokenResult {
	success: boolean;
	token?: string;
	tokenInfo?: ApiTokenInfo;
	error?: string;
}

function generateToken(): string {
	const randomPart = crypto.randomBytes(TOKEN_BYTES).toString('base64url');
	return TOKEN_PREFIX + randomPart;
}

function hashToken(token: string): string {
	return crypto.createHash('sha256').update(token).digest('hex');
}

function getTokenPrefix(token: string): string {
	return token.substring(0, 12);
}

export async function createToken(
	userId: number,
	name: string,
	permissions: string[] | null = null,
	expiresAt: string | null = null
): Promise<CreateTokenResult> {
	const token = generateToken();
	const hashedToken = hashToken(token);
	const prefix = getTokenPrefix(token);
	const now = new Date().toISOString();

	try {
		const result = await db.insert(apiTokens).values({
			userId,
			name,
			token: hashedToken,
			tokenPrefix: prefix,
			permissions: permissions ? JSON.stringify(permissions) : null,
			expiresAt,
			createdAt: now,
			updatedAt: now
		});

		const tokenId = result.lastInsertRowid as number;

		return {
			success: true,
			token,
			tokenInfo: {
				id: tokenId,
				name,
				tokenPrefix: prefix,
				permissions,
				lastUsedAt: null,
				expiresAt,
				createdAt: now
			}
		};
	} catch (e) {
		console.error('[apiTokenService] Failed to create token:', e);
		return {
			success: false,
			error: 'Failed to create API token'
		};
	}
}

/** The permissions a token can carry: null (the default) is full access, ["read"] read-only */
export const TOKEN_PERMISSIONS = ['read', 'write'] as const;

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** The stored JSON list, or null for full access. Unreadable data gives [] (nothing allowed), never full access. */
function parsePermissions(raw: string | null): string[] | null {
	if (raw === null) return null;
	try {
		const value: unknown = JSON.parse(raw);
		if (value === null) return null;
		return Array.isArray(value) ? value.filter((p): p is string => typeof p === 'string') : [];
	} catch {
		return [];
	}
}

/**
 * Whether a token with these permissions may make a request with this method: null allows
 * everything, "write" allows everything, "read" alone only reading (GET, HEAD, OPTIONS).
 */
export function tokenAllowsMethod(permissions: string[] | null, method: string): boolean {
	if (permissions === null || permissions.includes('write')) return true;
	return permissions.includes('read') && READ_METHODS.has(method.toUpperCase());
}

export async function validateToken(token: string): Promise<AuthUser | null> {
	return (await authenticateApiToken(token))?.user ?? null;
}

/** The token's user and what the token may do, or null when it is unknown, revoked or expired */
export async function authenticateApiToken(
	token: string
): Promise<{ user: AuthUser; permissions: string[] | null } | null> {
	if (!token.startsWith(TOKEN_PREFIX)) {
		return null;
	}

	const hashedToken = hashToken(token);

	const result = await db
		.select({
			tokenId: apiTokens.id,
			userId: apiTokens.userId,
			expiresAt: apiTokens.expiresAt,
			revokedAt: apiTokens.revokedAt,
			permissions: apiTokens.permissions,
			username: users.username,
			email: users.email,
			role: users.role,
			firstName: users.firstName,
			lastName: users.lastName,
			avatarPath: users.avatarPath
		})
		.from(apiTokens)
		.innerJoin(users, eq(apiTokens.userId, users.id))
		.where(eq(apiTokens.token, hashedToken))
		.limit(1);

	const tokenRecord = result[0];

	if (!tokenRecord) {
		return null;
	}

	if (tokenRecord.revokedAt) {
		return null;
	}

	if (tokenRecord.expiresAt && new Date(tokenRecord.expiresAt) < new Date()) {
		return null;
	}

	await db
		.update(apiTokens)
		.set({ lastUsedAt: new Date().toISOString() })
		.where(eq(apiTokens.id, tokenRecord.tokenId));

	const role = tokenRecord.role || 'member';

	return {
		user: {
			id: tokenRecord.userId,
			username: tokenRecord.username,
			email: tokenRecord.email,
			role,
			firstName: tokenRecord.firstName,
			lastName: tokenRecord.lastName,
			avatarPath: tokenRecord.avatarPath,
			isAdmin: role === 'admin'
		},
		permissions: parsePermissions(tokenRecord.permissions)
	};
}

export async function listTokens(userId: number): Promise<ApiTokenInfo[]> {
	const result = await db
		.select({
			id: apiTokens.id,
			name: apiTokens.name,
			tokenPrefix: apiTokens.tokenPrefix,
			permissions: apiTokens.permissions,
			lastUsedAt: apiTokens.lastUsedAt,
			expiresAt: apiTokens.expiresAt,
			createdAt: apiTokens.createdAt
		})
		.from(apiTokens)
		.where(and(eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)));

	return result.map((row) => ({
		...row,
		permissions: parsePermissions(row.permissions)
	}));
}

export async function getToken(tokenId: number, userId: number): Promise<ApiTokenInfo | null> {
	const result = await db
		.select({
			id: apiTokens.id,
			name: apiTokens.name,
			tokenPrefix: apiTokens.tokenPrefix,
			permissions: apiTokens.permissions,
			lastUsedAt: apiTokens.lastUsedAt,
			expiresAt: apiTokens.expiresAt,
			createdAt: apiTokens.createdAt,
			revokedAt: apiTokens.revokedAt
		})
		.from(apiTokens)
		.where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId)))
		.limit(1);

	const token = result[0];

	if (!token || token.revokedAt) {
		return null;
	}

	return {
		id: token.id,
		name: token.name,
		tokenPrefix: token.tokenPrefix,
		permissions: parsePermissions(token.permissions),
		lastUsedAt: token.lastUsedAt,
		expiresAt: token.expiresAt,
		createdAt: token.createdAt
	};
}

export async function revokeToken(
	tokenId: number,
	userId: number
): Promise<{ success: boolean; error?: string }> {
	const result = await db
		.update(apiTokens)
		.set({
			revokedAt: new Date().toISOString(),
			updatedAt: new Date().toISOString()
		})
		.where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId)));

	if (result.changes === 0) {
		return { success: false, error: 'Token not found' };
	}

	return { success: true };
}

export async function revokeAllTokens(userId: number): Promise<{ success: boolean; count: number }> {
	const result = await db
		.update(apiTokens)
		.set({
			revokedAt: new Date().toISOString(),
			updatedAt: new Date().toISOString()
		})
		.where(and(eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)));

	return { success: true, count: result.changes };
}

export async function updateTokenName(
	tokenId: number,
	userId: number,
	name: string
): Promise<{ success: boolean; error?: string }> {
	const result = await db
		.update(apiTokens)
		.set({
			name,
			updatedAt: new Date().toISOString()
		})
		.where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)));

	if (result.changes === 0) {
		return { success: false, error: 'Token not found' };
	}

	return { success: true };
}

export async function cleanExpiredTokens(): Promise<number> {
	const now = new Date().toISOString();
	const result = await db.delete(apiTokens).where(
		and(
			eq(apiTokens.expiresAt, now),
			isNull(apiTokens.revokedAt)
		)
	);
	return result.changes;
}
