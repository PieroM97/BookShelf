// @ts-check
/**
 * Installs the newest BookShelf release on the home server. Run as root by bookshelf-update.timer.
 *
 * New release vX.Y.Z → pull the image ghcr.io/pierom97/bookshelf:X.Y.Z (not there yet: try again next time, and
 * fail loudly once the release is an hour old), stop the container, copy the database to <data>/pre-update/, set
 * BOOKSHELF_VERSION=X.Y.Z in <config>/.env, start, and wait for /health to answer with X.Y.Z (the app applies its
 * database migrations while starting). If it does not, the previous version comes back with the database as it was,
 * and X.Y.Z is written to <config>/failed and never tried again.
 *
 * From the database copy until the verdict, <config>/updating names both versions and the copy: a run that finds it
 * (the server went off, or the run was killed) finishes that update or rolls it back before anything else.
 *
 * Plain JavaScript with Node built-ins only: copied to the server by install.sh, runs without a build.
 * Settings from the environment, all optional: GITHUB_REPO, BOOKSHELF_IMAGE, BOOKSHELF_CONFIG_DIR,
 * BOOKSHELF_DATA_DIR, HEALTH_URL (see depsFromEnv).
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * @typedef {{ status: number | null; stdout: string; stderr: string }} RunResult
 * @typedef {{
 *   fetch: typeof fetch;
 *   run: (cmd: string, args: string[]) => RunResult;
 *   log: (msg: string) => void;
 *   sleep: (ms: number) => Promise<void>;
 *   notify: (title: string, body: string) => void;
 *   now: () => Date;
 *   repo: string;
 *   image: string;
 *   configDir: string;
 *   dataDir: string;
 *   healthUrl: string;
 *   healthTimeoutMs: number;
 * }} Deps
 * @typedef {'up-to-date' | 'skipped-failed' | 'not-ready' | 'updated' | 'rolled-back'} Outcome
 * @typedef {{ from: string; to: string; copy: string }} Marker an update under way
 */

const VERSION_LINE = /^BOOKSHELF_VERSION=(.*)$/m;
const VERSION = /^\d+\.\d+\.\d+$/;
const RELEASE_TAG = /^v(\d+\.\d+\.\d+)$/;
const DB = 'bookshelf.sqlite';
const DB_FILES = [DB, `${DB}-wal`, `${DB}-shm`];
const KEEP_COPIES = 3;
const HEALTH_INTERVAL_MS = 2000;
/** The image is built a couple of minutes after the release; missing after this long, something is wrong. */
const IMAGE_GRACE_MS = 60 * 60 * 1000;

export class UpdateError extends Error {}

/** @param {string} text the .env file @returns {string | null} */
export function readEnvVersion(text) {
	const value = VERSION_LINE.exec(text)?.[1].trim();
	return value ? value : null;
}

/** Replaces only the BOOKSHELF_VERSION line. @param {string} text @param {string} version */
export function setEnvVersion(text, version) {
	return text.replace(VERSION_LINE, `BOOKSHELF_VERSION=${version}`);
}

/** @param {string} a @param {string} b @returns {number} < 0, 0 or > 0 as a is older, equal or newer */
function compareVersions(a, b) {
	const pa = a.split('.').map(Number);
	const pb = b.split('.').map(Number);
	for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
	return 0;
}

/** @param {RunResult} r */
const output = (r) => `${r.stdout}\n${r.stderr}`.trim();

/** @param {unknown} e */
const message = (e) => (e instanceof Error ? e.message : String(e));

/** @param {Deps} d @param {...string} args */
const compose = (d, ...args) => d.run('docker', ['compose', '-f', join(d.configDir, 'docker-compose.yml'), ...args]);

