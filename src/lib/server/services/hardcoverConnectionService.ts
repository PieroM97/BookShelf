/**
 * Each BookShelf user's own Hardcover connection: their personal token, sealed with secretBox
 * (SESSION_SECRET), the Hardcover account it belongs to, and the Sync switch (off until the user
 * turns it on, normally after a Preview).
 *
 * The token never leaves this module in the clear except to the Hardcover API: views, results,
 * errors and log lines carry its fingerprint only.
 */

import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { hardcoverConnections, hardcoverLinks, users, HARDCOVER_ADD_NEW, type HardcoverConnection } from '#lib/server/db/schema.ts';
import { createHardcoverLibrary, type HardcoverLibraryApi } from './hardcoverLibrary';
import { HardcoverScopeMissing, HardcoverTokenRejected } from './hardcoverApi';
import { getRunProgress } from './hardcoverRunState';
import { getSetting } from './settingsService';
import { openSecret, sealSecret, secretBoxRefusal, secretFingerprint } from './secretBox';
import { createLogger } from './loggerService';

const log = createLogger('hardcover-connect');

const MAX_TOKEN_LENGTH = 4096;
/** Required: read:me, read:library, write:library, read:lists, read:catalog. Optional: the social pair (first-sync activity cleanup). */
export const NEW_TOKEN_URL = 'https://hardcover.app/account/api/keys/new?scope=read:me+read:library+write:library+read:lists+read:catalog+read:social+write:social';

export interface RunSummary {
	kind: 'sync' | 'preview';
	outcome: 'ok' | 'partial' | 'failed';
	addedToHc: number;
	updatedOnHc: number;
	addedToBs: number;
	createdInBs: number;
	updatedInBs: number;
	toMatch: number;
	leftAsIs: number;
	errors: number;
	stoppedFor: 'quota' | 'token' | 'network' | 'empty_library' | 'errors' | null;
	/** ListActivities of the first sync that could not be removed (no social scopes) */
	activitiesLeft: number;
	/** First 20 planned actions with the book's title, for the Preview */
	samples: { action: string; bookId: number | null; hcBookId: number | null; title: string | null }[];
}

export interface HardcoverConnectionView {
	connected: boolean;
	hcUsername: string | null;
	tokenFingerprint: string | null;
	syncEnabled: boolean;
	/** a sync run (not a Preview) has ended ok once: the first-sync cleanup is done */
	initialSyncDone: boolean;
	connectedAt: string | null;
	lastRunAt: string | null;
	lastRunKind: 'sync' | 'preview' | null;
	lastRunOutcome: 'ok' | 'partial' | 'failed' | null;
	lastRunSummary: RunSummary | null;
	lastError: string | null;
	running: { done: number; total: number } | null;
	toMatch: number;
	canUseMetadataKey: boolean;
	newTokenUrl: string;
}

type ConnectCode = 'invalid_token' | 'token_rejected' | 'scope_missing' | 'already_linked' | 'no_metadata_key' | 'forbidden' | 'secret_unavailable' | 'unavailable';
export type ConnectResult =
	| { ok: true; view: HardcoverConnectionView }
	| { ok: false; status: number; code: ConnectCode; message: string; scopes?: string[] };

const fail = (status: number, code: ConnectCode, message: string, scopes?: string[]): ConnectResult => (scopes ? { ok: false, status, code, message, scopes } : { ok: false, status, code, message });
const SECRET_UNAVAILABLE = fail(503, 'secret_unavailable', 'This server cannot store tokens safely yet. Ask your administrator to set SESSION_SECRET.');
const TO_MATCH_STATES = ['unmatched_bs', 'unmatched_hc', 'other_copy'] as const;

/** A pasted token: trimmed, a leading "Bearer " dropped (Hardcover shows it that way); null when it can't be one */
export function cleanToken(raw: unknown): string | null {
	if (typeof raw !== 'string') return null;
	const t = raw.trim().replace(/^Bearer\s+/i, '').trim();
	if (!t || t.length > MAX_TOKEN_LENGTH || /[\s\x00-\x1f\x7f]/.test(t)) return null;
	return t;
}

