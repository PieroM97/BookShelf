/** What the signed-in user's Hardcover routes share: who may call them, and reading a JSON object body */

import { json } from '@sveltejs/kit';

export type RouteUser = NonNullable<App.Locals['user']>;

/** Every role but guest; a Response to send back otherwise */
export function hardcoverGate(user: App.Locals['user']): Response | RouteUser {
	if (!user) return json({ message: 'Unauthorized' }, { status: 401 });
	if (user.role === 'guest') return json({ message: 'Guests cannot use Hardcover' }, { status: 403 });
	return user;
}

/** The body as a plain object; {} for an empty body when allowEmpty; null when it is anything else */
export async function readJsonObject(request: Request, opts: { allowEmpty?: boolean } = {}): Promise<Record<string, unknown> | null> {
	let text: string;
	try {
		text = await request.text();
	} catch {
		return null;
	}
	if (text.trim() === '') return opts.allowEmpty ? {} : null;
	try {
		const body: unknown = JSON.parse(text);
		return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
	} catch {
		return null;
	}
}