/** @param {Deps} d @returns {Promise<{ version: string; publishedAt: number }>} the latest GitHub release: X.Y.Z and when (ms, NaN if unknown) */
async function latestRelease(d) {
	const res = await d.fetch(`https://api.github.com/repos/${d.repo}/releases/latest`, {
		headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'bookshelf-updater', 'X-GitHub-Api-Version': '2022-11-28' }
	});
	if (!res.ok) throw new UpdateError(`GitHub answered ${res.status} for the latest release of ${d.repo}`);
	const body = /** @type {{ tag_name?: unknown; published_at?: unknown }} */ (await res.json());
	const match = RELEASE_TAG.exec(String(body.tag_name ?? ''));
	if (!match) throw new UpdateError(`Unexpected release name "${String(body.tag_name)}": expected vX.Y.Z`);
	return { version: match[1], publishedAt: Date.parse(String(body.published_at ?? '')) };
}

/** @param {Deps} d */
const envFile = (d) => join(d.configDir, '.env');

/** @param {Deps} d */
const markerFile = (d) => join(d.configDir, 'updating');

/** @param {Deps} d @returns {Marker | null} */
function readMarker(d) {
	if (!existsSync(markerFile(d))) return null;
	const m = /** @type {Partial<Marker>} */ (JSON.parse(readFileSync(markerFile(d), 'utf8')));
	if (typeof m.from !== 'string' || typeof m.to !== 'string' || typeof m.copy !== 'string') {
		throw new UpdateError(`${markerFile(d)} is not readable: look at it by hand (README › By hand)`);
	}
	return { from: m.from, to: m.to, copy: m.copy };
}

/** @param {Deps} d */
const failedFile = (d) => join(d.configDir, 'failed');

/** @param {Deps} d */
function failedVersions(d) {
	const text = existsSync(failedFile(d)) ? readFileSync(failedFile(d), 'utf8') : '';
	return new Set(text.split('\n').map((line) => line.split('\t')[0]).filter(Boolean));
}

/** @param {Deps} d @param {string} version @param {string} why */
function markFailed(d, version, why) {
	appendFileSync(failedFile(d), `${version}\t${d.now().toISOString()}\t${why.replace(/\s+/g, ' ').slice(0, 300)}\n`);
}

/** Copies the database files into pre-update/<stamp>-<version>/ and keeps the newest copies. @param {Deps} d @param {string} version */
function copyDatabase(d, version) {
	const stamp = d.now().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
	const root = join(d.dataDir, 'pre-update');
	const name = `${stamp}-${version}`;
	const dir = join(root, name);
	mkdirSync(dir, { recursive: true });
	const data = join(d.dataDir, 'data');
	for (const f of DB_FILES) if (existsSync(join(data, f))) copyFileSync(join(data, f), join(dir, f));
	// The copy just made always stays, whatever sorts after it (a clock set back, folders made by hand)
	const others = readdirSync(root).filter((n) => n !== name).sort();
	for (const old of others.slice(0, Math.max(0, others.length - (KEEP_COPIES - 1)))) rmSync(join(root, old), { recursive: true, force: true });
	return dir;
}

/** Puts back exactly the copied files: a -wal left by the newer version must not reach the older database. @param {Deps} d @param {string} copy */
function restoreDatabase(d, copy) {
	const data = join(d.dataDir, 'data');
	for (const f of DB_FILES) rmSync(join(data, f), { force: true });
	for (const f of DB_FILES) if (existsSync(join(copy, f))) copyFileSync(join(copy, f), join(data, f));
}

/**
 * Asks /health until the deadline: at most healthTimeoutMs plus one 5 s request, so two waits always fit in the
 * unit's TimeoutStartSec. @param {Deps} d @param {string} version @returns {Promise<boolean>} answered ok with this version
 */