export function openHardcoverToken(conn: HardcoverConnection): string {
	return openSecret(conn.tokenCiphertext);
}

export async function getHardcoverConnection(userId: number): Promise<HardcoverConnection | null> {
	const [row] = await db.select().from(hardcoverConnections).where(eq(hardcoverConnections.userId, userId)).limit(1);
	return row ?? null;
}

function parseSummary(text: string | null): RunSummary | null {
	if (!text) return null;
	try {
		return JSON.parse(text) as RunSummary;
	} catch {
		return null;
	}
}

export async function getHardcoverConnectionView(userId: number, role: string): Promise<HardcoverConnectionView> {
	const [conn, [{ n }], metadataKey] = await Promise.all([
		getHardcoverConnection(userId),
		db.select({ n: sql<number>`count(*)` }).from(hardcoverLinks).where(and(eq(hardcoverLinks.userId, userId), inArray(hardcoverLinks.state, [...TO_MATCH_STATES]), sql`coalesce(${hardcoverLinks.matchedBy}, '') <> ${HARDCOVER_ADD_NEW}`)),
		role === 'admin' ? getSetting('metadata.hardcover_api_key') : Promise.resolve('')
	]);
	return {
		connected: !!conn,
		hcUsername: conn?.hcUsername ?? null,
		tokenFingerprint: conn?.tokenFingerprint ?? null,
		syncEnabled: conn?.syncEnabled === 1,
		initialSyncDone: !!conn?.initialSyncDoneAt,
		connectedAt: conn?.connectedAt ?? null,
		lastRunAt: conn?.lastRunAt ?? null,
		lastRunKind: (conn?.lastRunKind as HardcoverConnectionView['lastRunKind']) ?? null,
		lastRunOutcome: (conn?.lastRunOutcome as HardcoverConnectionView['lastRunOutcome']) ?? null,
		lastRunSummary: parseSummary(conn?.lastRunSummary ?? null),
		lastError: conn?.lastError ?? null,
		running: getRunProgress(userId),
		toMatch: conn ? Number(n) : 0,
		canUseMetadataKey: role === 'admin' && cleanToken(metadataKey) !== null,
		newTokenUrl: NEW_TOKEN_URL
	};
}

