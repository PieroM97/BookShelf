import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { basename, dirname, join, resolve } from 'path';
import { db, users } from '#lib/server/db/index.ts';
import {
	AVATAR_MAX_BYTES,
	AvatarError,
	removeUserAvatar,
	setUserAvatar
} from '#lib/server/services/avatarService.ts';
import { deleteUser, getUserById, getUsers } from '#lib/server/services/userService.ts';
import { createUser } from '../helpers/fixtures';

// Just the signature bytes: the server recognises images by their first bytes, not by decoding them
const MAGIC = {
	webp: Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]),
	png: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]),
	jpg: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]),
	gif: Buffer.from('GIF89a')
};
const image = (kind: keyof typeof MAGIC = 'webp') => Buffer.concat([MAGIC[kind], Buffer.from('pixels')]);
const fileOf = (dir: string, avatarPath: string) => join(dir, basename(avatarPath));

let root: string;
let dir: string;

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), 'bookshelf-avatars-'));
	dir = join(root, 'avatars');
});

afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

describe('profile photo', () => {
	it('stores the file and the public path', async () => {
		const u = await createUser('avatar-store');
		const path = await setUserAvatar(u, image(), dir);

		expect(path).toMatch(/^\/covers\/avatars\/user_\d+_\d+_[0-9a-f]{16}\.webp$/);
		expect(existsSync(fileOf(dir, path))).toBe(true);
		expect((await getUserById(u))?.avatarPath).toBe(path);
	});

	it('replacing deletes the previous file', async () => {
		const u = await createUser('avatar-replace');
		const first = await setUserAvatar(u, image('png'), dir);
		const second = await setUserAvatar(u, image('jpg'), dir);

		expect(second).not.toBe(first);
		expect(existsSync(fileOf(dir, first))).toBe(false);
		expect(existsSync(fileOf(dir, second))).toBe(true);
		expect(second.endsWith('.jpg')).toBe(true);
	});

	it('removing deletes the file and clears the path', async () => {
		const u = await createUser('avatar-remove');
		const path = await setUserAvatar(u, image(), dir);
		await removeUserAvatar(u, dir);

		expect(existsSync(fileOf(dir, path))).toBe(false);
		expect((await getUserById(u))?.avatarPath).toBeNull();
	});

	it('rejects other types and oversize files', async () => {
		const u = await createUser('avatar-reject');

		const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
		await expect(setUserAvatar(u, svg, dir)).rejects.toThrow(AvatarError);
		await expect(setUserAvatar(u, Buffer.from('plain text renamed to photo.png'), dir)).rejects.toThrow(AvatarError);
		await expect(setUserAvatar(u, Buffer.alloc(0), dir)).rejects.toThrow(AvatarError);
		await expect(
			setUserAvatar(u, Buffer.concat([MAGIC.png, Buffer.alloc(AVATAR_MAX_BYTES)]), dir)
		).rejects.toThrow(AvatarError);

		expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([]);
		expect((await getUserById(u))?.avatarPath).toBeNull();
	});

	it('never deletes outside the avatars dir', async () => {
		const u = await createUser('avatar-traversal');
		const victim = join(dirname(dir), 'victim.txt');
		writeFileSync(victim, 'keep me');
		await db.update(users).set({ avatarPath: '/covers/avatars/../victim.txt' }).where(eq(users.id, u));

		await removeUserAvatar(u, dir);

		expect(existsSync(victim)).toBe(true);
		expect((await getUserById(u))?.avatarPath).toBeNull();
	});

	it('takes the file type from the bytes', async () => {
		const u = await createUser('avatar-sniff');
		expect(await setUserAvatar(u, image('gif'), dir)).toMatch(/\.gif$/);
		expect(await setUserAvatar(u, image('png'), dir)).toMatch(/\.png$/);
	});

	it('an old file that cannot be deleted does not fail the upload', async () => {
		const u = await createUser('avatar-stuck');
		mkdirSync(join(dir, 'stuck'), { recursive: true }); // unlink() on a directory fails with EISDIR
		await db.update(users).set({ avatarPath: '/covers/avatars/stuck' }).where(eq(users.id, u));

		const path = await setUserAvatar(u, image(), dir);

		expect((await getUserById(u))?.avatarPath).toBe(path);
		await expect(removeUserAvatar(u, dir)).resolves.toBeUndefined();
	});

	it('two uploads at once leave exactly the file the user ends up with', async () => {
		const u = await createUser('avatar-race');
		await setUserAvatar(u, image('png'), dir);

		await Promise.all([setUserAvatar(u, image('jpg'), dir), setUserAvatar(u, image('gif'), dir)]);

		const stored = (await getUserById(u))?.avatarPath;
		expect(stored).toBeTruthy();
		expect(readdirSync(dir)).toEqual([basename(stored!)]);
	});

	it('an upload racing a removal leaves no file the database does not point to', async () => {
		const u = await createUser('avatar-race-remove');
		await setUserAvatar(u, image('png'), dir);

		await Promise.all([setUserAvatar(u, image('jpg'), dir), removeUserAvatar(u, dir)]);

		const stored = (await getUserById(u))?.avatarPath ?? null;
		expect(readdirSync(dir)).toEqual(stored ? [basename(stored)] : []);
	});

	it('missing old file is not an error', async () => {
		const u = await createUser('avatar-missing');
		await db.update(users).set({ avatarPath: '/covers/avatars/gone.webp' }).where(eq(users.id, u));

		await expect(setUserAvatar(u, image(), dir)).resolves.toMatch(/^\/covers\/avatars\//);
	});

	it('is listed with the users', async () => {
		const u = await createUser('avatar-listed');
		const path = await setUserAvatar(u, image(), dir);

		const { users: list } = await getUsers({ search: 'avatar-listed' });
		expect(list.find((x) => x.id === u)?.avatarPath).toBe(path);
	});
});

describe('deleting a user', () => {
	const defaultDir = resolve(process.cwd(), 'static', 'covers', 'avatars');
	let leftover: string | null = null;

	afterEach(() => {
		if (leftover && existsSync(leftover)) rmSync(leftover);
		leftover = null;
	});

	it('still succeeds when the photo file cannot be deleted', async () => {
		const u = await createUser('avatar-deleted-stuck');
		const stuck = join(defaultDir, `stuck_${u}_${Date.now()}`);
		mkdirSync(stuck, { recursive: true });
		try {
			await db.update(users).set({ avatarPath: `/covers/avatars/${basename(stuck)}` }).where(eq(users.id, u));
			expect((await deleteUser(u)).success).toBe(true);
			expect(await getUserById(u)).toBeNull();
		} finally {
			rmSync(stuck, { recursive: true, force: true });
		}
	});

	it('removes their profile photo file', async () => {
		const u = await createUser('avatar-deleted');
		const path = await setUserAvatar(u, image());
		leftover = fileOf(defaultDir, path);
		expect(existsSync(leftover)).toBe(true);

		const result = await deleteUser(u);

		expect(result.success).toBe(true);
		expect(existsSync(leftover)).toBe(false);
	});
});