async function healthy(d, version) {
	const deadline = d.now().getTime() + d.healthTimeoutMs;
	for (;;) {
		try {
			const res = await d.fetch(d.healthUrl, { signal: AbortSignal.timeout(5000) });
			if (res.ok) {
				const body = /** @type {{ status?: unknown; version?: unknown }} */ (await res.json());
				if (body.status === 'ok' && body.version === version) return true;
			}
		} catch {
			// not up yet
		}
		if (d.now().getTime() >= deadline) return false;
		await d.sleep(HEALTH_INTERVAL_MS);
	}
}

/** Removes the pulled BookShelf images except the given tags. @param {Deps} d @param {string[]} keep */
function removeOldImages(d, keep) {
	const list = d.run('docker', ['image', 'ls', d.image, '--format', '{{.Tag}}']);
	if (list.status !== 0) return;
	for (const tag of list.stdout.split('\n').map((t) => t.trim())) {
		if (tag && tag !== '<none>' && !keep.includes(tag)) d.run('docker', ['image', 'rm', `${d.image}:${tag}`]);
	}
}

/**
 * Puts the previous version back with the copied database. `failed` is written first, so a run interrupted from
 * here on goes on rolling back. @param {Deps} d @param {Marker} m @param {string} why @returns {Promise<Outcome>}
 */
async function rollBack(d, m, why) {
	d.log(`${m.to} ${why}: going back to ${m.from} with the database as it was before the update`);
	if (!failedVersions(d).has(m.to)) markFailed(d, m.to, why);
	compose(d, 'stop');
	restoreDatabase(d, m.copy);
	writeFileSync(envFile(d), setEnvVersion(readFileSync(envFile(d), 'utf8'), m.from));
	compose(d, 'up', '-d');
	rmSync(markerFile(d), { force: true });
	const back = await healthy(d, m.from);
	d.log(back ? `${m.from} is running again` : `${m.from} does not answer either — look at: docker logs bookshelf`);
	return 'rolled-back';
}

/** @param {Deps} d @param {Marker} m @returns {Outcome} */
function finish(d, m) {
	d.log(`${m.to} is running`);
	rmSync(markerFile(d), { force: true });
	removeOldImages(d, [m.to, m.from]);
	d.notify('BookShelf aggiornato', `${m.from} → ${m.to}`);
	return 'updated';
}

/**
 * Deals with an update a previous run left half done. Returns its outcome, or null when it had not switched yet
 * (the old version is started again and this run goes on as usual). @param {Deps} d @param {Marker} m
 * @returns {Promise<Outcome | null>}
 */
async function resume(d, m) {
	const configured = readEnvVersion(readFileSync(envFile(d), 'utf8'));
	if (configured !== m.to) {
		d.log(`an update to ${m.to} stopped before switching: starting ${configured} again`);
		compose(d, 'up', '-d');
		rmSync(markerFile(d), { force: true });
		return null;
	}
	if (failedVersions(d).has(m.to)) return rollBack(d, m, 'was being rolled back when the run stopped');
	d.log(`an update ${m.from} → ${m.to} stopped before its check: checking ${m.to} now`);
	const up = compose(d, 'up', '-d');
	if (up.status === 0 && (await healthy(d, m.to))) return finish(d, m);
	return rollBack(d, m, `did not answer on /health with version ${m.to} after an interrupted update`);
}

