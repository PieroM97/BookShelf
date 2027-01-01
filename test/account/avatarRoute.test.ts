import { describe, it, expect, afterEach } from 'vitest';
import { existsSync, rmSync } from 'fs';
import { basename, join, resolve } from 'path';
import { POST, DELETE } from '../../src/routes/api/account/avatar/+server.ts';
import { AVATAR_MAX_BYTES } from '#lib/server/services/avatarService.ts';
import { getUserById } from '#lib/server/services/userService.ts';
import { createUser } from '../helpers/fixtures';

type PostEvent = Parameters<typeof POST>[0];
type DeleteEvent = Parameters<typeof DELETE>[0];

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const avatarsDir = resolve(process.cwd(), 'static', 'covers', 'avatars');

function localsFor(id: number) {
	return { user: { id, username: `u${id}`, email: `u${id}@test.local`, role: 'member', firstName: null, lastName: null, avatarPath: null } };
}

function postEvent(request: Request, userId: number | null): PostEvent {
	return { request, locals: userId ? localsFor(userId) : { user: null } } as unknown as PostEvent;
}

/** What SvelteKit's error() throws, or the response the handler returned */
async function statusOf(run: () => Response | Promise<Response>): Promise<number> {
	try {
		return (await run()).status;
	} catch (err) {
		if (typeof err === 'object' && err && 'status' in err) return (err as { status: number }).status;
		throw err;
	}
}

let written: string[] = [];
afterEach(() => {
	for (const file of written) if (existsSync(file)) rmSync(file);
	written = [];
});

describe('POST /api/account/avatar', () => {
	it('saves the photo for the signed-in user', async () => {
		const u = await createUser('route-upload');
		const form = new FormData();
		form.append('avatar', new File([PNG], 'me.png', { type: 'image/png' }));

		const res = await POST(postEvent(new Request('http://x/api/account/avatar', { method: 'POST', body: form }), u));
		const { avatarPath } = (await res.json()) as { avatarPath: string };
		written.push(join(avatarsDir, basename(avatarPath)));

		expect(res.status).toBe(200);
		expect((await getUserById(u))?.avatarPath).toBe(avatarPath);
	});

	it('refuses signed-out requests', async () => {
		const form = new FormData();
		form.append('avatar', new File([PNG], 'me.png', { type: 'image/png' }));
		const request = new Request('http://x/api/account/avatar', { method: 'POST', body: form });

		expect(await statusOf(() => POST(postEvent(request, null)))).toBe(401);
	});

	it('rejects an oversize photo without reading it', async () => {
		const u = await createUser('route-oversize');
		class HugeFile extends File {
			get size() {
				return AVATAR_MAX_BYTES + 1;
			}
			arrayBuffer(): Promise<ArrayBuffer> {
				throw new Error('an oversize photo was read');
			}
		}
		const huge = new HugeFile([PNG], 'huge.png', { type: 'image/png' });
		const request = { headers: new Headers(), formData: async () => ({ get: () => huge }) } as unknown as Request;

		expect(await statusOf(() => POST(postEvent(request, u)))).toBe(400);
	});

	it('refuses a body far over the limit before parsing it', async () => {
		const u = await createUser('route-body');
		const request = {
			headers: new Headers({ 'content-length': String(AVATAR_MAX_BYTES * 3) }),
			formData: async () => {
				throw new Error('an oversize body was parsed');
			}
		} as unknown as Request;

		expect(await statusOf(() => POST(postEvent(request, u)))).toBe(413);
	});
});

describe('DELETE /api/account/avatar', () => {
	it('refuses signed-out requests', async () => {
		const event = { locals: { user: null } } as unknown as DeleteEvent;
		expect(await statusOf(() => DELETE(event))).toBe(401);
	});
});
