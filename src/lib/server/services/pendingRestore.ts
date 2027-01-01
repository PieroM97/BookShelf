/**
 * Where backups live, and the restore swap that runs at startup.
 *
 * A restore never replaces files under the running server. Admin → Settings → Backups checks the
 * archive, takes a pre-restore backup and unpacks everything next to its destination:
 *   <backups>/restore-pending/database.sqlite      the database to put in place
 *   <section folder>/.bookshelf-restore-staging/    covers, photos and (optionally) ebooks
 *   <backups>/restore-pending/restore.json          written last: the restore is ready
 * At the next start, db/index.ts calls applyPendingRestoreAtBoot() before it opens the database:
 * the current database (with its -wal and -shm) moves to <backups>/replaced-<time>/, the staged
 * one takes its place, and each staged section folder replaces the current contents. Every move
 * is a rename on the same volume, so the swap is quick even for a large ebook library.
 *
 * This module must not import the database: it runs before the database opens.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, writeFileSync } from 'fs';
import { basename, dirname, join, resolve } from 'path';
import { DATABASE_NAME, RESERVED_PREFIX, SECTIONS, type SectionName } from '#lib/server/services/backupArchive.ts';

export interface BackupLocations {
	databasePath: string;
	backupsDir: string;
	sections: Record<SectionName, string>;
}

/** The database (DATABASE_PATH), its backups folder next to it, and the static folders the app serves */
export function defaultLocations(databasePath = process.env.DATABASE_PATH || './data/database.sqlite'): BackupLocations {
	const db = resolve(databasePath);
	return {
		databasePath: db,
		// Same folder as the pre-migration backups (db/index.ts)
		backupsDir: join(dirname(db), 'backups'),
		sections: {
			covers: resolve('static/covers'),
			photos: resolve('static/photos'),
			ebooks: resolve('static/ebooks')
		}
	};
}

export const STAGING_DIR = `${RESERVED_PREFIX}restore-staging`;
const PENDING_DIR = 'restore-pending';
const MARKER = 'restore.json';
const LAST_RESTORE = 'last-restore.json';

export interface PendingRestore {
	/** Archive file name the restore comes from */
	source: string;
	stagedAt: string;
	/** The backup taken just before staging: what to restore to undo this */
	preRestoreBackup: string;
	archiveAppVersion: string;
	archiveCreatedAt: string;
	sections: SectionName[];
}

export interface RestoreOutcome {
	source: string;
	appliedAt: string;
	ok: boolean;
	/** Where the database that was replaced now lives */
	replacedDatabase: string | null;
	errors: string[];
}

export function pendingDir(loc: BackupLocations): string {
	return join(loc.backupsDir, PENDING_DIR);
}

export function stagingDir(loc: BackupLocations, section: SectionName): string {
	return join(loc.sections[section], STAGING_DIR);
}

export function readPendingRestore(loc: BackupLocations): PendingRestore | null {
	const path = join(pendingDir(loc), MARKER);
	if (!existsSync(path)) return null;
	try {
		const value = JSON.parse(readFileSync(path, 'utf8')) as PendingRestore;
		if (!value || typeof value.source !== 'string' || !Array.isArray(value.sections)) return null;
		value.sections = value.sections.filter((s): s is SectionName => (SECTIONS as readonly string[]).includes(s));
		return value;
	} catch {
		return null;
	}
}

/** Marks the staged restore as ready (atomic: written aside, then renamed) */
export function writePendingRestore(loc: BackupLocations, value: PendingRestore): void {
	const path = join(pendingDir(loc), MARKER);
	writeFileSync(`${path}.tmp`, JSON.stringify(value, null, 2));
	renameSync(`${path}.tmp`, path);
}

/** Removes every staged file, whether or not the restore was marked ready */
export function clearStagedRestore(loc: BackupLocations): void {
	rmSync(pendingDir(loc), { recursive: true, force: true });
	for (const section of SECTIONS) {
		rmSync(stagingDir(loc, section), { recursive: true, force: true });
	}
}

export function readLastRestore(loc: BackupLocations): RestoreOutcome | null {
	try {
		return JSON.parse(readFileSync(join(loc.backupsDir, LAST_RESTORE), 'utf8')) as RestoreOutcome;
	} catch {
		return null;
	}
}

function stamp(date = new Date()): string {
	return date.toISOString().replace(/[:.]/g, '-');
}

/** Moves the live database aside and the staged one in; puts everything back if a move fails */
function swapDatabase(loc: BackupLocations, staged: string, asideDir: string): void {
	const moved: [from: string, to: string][] = [];
	try {
		mkdirSync(asideDir, { recursive: true });
		for (const suffix of ['', '-wal', '-shm', '-journal']) {
			const from = loc.databasePath + suffix;
			if (!existsSync(from)) continue;
			const to = join(asideDir, basename(from));
			renameSync(from, to);
			moved.push([from, to]);
		}
		mkdirSync(dirname(loc.databasePath), { recursive: true });
		renameSync(staged, loc.databasePath);
	} catch (e) {
		for (const [from, to] of moved.reverse()) {
			try {
				renameSync(to, from);
			} catch {
				/* reported below with the original error */
			}
		}
		throw e;
	}
}