/** @param {Deps} d @returns {Promise<Outcome>} */
export async function update(d) {
	const envPath = envFile(d);
	const marker = readMarker(d);
	if (marker) {
		const outcome = await resume(d, marker);
		if (outcome) return outcome;
	}

	const envText = readFileSync(envPath, 'utf8');
	const running = readEnvVersion(envText);
	if (!running || !VERSION.test(running)) {
		throw new UpdateError(`BOOKSHELF_VERSION in ${envPath} must be X.Y.Z (found ${running ?? 'nothing'})`);
	}

	const release = await latestRelease(d);
	const latest = release.version;
	const order = compareVersions(latest, running);
	if (order === 0) return 'up-to-date';
	if (order < 0) {
		d.log(`the latest release ${latest} is older than the running ${running}: leaving it alone`);
		return 'up-to-date';
	}
	if (failedVersions(d).has(latest)) {
		d.log(`${latest} failed before; waiting for a newer release (still running ${running})`);
		return 'skipped-failed';
	}
	d.log(`new release ${latest} (running ${running})`);

	// 1. The image is built a couple of minutes after the release is published.
	const pull = d.run('docker', ['pull', `${d.image}:${latest}`]);
	if (pull.status !== 0) {
		const age = d.now().getTime() - release.publishedAt;
		if (age > IMAGE_GRACE_MS) {
			throw new UpdateError(
				`The image ${d.image}:${latest} still cannot be pulled ${Math.round(age / 60_000)} minutes after the release ` +
					`(did its Docker build fail?): ${output(pull)}`
			);
		}
		d.log(`the image ${d.image}:${latest} is not on the registry yet, trying again next time: ${output(pull)}`);
		return 'not-ready';
	}

	// 2. Stop cleanly and copy the database.
	const database = join(d.dataDir, 'data', DB);
	if (!existsSync(database)) throw new UpdateError(`There is no database at ${database}: not updating`);
	const stop = compose(d, 'stop');
	if (stop.status !== 0) throw new UpdateError(`Stopping BookShelf failed: ${output(stop)}`);
	/** @type {string} */
	let copy;
	try {
		copy = copyDatabase(d, running);
	} catch (e) {
		compose(d, 'up', '-d');
		throw new UpdateError(`Copying the database failed, ${running} restarted: ${message(e)}`);
	}
	d.log(`database copied to ${copy}`);

	// 3. Switch and check; until the verdict, the marker lets a later run finish or undo this.
	/** @type {Marker} */
	const m = { from: running, to: latest, copy };
	writeFileSync(markerFile(d), JSON.stringify(m));
	writeFileSync(envPath, setEnvVersion(envText, latest));
	const up = compose(d, 'up', '-d');
	if (up.status !== 0) return rollBack(d, m, `did not start: ${output(up)}`);
	if (!(await healthy(d, latest))) return rollBack(d, m, `did not answer on /health with version ${latest}`);
	return finish(d, m);
}

/** @param {NodeJS.ProcessEnv} env @returns {Deps} */
export function depsFromEnv(env) {
	const repo = env.GITHUB_REPO?.trim() || 'PieroM97/BookShelf';
	if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new UpdateError('GITHUB_REPO must be <owner>/<repository>');
	return {
		fetch: globalThis.fetch,
		run: (cmd, args) => {
			const r = spawnSync(cmd, args, { encoding: 'utf8' });
			return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr || (r.error ? String(r.error) : '') };
		},
		log: (msg) => console.log(msg),
		sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
		// The phone alert from the photo backup, when the server has it; a failed alert never fails the update.
		notify: (title, body) => {
			spawnSync('notify-phone', ['send', 'info', title, body], { stdio: 'ignore', timeout: 30_000 });
		},
		now: () => new Date(),
		repo,
		image: env.BOOKSHELF_IMAGE?.trim() || 'ghcr.io/pierom97/bookshelf',
		configDir: env.BOOKSHELF_CONFIG_DIR?.trim() || '/mnt/data/app-configs/bookshelf',
		dataDir: env.BOOKSHELF_DATA_DIR?.trim() || '/mnt/data/bookshelf',
		healthUrl: env.HEALTH_URL?.trim() || 'http://127.0.0.1:3030/health',
		healthTimeoutMs: 300_000
	};
}

async function main() {
	const outcome = await update(depsFromEnv(process.env));
	// A rollback is a failure for systemd, so the phone hears about it (OnFailure=).
	return outcome === 'rolled-back' ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
	main().then(
		(code) => process.exit(code),
		(e) => {
			console.error(e instanceof UpdateError ? e.message : e instanceof Error ? (e.stack ?? e.message) : String(e));
			process.exit(1);
		}
	);
}
