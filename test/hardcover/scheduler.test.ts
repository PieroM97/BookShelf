import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';

vi.mock('#lib/server/services/notificationService.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/server/services/notificationService.ts')>();
	return { ...actual, notifyBookCompleted: vi.fn(async () => {}), notifyHardcoverConnectionProblem: vi.fn(async () => {}) };
});

import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { hardcoverConnections } from '#lib/server/db/schema.ts';
import { hardcoverSchedulerTick, requestHardcoverSync } from '#lib/server/services/hardcoverSyncService.ts';
import { isRunActive, markRunEnd, markRunStart } from '#lib/server/services/hardcoverRunState.ts';
import { seedDefaults, createUser } from '../helpers/fixtures';
import { FakeHardcover, connectedUser } from './fakeHardcover';

process.env.SESSION_SECRET = 'a-test-session-secret-that-is-long-enough-1234';

const NOW = Date.parse('2027-01-02T12:00:00Z');
const minutesAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();
const lib = () => new FakeHardcover();

async function setConn(userId: number, values: Partial<typeof hardcoverConnections.$inferInsert>) {
	await db.update(hardcoverConnections).set(values).where(eq(hardcoverConnections.userId, userId));
}

beforeAll(async () => {
	await seedDefaults();
});

afterEach(async () => {
	// Every test starts with nobody due
	await db.update(hardcoverConnections).set({ syncEnabled: 0 });
});

describe('hardcoverSchedulerTick', () => {
	it('tick starts only due users (sync on, last sync run ≥60 min ago, no token error)', async () => {
		const never = await connectedUser('sched-never');
		const old = await connectedUser('sched-old');
		const recent = await connectedUser('sched-recent');
		const off = await connectedUser('sched-off');
		const rejected = await connectedUser('sched-rejected');
		const undecryptable = await connectedUser('sched-decrypt');
		await setConn(old, { lastRunAt: minutesAgo(61), lastRunKind: 'sync', lastRunOutcome: 'ok' });
		await setConn(recent, { lastRunAt: minutesAgo(10), lastRunKind: 'sync', lastRunOutcome: 'ok' });
		await setConn(off, { syncEnabled: 0 });
		await setConn(rejected, { lastRunAt: minutesAgo(120), lastRunKind: 'sync', lastRunOutcome: 'failed', lastError: 'token_rejected' });
		await setConn(undecryptable, { lastRunAt: minutesAgo(120), lastRunKind: 'sync', lastRunOutcome: 'failed', lastError: 'decrypt_failed' });

		const started = await hardcoverSchedulerTick(NOW, { lib });

		expect(started.sort()).toEqual([never, old].sort());
	});

	it('tick does not start a user whose run is going', async () => {
		const busy = await connectedUser('sched-busy');
		markRunStart(busy, 0);
		try {
			expect(await hardcoverSchedulerTick(NOW, { lib })).not.toContain(busy);
		} finally {
			markRunEnd(busy);
		}
	});

	it('a preview does not count as the last run', async () => {
		const previewed = await connectedUser('sched-preview');
		await setConn(previewed, { lastRunAt: minutesAgo(5), lastRunKind: 'preview', lastRunOutcome: 'ok' });

		expect(await hardcoverSchedulerTick(NOW, { lib })).toEqual([previewed]);
	});

	it('runs due users one after another, never two at once', async () => {
		const a = await connectedUser('sched-seq-a');
		const b = await connectedUser('sched-seq-b');
		let active = 0;
		let most = 0;
		class Slow extends FakeHardcover {
			override async library() {
				active++;
				most = Math.max(most, active);
				await new Promise((r) => setTimeout(r, 20));
				active--;
				return super.library();
			}
		}

		const started = await hardcoverSchedulerTick(NOW, { lib: () => new Slow() });

		expect(started.sort()).toEqual([a, b].sort());
		expect(most).toBe(1);
	});

	it('a tick while the previous one is still going starts nobody', async () => {
		const a = await connectedUser('sched-overlap');
		let release!: () => void;
		const gate = new Promise<void>((r) => (release = r));
		class Held extends FakeHardcover {
			override async library() {
				await gate;
				return super.library();
			}
		}

		const first = hardcoverSchedulerTick(NOW, { lib: () => new Held() });
		expect(await hardcoverSchedulerTick(NOW, { lib })).toEqual([]);
		release();
		expect(await first).toEqual([a]);
	});
});

describe('requestHardcoverSync', () => {
	it('requestHardcoverSync twice → started then already_running', async () => {
		const u = await connectedUser('sync-now');
		let release!: () => void;
		const gate = new Promise<void>((r) => (release = r));
		class Held extends FakeHardcover {
			override async library() {
				await gate;
				return super.library();
			}
		}

		expect(requestHardcoverSync(u, false, { lib: () => new Held() })).toBe('started');
		expect(requestHardcoverSync(u, true, { lib })).toBe('already_running');
		release();
		await vi.waitFor(() => expect(isRunActive(u)).toBe(false));
		const [conn] = await db.select().from(hardcoverConnections).where(eq(hardcoverConnections.userId, u));
		expect(conn.lastRunKind).toBe('sync');
	});

	it('is not_connected for a user with no Hardcover connection', async () => {
		const u = await createUser('sync-now-none');
		expect(requestHardcoverSync(u, false, { lib })).toBe('not_connected');
	});
});
