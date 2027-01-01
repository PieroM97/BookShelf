import { describe, it, expect } from 'vitest';
import { uploadAvatarFile } from '#lib/utils/avatarImage.ts';

const photo = (type = 'image/png', size = 100) => new File([new Uint8Array(size)], 'me.png', { type });
const square = async () => new Blob([new Uint8Array(10)], { type: 'image/webp' });
const reply = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });

describe('uploading a profile photo from the account page', () => {
	it('returns the new path when the server accepts it', async () => {
		const result = await uploadAvatarFile(photo(), { prepare: square, send: reply(200, { avatarPath: '/covers/avatars/x.webp' }) });
		expect(result).toEqual({ ok: true, avatarPath: '/covers/avatars/x.webp' });
	});

	it('refuses other types and files over 10 MB before doing anything', async () => {
		const fail = async () => {
			throw new Error('should not be called');
		};
		expect(await uploadAvatarFile(photo('image/svg+xml'), { prepare: fail, send: fail })).toEqual({
			ok: false,
			message: 'Please choose a JPG, PNG, WebP or GIF image'
		});
		expect(await uploadAvatarFile(photo('image/png', 10 * 1024 * 1024 + 1), { prepare: fail, send: fail })).toEqual({
			ok: false,
			message: 'Image is too large (max 10 MB)'
		});
	});

	it('says the image could not be read only when reading it fails', async () => {
		const broken = async (): Promise<Blob> => {
			throw new Error('decode failed');
		};
		expect(await uploadAvatarFile(photo(), { prepare: broken, send: reply(200, {}) })).toEqual({
			ok: false,
			message: 'Could not read this image'
		});
	});

	it('says the server could not be reached when the request fails', async () => {
		const offline = async (): Promise<Response> => {
			throw new TypeError('Failed to fetch');
		};
		expect(await uploadAvatarFile(photo(), { prepare: square, send: offline })).toEqual({
			ok: false,
			message: 'Could not reach the server'
		});
	});

	it("shows the server's reason when it refuses the photo", async () => {
		expect(await uploadAvatarFile(photo(), { prepare: square, send: reply(400, { message: 'Nope' }) })).toEqual({
			ok: false,
			message: 'Nope'
		});
		const html = async () => new Response('<html>', { status: 502 });
		expect(await uploadAvatarFile(photo(), { prepare: square, send: html })).toEqual({
			ok: false,
			message: 'Failed to update profile photo'
		});
	});
});