/** Top-level names a section swap never moves: a filesystem's own folder on a mounted disk */
export const UNTOUCHED_NAMES = new Set(['lost+found']);

/**
 * Replaces the contents of one section folder with its staged copy. The old contents move into a
 * side folder first and are deleted only once the new ones are all in place (the pre-restore
 * backup holds them). If a move fails, every move is undone and the folder stays as it was.
 */
function swapSection(dir: string, staging: string, at: string): void {
	const old = join(dir, `${RESERVED_PREFIX}replaced-${at}`);
	mkdirSync(old);
	const movedOut: string[] = [];
	const movedIn: string[] = [];
	try {
		for (const name of readdirSync(dir)) {
			if (name.startsWith(RESERVED_PREFIX) || UNTOUCHED_NAMES.has(name)) continue;
			renameSync(join(dir, name), join(old, name));
			movedOut.push(name);
		}
		for (const name of readdirSync(staging)) {
			renameSync(join(staging, name), join(dir, name));
			movedIn.push(name);
		}
	} catch (e) {
		for (const name of movedIn.reverse()) {
			try {
				renameSync(join(dir, name), join(staging, name));
			} catch {
				/* best effort: reported with the original error */
			}
		}
		for (const name of movedOut.reverse()) {
			try {
				renameSync(join(old, name), join(dir, name));
			} catch {
				/* best effort */
			}
		}
		try {
			rmdirSync(old);
		} catch {
			/* not empty: something could not go back, so keep it */
		}
		throw e;
	}
	rmSync(staging, { recursive: true, force: true });
	rmSync(old, { recursive: true, force: true });
}

/**
 * Applies a staged restore. Returns null when none is waiting. Does nothing to the database if the
 * staged copy is missing, and removes the staged files afterwards whatever happened, so a broken
 * restore is reported once instead of being retried at every start.
 */
export function applyPendingRestore(loc: BackupLocations, log: (message: string) => void = console.log): RestoreOutcome | null {
	const marker = readPendingRestore(loc);
	if (!marker) return null;

	const at = stamp();
	const outcome: RestoreOutcome = { source: marker.source, appliedAt: new Date().toISOString(), ok: true, replacedDatabase: null, errors: [] };

	const staged = join(pendingDir(loc), DATABASE_NAME);
	let databaseSwapped = false;
	try {
		if (!existsSync(staged)) throw new Error('the staged database is missing');
		const asideDir = join(loc.backupsDir, `replaced-${at}`);
		swapDatabase(loc, staged, asideDir);
		outcome.replacedDatabase = join(asideDir, basename(loc.databasePath));
		databaseSwapped = true;
	} catch (e) {
		outcome.ok = false;
		outcome.errors.push(`Database not restored: ${e instanceof Error ? e.message : String(e)}`);
	}

	// Files follow the database only: restored covers next to the old database would not match
	if (databaseSwapped) {
		for (const section of marker.sections) {
			const dir = loc.sections[section];
			const staging = stagingDir(loc, section);
			try {
				if (!existsSync(staging)) throw new Error('the staged files are missing');
				swapSection(dir, staging, at);
			} catch (e) {
				outcome.ok = false;
				outcome.errors.push(
					`${section} not restored (the folder was left as it was, anything that could not be put back is in ${join(dir, `${RESERVED_PREFIX}replaced-${at}`)}): ${e instanceof Error ? e.message : String(e)}`
				);
			}
		}
	}

	try {
		clearStagedRestore(loc);
	} catch (e) {
		outcome.errors.push(`Staged files not removed: ${e instanceof Error ? e.message : String(e)}`);
	}
	try {
		mkdirSync(loc.backupsDir, { recursive: true });
		writeFileSync(join(loc.backupsDir, LAST_RESTORE), JSON.stringify(outcome, null, 2));
	} catch {
		/* the log line below still reports it */
	}

	if (outcome.ok) log(`[backup] Restored ${marker.source}; the previous database is in ${outcome.replacedDatabase}`);
	else log(`[backup] Restore of ${marker.source} failed: ${outcome.errors.join('; ')}`);
	return outcome;
}

const BOOT_KEY = Symbol.for('bookshelf.pendingRestoreChecked');

/**
 * Called once per process from db/index.ts, before the database opens. A dev-server reload that
 * evaluates db/index.ts again leaves the first connection open, so only the first call may swap.
 */
export function applyPendingRestoreAtBoot(databasePath: string): void {
	const g = globalThis as typeof globalThis & { [BOOT_KEY]?: boolean };
	if (g[BOOT_KEY]) return;
	g[BOOT_KEY] = true;
	try {
		applyPendingRestore(defaultLocations(databasePath));
	} catch (e) {
		console.error('[backup] Failed to apply the pending restore:', e);
	}
}
