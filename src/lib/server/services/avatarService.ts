/**
 * Profile photos: one small square image per user, stored under static/covers/avatars
 * (the covers volume is persisted in Docker) and served by the /covers/[...path] route.
 * The browser already crops and resizes the image; the server checks size and recognises the
 * image type from its first bytes (never from the name or the type the client declared).
 */
import { eq } from 'drizzle-orm';
import { mkdir, unlink, writeFile } from 'fs/promises';
import { basename, join, resolve } from 'path';
import { randomBytes } from 'crypto';
import { db, users } from '#lib/server/db/index.ts';
import { detectCoverImageType } from './coverService';

export const AVATAR_MAX_BYTES = 10 * 1024 * 1024;

const PUBLIC_PREFIX = '/covers/avatars/';
const DEFAULT_DIR = resolve(process.cwd(), 'static', 'covers', 'avatars');

/** A rejected upload; the message is shown to the user. */
export class AvatarError extends Error {}

/**
 * Point the user at a new photo (or none) and return the one it replaces, in one synchronous
 * transaction: two overlapping requests can't both claim the same previous file, so each file
 * written is either the current photo or handed back here to be deleted.
 */
function swapAvatarPath(userId: number, avatarPath: string | null): string | null {
	return db.transaction((tx) => {
		const row = tx.select({ avatarPath: users.avatarPath }).from(users).where(eq(users.id, userId)).get();
		tx.update(users).set({ avatarPath, updatedAt: new Date().toISOString() }).where(eq(users.id, userId)).run();
		return row?.avatarPath ?? null;
	});
}

/**
 * Delete the file behind a stored avatar path. Only a plain file name directly inside `dir`
 * is ever touched, so a tampered path cannot reach anything else. Never throws: this runs after
 * the database change, which has already succeeded; a file that can't be removed is only logged.
 */
export async function deleteAvatarFile(avatarPath: string | null, dir: string = DEFAULT_DIR): Promise<void> {
	if (!avatarPath?.startsWith(PUBLIC_PREFIX)) return;
	const name = avatarPath.slice(PUBLIC_PREFIX.length);
	if (!name || name !== basename(name) || name.startsWith('.')) return;
	try {
		await unlink(join(dir, name));
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
			console.error(`[avatar] Could not delete old profile photo ${name}:`, err);
		}
	}
}

/** Save a new profile photo for the user, replacing (and deleting) the previous one. */
export async function setUserAvatar(userId: number, data: Buffer, dir: string = DEFAULT_DIR): Promise<string> {
	if (data.length > AVATAR_MAX_BYTES) {
		throw new AvatarError('Profile photo is too large (max 10 MB)');
	}
	const extension = detectCoverImageType(data);
	if (!extension) {
		throw new AvatarError('Profile photo must be a JPG, PNG, WebP or GIF image');
	}

	await mkdir(dir, { recursive: true });
	const filename = `user_${userId}_${Date.now()}_${randomBytes(8).toString('hex')}.${extension}`;
	await writeFile(join(dir, filename), data);

	const avatarPath = `${PUBLIC_PREFIX}${filename}`;
	let previous: string | null;
	try {
		previous = swapAvatarPath(userId, avatarPath);
	} catch (err) {
		await deleteAvatarFile(avatarPath, dir); // nothing points at it
		throw err;
	}
	await deleteAvatarFile(previous, dir);

	return avatarPath;
}

/** Remove the user's profile photo: delete the file and go back to the initial circle. */
export async function removeUserAvatar(userId: number, dir: string = DEFAULT_DIR): Promise<void> {
	await deleteAvatarFile(swapAvatarPath(userId, null), dir);
}