function isUniqueViolation(err: unknown): boolean {
	for (let e: unknown = err; e instanceof Error; e = (e as Error & { cause?: unknown }).cause) {
		if ((e as Error & { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE' || /UNIQUE constraint/i.test(e.message)) return true;
	}
	return false;
}

export async function connectHardcover(
	input: { userId: number; actorRole: string; token?: unknown; useMetadataKey?: boolean },
	deps: { lib?: (token: string) => HardcoverLibraryApi } = {}
): Promise<ConnectResult> {
	if (input.actorRole === 'guest') return fail(403, 'forbidden', 'Guests cannot connect Hardcover');
	if (secretBoxRefusal()) {
		log.warn('Refused to store a Hardcover token: secret storage unavailable');
		return SECRET_UNAVAILABLE;
	}

	let token: string | null;
	if (input.useMetadataKey) {
		if (input.actorRole !== 'admin') return fail(403, 'forbidden', 'Only an administrator can use the metadata key');
		token = cleanToken(await getSetting('metadata.hardcover_api_key'));
		if (!token) return fail(400, 'no_metadata_key', 'No Hardcover key is saved in Admin → Settings → Metadata');
	} else {
		token = cleanToken(input.token);
		if (!token) return fail(400, 'invalid_token', 'Paste a Hardcover API token');
	}

	// Interactive: no daily reserve, the user is waiting for the answer
	const lib = deps.lib ? deps.lib(token) : createHardcoverLibrary(token, { reserve: 0 });
	let me: { id: number; username: string };
	try {
		me = await lib.me();
		const missing = await lib.checkScopes();
		if (missing.length > 0) return fail(400, 'scope_missing', 'The token lacks a permission the sync needs', missing);
	} catch (err) {
		if (err instanceof HardcoverTokenRejected) return fail(400, 'token_rejected', "Hardcover didn't accept that token");
		if (err instanceof HardcoverScopeMissing) return fail(400, 'scope_missing', 'The token lacks a permission the sync needs', err.scopes);
		log.warn('Hardcover could not be reached while connecting', { userId: input.userId, error: err instanceof Error ? err.message : String(err) });
		return fail(502, 'unavailable', "Couldn't reach Hardcover. Try again in a minute.");
	}

	const [taken] = await db.select({ id: hardcoverConnections.id }).from(hardcoverConnections)
		.where(and(eq(hardcoverConnections.hcUserId, me.id), ne(hardcoverConnections.userId, input.userId))).limit(1);
	if (taken) return fail(409, 'already_linked', 'That Hardcover account is already connected to another BookShelf user');

	let sealed: string;
	try {
		sealed = sealSecret(token);
	} catch {
		return SECRET_UNAVAILABLE;
	}
	const fingerprint = secretFingerprint(token);
	const now = new Date().toISOString();
	const existing = await getHardcoverConnection(input.userId);
	const sameAccount = existing?.hcUserId === me.id;
	try {
		db.transaction((tx) => {
			if (existing && !sameAccount) {
				// Another Hardcover account: the old links describe books of the old one
				tx.delete(hardcoverLinks).where(eq(hardcoverLinks.userId, input.userId)).run();
			}
			if (existing) {
				tx.update(hardcoverConnections).set({
					hcUserId: me.id,
					hcUsername: me.username,
					tokenCiphertext: sealed,
					tokenFingerprint: fingerprint,
					connectedAt: now,
					lastError: null,
					lastErrorAt: null,
					notifiedError: null,
					...(sameAccount ? {} : { syncEnabled: 0, initialSyncDoneAt: null, lastRunAt: null, lastRunKind: null, lastRunOutcome: null, lastRunSummary: null }),
					updatedAt: now
				}).where(eq(hardcoverConnections.userId, input.userId)).run();
			} else {
				tx.insert(hardcoverConnections).values({
					userId: input.userId,
					hcUserId: me.id,
					hcUsername: me.username,
					tokenCiphertext: sealed,
					tokenFingerprint: fingerprint,
					syncEnabled: 0,
					connectedAt: now,
					createdAt: now,
					updatedAt: now
				}).run();
			}
		});
	} catch (err) {
		if (isUniqueViolation(err)) return fail(409, 'already_linked', 'That Hardcover account is already connected to another BookShelf user');
		throw err;
	}
	log.info('Hardcover account connected', { userId: input.userId, hcUserId: me.id, tokenFingerprint: fingerprint, replaced: !!existing, accountChanged: !!existing && !sameAccount, metadataKey: !!input.useMetadataKey });

	const [user] = await db.select({ role: users.role }).from(users).where(eq(users.id, input.userId)).limit(1);
	return { ok: true, view: await getHardcoverConnectionView(input.userId, user?.role ?? input.actorRole) };
}

/** Removes the connection and the user's links; never touches either library */
export async function disconnectHardcover(userId: number): Promise<void> {
	db.transaction((tx) => {
		tx.delete(hardcoverLinks).where(eq(hardcoverLinks.userId, userId)).run();
		tx.delete(hardcoverConnections).where(eq(hardcoverConnections.userId, userId)).run();
	});
	log.info('Hardcover account disconnected', { userId });
}

export async function setHardcoverSyncEnabled(userId: number, enabled: boolean): Promise<HardcoverConnectionView> {
	await db.update(hardcoverConnections)
		.set({ syncEnabled: enabled ? 1 : 0, updatedAt: new Date().toISOString() })
		.where(eq(hardcoverConnections.userId, userId));
	const [user] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId)).limit(1);
	return getHardcoverConnectionView(userId, user?.role ?? 'member');
}
