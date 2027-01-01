import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { update, readEnvVersion, setEnvVersion, UpdateError } from '../../deploy/bookshelf-update.mjs';

const IMAGE = 'ghcr.io/pierom97/bookshelf';
const HEALTH = 'http://127.0.0.1:3030/health';
const RELEASES = 'https://api.github.com/repos/PieroM97/BookShelf/releases/latest';
const ENV = '# comment\nBOOKSHELF_VERSION=2.67.1\nSESSION_SECRET=s3cret==\nORIGIN=https://m.t.ts.net:8444\n';

type Opts = {
	tag?: string;
	/** When the release was published (the fake clock starts at 2027-01-01T10:00:00Z) */
	publishedAt?: string;
	imageMissing?: boolean;
	/** How the new version (2.67.2) answers on /health; 'hang' takes the 5 s fetch timeout, then fails */
	health?: 'down' | 'old-version' | 'hang';
	healthTimeoutMs?: number;
	env?: string;
};

const START = Date.parse('2027-01-01T10:00:00Z');

const roots: string[] = [];
afterEach(() => {
	for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

/** A fake server: config and data folders in a temp dir, a fake GitHub and /health, and docker commands recorded. */
function setup(opts: Opts = {}) {
	const root = mkdtempSync(join(tmpdir(), 'bookshelf-update-'));
	roots.push(root);
	const configDir = join(root, 'config');
	const dataDir = join(root, 'bookshelf');
	mkdirSync(configDir);
	mkdirSync(join(dataDir, 'data'), { recursive: true });
	const envPath = join(configDir, '.env');
	writeFileSync(envPath, opts.env ?? ENV);
	const db = join(dataDir, 'data', 'bookshelf.sqlite');
	writeFileSync(db, 'old-db');
	const compose = `docker compose -f ${join(configDir, 'docker-compose.yml')}`;

	const calls: string[] = [];
	const notes: [string, string][] = [];
	const configured = () => readEnvVersion(readFileSync(envPath, 'utf8'));
	// A fake clock: sleeping (and a hanging fetch) moves it forward
	const clock = { ms: START };

	const fakeFetch = async (input: string | URL | Request) => {
		const url = String(input);
		if (url === RELEASES) {
			return Response.json({ tag_name: opts.tag ?? 'v2.67.2', published_at: opts.publishedAt ?? '2027-01-01T09:59:00Z' });
		}
		if (url === HEALTH) {
			const v = configured();
			if (v === '2.67.2' && opts.health === 'down') throw new TypeError('fetch failed');
			if (v === '2.67.2' && opts.health === 'hang') {
				clock.ms += 5000;
				throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
			}
			const version = v === '2.67.2' && opts.health === 'old-version' ? '2.67.1' : v;
			return Response.json({ status: 'ok', version });
		}
		return new Response('not found', { status: 404 });
	};

	const run = (cmd: string, args: string[]) => {
		const line = [cmd, ...args].join(' ');
		calls.push(line);
		if (line.startsWith('docker pull') && opts.imageMissing) {
			return { status: 1, stdout: '', stderr: 'manifest unknown' };
		}
		if (line.startsWith('docker image ls')) return { status: 0, stdout: '2.66.0\n2.67.1\n2.67.2\n', stderr: '' };
		// The new version migrates the database when it starts
		if (line === `${compose} up -d` && configured() === '2.67.2') {
			writeFileSync(db, 'new-db');
			writeFileSync(`${db}-wal`, 'new-wal');
		}
		return { status: 0, stdout: '', stderr: '' };
	};

	const d = {
		fetch: fakeFetch as unknown as typeof fetch,
		run,
		log: () => {},
		sleep: async (ms: number) => {
			clock.ms += ms;
		},
		notify: (title: string, body: string) => {
			notes.push([title, body]);
		},
		now: () => new Date(clock.ms),
		repo: 'PieroM97/BookShelf',
		image: IMAGE,
		configDir,
		dataDir,
		healthUrl: HEALTH,
		healthTimeoutMs: opts.healthTimeoutMs ?? 20
	};
	return { d, calls, notes, clock, compose, db, envPath, dataDir, configDir, env: () => readFileSync(envPath, 'utf8') };
}

/**
 * The state an update leaves when the server goes off while it waits for the new version: .env already names
 * 2.67.2, the database copy is in pre-update/, and <config>/updating says so.
 */
function interruptedAfterSwitch(s: ReturnType<typeof setup>) {
	const copy = join(s.dataDir, 'pre-update', '20270101T095000Z-2.67.1');
	mkdirSync(copy, { recursive: true });
	writeFileSync(join(copy, 'bookshelf.sqlite'), 'old-db');
	writeFileSync(s.db, 'new-db');
	writeFileSync(`${s.db}-wal`, 'new-wal');
	writeFileSync(s.envPath, setEnvVersion(ENV, '2.67.2'));
	writeFileSync(join(s.configDir, 'updating'), JSON.stringify({ from: '2.67.1', to: '2.67.2', copy }));
}

describe('bookshelf-update', () => {
	it('does nothing when the latest release is the running version', async () => {
		const s = setup({ tag: 'v2.67.1' });
		expect(await update(s.d)).toBe('up-to-date');
		expect(s.calls).toEqual([]);
	});

	it('installs a newer release', async () => {
		const s = setup();
		expect(await update(s.d)).toBe('updated');
		expect(readEnvVersion(s.env())).toBe('2.67.2');

		const pull = s.calls.indexOf(`docker pull ${IMAGE}:2.67.2`);
		const stop = s.calls.indexOf(`${s.compose} stop`);
		const up = s.calls.indexOf(`${s.compose} up -d`);
		expect(pull).toBeGreaterThanOrEqual(0);
		expect(stop).toBeGreaterThan(pull);
		expect(up).toBeGreaterThan(stop);

		expect(s.calls).toContain(`docker image rm ${IMAGE}:2.66.0`);
		expect(s.calls).not.toContain(`docker image rm ${IMAGE}:2.67.1`);
		expect(s.calls).not.toContain(`docker image rm ${IMAGE}:2.67.2`);

		const copy = join(s.dataDir, 'pre-update', '20270101T100000Z-2.67.1', 'bookshelf.sqlite');
		expect(readFileSync(copy, 'utf8')).toBe('old-db');
		expect(s.notes).toEqual([['BookShelf aggiornato', '2.67.1 → 2.67.2']]);
	});

	it('waits without error while the image is not on the registry yet', async () => {
		const s = setup({ imageMissing: true });
		expect(await update(s.d)).toBe('not-ready');
		expect(s.env()).toBe(ENV);
		expect(s.calls).not.toContain(`${s.compose} stop`);
		expect(existsSync(join(s.configDir, 'failed'))).toBe(false);
	});

	it('rolls back when the new version never answers', async () => {
		const s = setup({ health: 'down' });
		expect(await update(s.d)).toBe('rolled-back');
		expect(readEnvVersion(s.env())).toBe('2.67.1');
		expect(s.env()).toBe(ENV);
		expect(readFileSync(s.db, 'utf8')).toBe('old-db');
		expect(readFileSync(join(s.configDir, 'failed'), 'utf8')).toMatch(/^2\.67\.2\t/);
		expect(s.notes).toEqual([]);

		const before = s.calls.length;
		expect(await update(s.d)).toBe('skipped-failed');
		expect(s.calls.length).toBe(before);
	});

	it('rollback leaves exactly the copied database files', async () => {
		const s = setup({ health: 'down' });
		expect(await update(s.d)).toBe('rolled-back');
		expect(readdirSync(join(s.dataDir, 'data'))).toEqual(['bookshelf.sqlite']);
	});

	it('rolls back when health reports another version', async () => {
		const s = setup({ health: 'old-version' });
		expect(await update(s.d)).toBe('rolled-back');
		expect(readEnvVersion(s.env())).toBe('2.67.1');
	});

	it('never downgrades', async () => {
		const s = setup({ tag: 'v2.60.0' });
		expect(await update(s.d)).toBe('up-to-date');
		expect(s.calls).toEqual([]);
	});

	it('refuses a release tag that is not vX.Y.Z', async () => {
		const s = setup({ tag: 'v2.68.0-beta' });
		await expect(update(s.d)).rejects.toBeInstanceOf(UpdateError);
		expect(s.env()).toBe(ENV);
		expect(s.calls).toEqual([]);
	});

	it('stops when BOOKSHELF_VERSION is missing', async () => {
		const s = setup({ env: 'SESSION_SECRET=s3cret==\n' });
		await expect(update(s.d)).rejects.toBeInstanceOf(UpdateError);
		expect(s.calls).toEqual([]);
	});

	it('keeps the 3 newest pre-update copies', async () => {
		const s = setup();
		for (const name of ['20260101T000000Z-a', '20260102T000000Z-b', '20260103T000000Z-c', '20260104T000000Z-d']) {
			mkdirSync(join(s.dataDir, 'pre-update', name), { recursive: true });
		}
		expect(await update(s.d)).toBe('updated');
		expect(readdirSync(join(s.dataDir, 'pre-update')).sort()).toEqual([
			'20260103T000000Z-c',
			'20260104T000000Z-d',
			'20270101T100000Z-2.67.1'
		]);
	});

	it('stops waiting for /health at the deadline, so systemd never kills it before the rollback', async () => {
		const s = setup({ health: 'hang', healthTimeoutMs: 300_000 });
		expect(await update(s.d)).toBe('rolled-back');
		// One wait of 300 s, overshooting by at most one 5 s fetch; the old version answers at once
		expect(s.clock.ms - START).toBeLessThanOrEqual(307_000);
	});

	it('fails loudly when the image is still missing an hour after the release', async () => {
		const s = setup({ imageMissing: true, publishedAt: '2027-01-01T08:30:00Z' });
		await expect(update(s.d)).rejects.toBeInstanceOf(UpdateError);
		expect(s.env()).toBe(ENV);
		expect(s.calls).not.toContain(`${s.compose} stop`);
	});

	it('never prunes the copy it has just made', async () => {
		const s = setup({ health: 'down' });
		for (const name of ['zz-1', 'zz-2', 'zz-3']) mkdirSync(join(s.dataDir, 'pre-update', name), { recursive: true });
		expect(await update(s.d)).toBe('rolled-back');
		expect(readFileSync(s.db, 'utf8')).toBe('old-db');
	});

	it('clears its marker once an update is over', async () => {
		const ok = setup();
		expect(await update(ok.d)).toBe('updated');
		expect(existsSync(join(ok.configDir, 'updating'))).toBe(false);
		const back = setup({ health: 'down' });
		expect(await update(back.d)).toBe('rolled-back');
		expect(existsSync(join(back.configDir, 'updating'))).toBe(false);
	});

	it('finishes an update interrupted while the new version was starting', async () => {
		const s = setup();
		interruptedAfterSwitch(s);
		expect(await update(s.d)).toBe('updated');
		expect(s.calls).toContain(`${s.compose} up -d`);
		expect(readEnvVersion(s.env())).toBe('2.67.2');
		expect(existsSync(join(s.configDir, 'updating'))).toBe(false);
		expect(s.notes).toEqual([['BookShelf aggiornato', '2.67.1 → 2.67.2']]);
	});

	it('rolls back an interrupted update whose new version does not answer', async () => {
		const s = setup({ health: 'down' });
		interruptedAfterSwitch(s);
		expect(await update(s.d)).toBe('rolled-back');
		expect(s.env()).toBe(ENV);
		expect(readdirSync(join(s.dataDir, 'data'))).toEqual(['bookshelf.sqlite']);
		expect(readFileSync(s.db, 'utf8')).toBe('old-db');
		expect(readFileSync(join(s.configDir, 'failed'), 'utf8')).toMatch(/^2\.67\.2\t/);
		expect(existsSync(join(s.configDir, 'updating'))).toBe(false);
	});

	it('starts the old version again when an update was interrupted before switching, then updates', async () => {
		const s = setup();
		const copy = join(s.dataDir, 'pre-update', '20270101T095000Z-2.67.1');
		mkdirSync(copy, { recursive: true });
		writeFileSync(join(copy, 'bookshelf.sqlite'), 'old-db');
		writeFileSync(join(s.configDir, 'updating'), JSON.stringify({ from: '2.67.1', to: '2.67.2', copy }));
		expect(await update(s.d)).toBe('updated');
		expect(s.calls[0]).toBe(`${s.compose} up -d`);
		expect(readEnvVersion(s.env())).toBe('2.67.2');
		expect(existsSync(join(s.configDir, 'updating'))).toBe(false);
	});

	it('setEnvVersion keeps every other line', () => {
		expect(readEnvVersion(ENV)).toBe('2.67.1');
		expect(setEnvVersion(ENV, '2.67.2')).toBe(ENV.replace('BOOKSHELF_VERSION=2.67.1', 'BOOKSHELF_VERSION=2.67.2'));
	});
});
