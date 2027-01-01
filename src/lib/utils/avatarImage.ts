/**
 * Browser-side preparation of a profile photo: center-crop to a square and scale it down,
 * so the server only ever stores a small image.
 */

export const AVATAR_SIZE = 256;

function canvasToBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
	return new Promise((resolve) => canvas.toBlob(resolve, type, 0.9));
}

/** Center-cropped `size`×`size` WebP (JPEG where the browser can't encode WebP). */
export async function squareAvatarBlob(file: File, size = AVATAR_SIZE): Promise<Blob> {
	const bitmap = await createImageBitmap(file);
	try {
		const side = Math.min(bitmap.width, bitmap.height);
		const sx = (bitmap.width - side) / 2;
		const sy = (bitmap.height - side) / 2;

		const canvas = document.createElement('canvas');
		canvas.width = size;
		canvas.height = size;
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new Error('Canvas is not available');
		ctx.imageSmoothingQuality = 'high';
		ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size);

		const webp = await canvasToBlob(canvas, 'image/webp');
		if (webp?.type === 'image/webp') return webp;
		// JPEG has no transparency: put transparent areas on white instead of black
		ctx.globalCompositeOperation = 'destination-over';
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, size, size);
		const jpeg = await canvasToBlob(canvas, 'image/jpeg');
		if (!jpeg) throw new Error('Could not encode the image');
		return jpeg;
	} finally {
		bitmap.close();
	}
}

const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const AVATAR_MAX_BYTES = 10 * 1024 * 1024;

export type AvatarUploadResult = { ok: true; avatarPath: string } | { ok: false; message: string };

/**
 * Check, square up and send a picked photo to POST /api/account/avatar. Each way it can fail
 * gets its own message, so a network problem never reads as a broken image.
 */
export async function uploadAvatarFile(
	file: File,
	{ prepare = squareAvatarBlob, send = fetch }: { prepare?: (file: File) => Promise<Blob>; send?: typeof fetch } = {}
): Promise<AvatarUploadResult> {
	if (!AVATAR_TYPES.includes(file.type)) return { ok: false, message: 'Please choose a JPG, PNG, WebP or GIF image' };
	if (file.size > AVATAR_MAX_BYTES) return { ok: false, message: 'Image is too large (max 10 MB)' };

	let blob: Blob;
	try {
		blob = await prepare(file);
	} catch {
		return { ok: false, message: 'Could not read this image' };
	}

	const form = new FormData();
	form.append('avatar', blob, blob.type === 'image/webp' ? 'avatar.webp' : 'avatar.jpg');

	let res: Response;
	try {
		res = await send('/api/account/avatar', { method: 'POST', body: form });
	} catch {
		return { ok: false, message: 'Could not reach the server' };
	}

	const body = (await res.json().catch(() => null)) as { avatarPath?: string; message?: string } | null;
	if (res.ok && body?.avatarPath) return { ok: true, avatarPath: body.avatarPath };
	return { ok: false, message: body?.message || 'Failed to update profile photo' };
}
