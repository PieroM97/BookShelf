/**
 * The signed-in user's own Hardcover connection
 *
 * GET    -> { connection: HardcoverConnectionView }
 * PUT    { token } | { useMetadataKey: true }  -> connect or replace the token (admins only for the metadata key)
 * PATCH  { syncEnabled }                       -> the user's Sync switch (default off)
 * DELETE                                       -> disconnect (connection + links; never touches either library)
 *
 * Every role but guest. The token is never sent back: views carry its fingerprint only.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	connectHardcover,
	disconnectHardcover,
	getHardcoverConnection,
	getHardcoverConnectionView,
	setHardcoverSyncEnabled
} from '#lib/server/services/hardcoverConnectionService.ts';
import { checkHardcoverConnectLimit } from '#lib/server/services/hardcoverConnectLimiter.ts';
import { isRunActive } from '#lib/server/services/hardcoverRunState.ts';
import { hardcoverGate as gate, readJsonObject as readObject } from '#lib/server/utils/hardcoverRoute.ts';

const RUNNING = () => json({ message: 'A Hardcover sync is running. Try again when it ends.', code: 'running' }, { status: 409 });

export const GET: RequestHandler = async ({ locals }) => {
	const user = gate(locals.user);
	if (user instanceof Response) return user;
	return json({ connection: await getHardcoverConnectionView(user.id, user.role) }, { headers: { 'cache-control': 'no-store' } });
};

export const PUT: RequestHandler = async ({ locals, request }) => {
	const user = gate(locals.user);
	if (user instanceof Response) return user;

	const limit = checkHardcoverConnectLimit(user.id);
	if (!limit.allowed) {
		return json({ message: 'Too many attempts. Try again later.', code: 'rate_limited' }, { status: 429, headers: { 'Retry-After': String(limit.retryAfter ?? 900) } });
	}
	const body = await readObject(request);
	if (!body) return json({ message: 'Invalid JSON body' }, { status: 400 });
	if (isRunActive(user.id)) return RUNNING();

	const result = await connectHardcover({ userId: user.id, actorRole: user.role, token: body.token, useMetadataKey: body.useMetadataKey === true });
	if (!result.ok) return json({ message: result.message, code: result.code, ...(result.scopes ? { scopes: result.scopes } : {}) }, { status: result.status });
	return json({ connection: result.view });
};

export const PATCH: RequestHandler = async ({ locals, request }) => {
	const user = gate(locals.user);
	if (user instanceof Response) return user;

	const body = await readObject(request);
	if (!body) return json({ message: 'Invalid JSON body' }, { status: 400 });
	const unknown = Object.keys(body).filter((k) => k !== 'syncEnabled');
	if (unknown.length > 0 || typeof body.syncEnabled !== 'boolean') {
		return json({ message: 'Only "syncEnabled" (true or false) can be changed' }, { status: 400 });
	}
	if (!(await getHardcoverConnection(user.id))) return json({ message: 'Not connected to Hardcover' }, { status: 404 });
	return json({ connection: await setHardcoverSyncEnabled(user.id, body.syncEnabled) });
};

export const DELETE: RequestHandler = async ({ locals }) => {
	const user = gate(locals.user);
	if (user instanceof Response) return user;
	if (isRunActive(user.id)) return RUNNING();
	await disconnectHardcover(user.id);
	return json({ connection: await getHardcoverConnectionView(user.id, user.role) });
};
