/**
 * Backup and restore (Admin → Settings → Backups).
 *
 * A backup is one .tar.gz in the backups folder next to the database (see backupArchive.ts for
 * the layout): a snapshot of the database taken with SQLite's online backup API, which is safe
 * while the app keeps writing in WAL mode, plus static/covers, static/photos and, when asked,
 * static/ebooks. Admins make one by hand, or on a schedule with a retention count.
 *
 * A restore checks the whole archive first (every name stays inside its folder, only files and
 * folders, a readable BookShelf database, made by this version of BookShelf or an older one),
 * takes a pre-restore backup, unpacks next to the live files and asks for a restart: the swap
 * itself happens at the next start, before the database opens (pendingRestore.ts).
 */
import Database from 'better-sqlite3';
import { randomBytes } from 'crypto';
import { createWriteStream, existsSync, type Stats } from 'fs';
import { mkdir, readdir, rename, rm, stat, unlink } from 'fs/promises';
import { dirname, join } from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import type { ReadableStream as WebReadableStream } from 'stream/web';
import { db } from '#lib/server/db/index.ts';
import { APP_CONFIG } from '#lib/config/app.ts';
import { getSetting, setSettings } from '#lib/server/services/settingsService.ts';
import { createLogger } from '#lib/server/services/loggerService.ts';
import { notifyBackupCompleted, sendSystemNotification } from '#lib/server/services/notificationService.ts';
import { resolveInside } from '#lib/server/utils/safePath.ts';
import {
	ArchiveError,
	DATABASE_NAME,
	MANIFEST_NAME,
	RESERVED_PREFIX,
	SECTIONS,
	classifyEntry,
	createTarGzWriter,
	readTarGz,
	type SectionName,
	type TarEntry,
	type TarGzWriter
} from '#lib/server/services/backupArchive.ts';
import {
	clearStagedRestore,
	defaultLocations,
	pendingDir,
	readLastRestore,
	readPendingRestore,
	stagingDir,
	UNTOUCHED_NAMES,
	writePendingRestore,
	type BackupLocations,
	type PendingRestore,
	type RestoreOutcome
} from '#lib/server/services/pendingRestore.ts';

const log = createLogger('backup');

export { ArchiveError, defaultLocations, type BackupLocations, type SectionName };

export const BACKUP_FORMAT = 'bookshelf-backup';
export const BACKUP_FORMAT_VERSION = 1;
const MAX_MANIFEST_BYTES = 256 * 1024;

export type BackupKind = 'manual' | 'auto' | 'pre-restore' | 'upload';
const KIND_PREFIX: Record<BackupKind, string> = { manual: 'backup', auto: 'auto', 'pre-restore': 'pre-restore', upload: 'upload' };
const PREFIX_KIND: Record<string, BackupKind> = { backup: 'manual', auto: 'auto', 'pre-restore': 'pre-restore', upload: 'upload' };
/** The only file names the backup routes accept */
const NAME_PATTERN = /^bookshelf-(backup|auto|pre-restore|upload)-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)(?:-\d{1,2})?\.tar\.gz$/;

/** A user-facing failure with the HTTP status the routes answer */
export class BackupError extends Error {
	constructor(
		message: string,
		readonly status: 400 | 404 | 409 = 400
	) {
		super(message);
		this.name = 'BackupError';
	}
}

/** The status to answer for an error this service raises on purpose, null for anything else */
export function httpStatusOf(e: unknown): 400 | 404 | 409 | null {
	if (e instanceof BackupError) return e.status;
	if (e instanceof ArchiveError) return 400;
	return null;
}

export interface SectionCount {
	count: number;
	bytes: number;
}

export interface BackupManifest {
	format: typeof BACKUP_FORMAT;
	formatVersion: number;
	appVersion: string;
	createdAt: string;
	kind: BackupKind;
	sections: SectionName[];
	files: Partial<Record<SectionName, SectionCount>>;
	database: { bytes: number; books: number; users: number };
}

export interface BackupFile {
	name: string;
	kind: BackupKind;
	size: number;
	/** When the file was made here (for an upload: when it was uploaded) */
	createdAt: string;
	/** Read from the start of the archive; null when it can't be */
	manifest: BackupManifest | null;
}

export interface DatabaseSummary {
	books: number;
	users: number;
	admins: number;
}

export interface ArchiveSummary {
	manifest: BackupManifest;
	files: Partial<Record<SectionName, SectionCount>>;
	database: DatabaseSummary;
}

export interface BackupProgress {
	files: number;
	totalFiles: number;
}

// ============================================
// Names and versions
// ============================================

function stamp(date = new Date()): string {
	return date.toISOString().replace(/[:.]/g, '-');
}

function fromStamp(value: string): string {
	// 2027-01-01T12-30-00-000Z → 2027-01-01T12:30:00.000Z
	return value.replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, 'T$1:$2:$3.$4Z');
}

export function isBackupName(name: string): boolean {
	return NAME_PATTERN.test(name);
}

/** The archive's path, or null for a name that isn't one of ours or would leave the folder */
export function backupPath(name: string, loc: BackupLocations = defaultLocations()): string | null {
	if (!isBackupName(name)) return null;
	return resolveInside(loc.backupsDir, name);
}

async function freeName(loc: BackupLocations, kind: BackupKind): Promise<string> {
	const base = `bookshelf-${KIND_PREFIX[kind]}-${stamp()}`;
	for (let i = 0; i < 100; i++) {
		const name = i === 0 ? `${base}.tar.gz` : `${base}-${i}.tar.gz`;
		const path = join(loc.backupsDir, name);
		if (!existsSync(path) && !existsSync(`${path}.part`)) return name;
	}
	throw new BackupError('Could not pick a file name for the backup', 409);
}

function parseVersion(value: string): [number, number, number] | null {
	const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(value.trim());
	return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** -1, 0 or 1 like a comparator; null when either side isn't a x.y.z version */
export function compareVersions(a: string, b: string): number | null {
	const pa = parseVersion(a);
	const pb = parseVersion(b);
	if (!pa || !pb) return null;
	for (let i = 0; i < 3; i++) {
		if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
	}
	return 0;
}

/**
 * The database schema only moves forward with the app, and every start brings an older database up
 * to date. A database from a newer BookShelf may hold tables and columns this version doesn't know
 * (and would never migrate back), so it is refused.
 */
function checkVersion(manifest: BackupManifest, appVersion: string): void {
	if (!parseVersion(manifest.appVersion)) {
		throw new ArchiveError(`The backup's manifest names an unknown BookShelf version (${JSON.stringify(manifest.appVersion)})`);
	}
	if (compareVersions(manifest.appVersion, appVersion) === 1) {
		throw new ArchiveError(
			`This backup comes from BookShelf ${manifest.appVersion}, newer than this server (${appVersion}). Its database may use a schema this version doesn't know: update BookShelf first, then restore.`
		);
	}
}

export function parseManifest(data: Buffer): BackupManifest {
	let value: unknown;
	try {
		value = JSON.parse(data.toString('utf8'));
	} catch {
		throw new ArchiveError('Not a BookShelf backup: manifest.json is not valid JSON');
	}
	const m = value as Partial<BackupManifest> | null;
	if (!m || typeof m !== 'object' || m.format !== BACKUP_FORMAT) {
		throw new ArchiveError('Not a BookShelf backup: manifest.json belongs to something else');
	}
	if (typeof m.formatVersion !== 'number' || !Number.isInteger(m.formatVersion) || m.formatVersion < 1) {
		throw new ArchiveError('The backup manifest has no valid format version');
	}
	if (m.formatVersion > BACKUP_FORMAT_VERSION) {
		throw new ArchiveError(`This backup uses format ${m.formatVersion}, made by a newer BookShelf: update BookShelf first, then restore`);
	}
	if (typeof m.appVersion !== 'string' || typeof m.createdAt !== 'string') {
		throw new ArchiveError('The backup manifest is missing its version or date');
	}
	if (!Array.isArray(m.sections) || m.sections.some((s) => !(SECTIONS as readonly string[]).includes(s)) || new Set(m.sections).size !== m.sections.length) {
		throw new ArchiveError('The backup manifest lists unknown folders');
	}
	return {
		format: BACKUP_FORMAT,
		formatVersion: m.formatVersion,
		appVersion: m.appVersion,
		createdAt: m.createdAt,
		kind: m.kind && m.kind in KIND_PREFIX ? m.kind : 'manual',
		sections: m.sections,
		files: m.files && typeof m.files === 'object' ? m.files : {},
		database: m.database && typeof m.database === 'object' ? m.database : { bytes: 0, books: 0, users: 0 }
	};
}

// ============================================
// Database checks
// ============================================

/** Opens a database file outside the app and checks it is a sound BookShelf database */
export function checkDatabase(path: string): DatabaseSummary {
	let conn: Database.Database | null = null;
	try {
		conn = new Database(path, { fileMustExist: true });
		const result = conn.pragma('quick_check', { simple: true });
		if (result !== 'ok') throw new ArchiveError(`The database in the backup is damaged (${String(result)})`);
		const tables = new Set(
			(conn.prepare("SELECT LOWER(name) AS name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name)
		);
		for (const table of ['books', 'users', 'settings']) {
			if (!tables.has(table)) throw new ArchiveError(`The database in the backup is not a BookShelf database (no ${table} table)`);
		}
		const count = (sql: string) => (conn!.prepare(sql).get() as { n: number }).n;
		return {
			books: count('SELECT COUNT(*) AS n FROM books'),
			users: count('SELECT COUNT(*) AS n FROM users'),
			admins: count("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'")
		};
	} catch (e) {
		if (e instanceof ArchiveError) throw e;
		throw new ArchiveError(`The database in the backup can't be read: ${e instanceof Error ? e.message : String(e)}`);
	} finally {
		conn?.close();
	}
}

async function removeDatabaseFiles(path: string): Promise<void> {
	await Promise.all(['', '-wal', '-shm', '-journal'].map((suffix) => rm(path + suffix, { force: true })));
}

// ============================================
// Creating a backup
// ============================================

interface SectionItem {
	rel: string;
	abs: string;
	size: number;
	dir: boolean;
}

/**
 * Every folder and regular file under root, sorted. Links and special files are left out, and so
 * are the restore's own folders and names a restore would refuse (a backslash).
 */
async function listSection(root: string): Promise<{ items: SectionItem[]; skipped: number }> {
	const items: SectionItem[] = [];
	let skipped = 0;
	if (!existsSync(root)) return { items, skipped };

	async function walk(dir: string, rel: string): Promise<void> {
		const entries = await readdir(dir, { withFileTypes: true });
		entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
		for (const entry of entries) {
			if (!rel && (entry.name.startsWith(RESERVED_PREFIX) || UNTOUCHED_NAMES.has(entry.name))) continue;
			const childRel = rel ? `${rel}/${entry.name}` : entry.name;
			const abs = join(dir, entry.name);
			if (entry.name.includes('\\')) {
				skipped++;
				continue;
			}
			if (entry.isDirectory()) {
				items.push({ rel: childRel, abs, size: 0, dir: true });
				await walk(abs, childRel);
			} else if (entry.isFile()) {
				const st = await stat(abs).catch(() => null);
				if (st) items.push({ rel: childRel, abs, size: st.size, dir: false });
			} else {
				skipped++;
			}
		}
	}

	await walk(root, '');
	return { items, skipped };
}

export interface CreateBackupOptions {
	kind: BackupKind;
	includeEbooks: boolean;
	locations?: BackupLocations;
	appVersion?: string;
	onProgress?: (progress: BackupProgress) => void;
}

/** Writes a new archive in the backups folder and returns it */
export async function createBackup(opts: CreateBackupOptions): Promise<BackupFile> {
	const loc = opts.locations ?? defaultLocations();
	const appVersion = opts.appVersion ?? APP_CONFIG.version;
	await mkdir(loc.backupsDir, { recursive: true });

	const name = await freeName(loc, opts.kind);
	const finalPath = join(loc.backupsDir, name);
	const partPath = `${finalPath}.part`;
	const snapshot = join(loc.backupsDir, `.snapshot-${randomBytes(6).toString('hex')}.sqlite`);
	const sections: SectionName[] = opts.includeEbooks ? ['covers', 'photos', 'ebooks'] : ['covers', 'photos'];
	let writer: TarGzWriter | null = null;

	try {
		// SQLite's online backup API: a consistent copy of every committed page, WAL included,
		// taken in steps so requests keep being served
		await db.$client.backup(snapshot);
		const summary = checkDatabase(snapshot);
		const databaseBytes = (await stat(snapshot)).size;

		const lists = {} as Record<SectionName, SectionItem[]>;
		const files: Partial<Record<SectionName, SectionCount>> = {};
		let totalFiles = 0;
		for (const section of sections) {
			const { items, skipped } = await listSection(loc.sections[section]);
			if (skipped > 0) log.warn(`Backup leaves out ${skipped} links or oddly named files in ${section}`);
			lists[section] = items;
			const onlyFiles = items.filter((i) => !i.dir);
			files[section] = { count: onlyFiles.length, bytes: onlyFiles.reduce((sum, i) => sum + i.size, 0) };
			totalFiles += onlyFiles.length;
		}

		const manifest: BackupManifest = {
			format: BACKUP_FORMAT,
			formatVersion: BACKUP_FORMAT_VERSION,
			appVersion,
			createdAt: new Date().toISOString(),
			kind: opts.kind,
			sections,
			files,
			database: { bytes: databaseBytes, books: summary.books, users: summary.users }
		};

		writer = createTarGzWriter(partPath);
		await writer.addFile(MANIFEST_NAME, { data: Buffer.from(JSON.stringify(manifest, null, 2)) });
		await writer.addFile(DATABASE_NAME, { path: snapshot }, new Date());
		let done = 0;
		opts.onProgress?.({ files: 0, totalFiles });
		for (const section of sections) {
			await writer.addDirectory(section);
			for (const item of lists[section]) {
				const entryName = `${section}/${item.rel}`;
				if (item.dir) {
					await writer.addDirectory(entryName);
					continue;
				}
				try {
					await writer.addFile(entryName, { path: item.abs });
				} catch (e) {
					// Deleted since the listing: nothing was written for it yet
					if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
				}
				done++;
				if (done % 50 === 0 || done === totalFiles) opts.onProgress?.({ files: done, totalFiles });
			}
		}
		await writer.finish();
		writer = null;
		await rename(partPath, finalPath);
	} catch (e) {
		if (writer) await writer.abort();
		await rm(partPath, { force: true });
		throw e;
	} finally {
		await removeDatabaseFiles(snapshot);
	}

	const st = await stat(finalPath);
	log.info(`Backup written: ${name}`, { size: st.size, kind: opts.kind });
	return { name, kind: opts.kind, size: st.size, createdAt: fromStamp(NAME_PATTERN.exec(name)![2]), manifest: null };
}

// ============================================
// Listing
// ============================================

const manifestCache = new Map<string, { key: string; manifest: BackupManifest | null }>();

async function readBody(entry: TarEntry, max: number): Promise<Buffer> {
	if (entry.size > max) throw new ArchiveError(`"${entry.name}" is too large`);
	const chunks: Buffer[] = [];
	for await (const chunk of entry.body()) chunks.push(chunk);
	return Buffer.concat(chunks);
}

/** The manifest, when it is the first entry (as BookShelf writes it); null otherwise */
async function quickManifest(path: string, st: Stats): Promise<BackupManifest | null> {
	const key = `${st.size}:${st.mtimeMs}`;
	const cached = manifestCache.get(path);
	if (cached?.key === key) return cached.manifest;
	let manifest: BackupManifest | null = null;
	try {
		for await (const entry of readTarGz(path)) {
			if (entry.type === 'file' && classifyEntry(entry.name, entry.type)?.kind === 'manifest') {
				manifest = parseManifest(await readBody(entry, MAX_MANIFEST_BYTES));
			}
			break;
		}
	} catch {
		manifest = null;
	}
	manifestCache.set(path, { key, manifest });
	return manifest;
}

async function listFiles(loc: BackupLocations, withManifest: boolean): Promise<BackupFile[]> {
	if (!existsSync(loc.backupsDir)) return [];
	const out: BackupFile[] = [];
	for (const name of await readdir(loc.backupsDir)) {
		const m = NAME_PATTERN.exec(name);
		if (!m) continue;
		const path = join(loc.backupsDir, name);
		const st = await stat(path).catch(() => null);
		if (!st?.isFile()) continue;
		out.push({
			name,
			kind: PREFIX_KIND[m[1]],
			size: st.size,
			createdAt: fromStamp(m[2]),
			manifest: withManifest ? await quickManifest(path, st) : null
		});
	}
	return out.sort((a, b) => (a.createdAt === b.createdAt ? b.name.localeCompare(a.name) : b.createdAt.localeCompare(a.createdAt)));
}

/** Backups in the backups folder, newest first */
export function listBackups(loc: BackupLocations = defaultLocations()): Promise<BackupFile[]> {
	return listFiles(loc, true);
}

export async function deleteBackup(name: string, loc: BackupLocations = defaultLocations()): Promise<void> {
	const path = backupPath(name, loc);
	if (!path) throw new BackupError('Not a backup file name');
	const job = state().job;
	if (job?.state === 'running' && job.fileName === name) throw new BackupError('This backup is in use by the running job', 409);
	try {
		await unlink(path);
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new BackupError('Backup not found', 404);
		throw e;
	}
	manifestCache.delete(path);
	log.info(`Backup deleted: ${name}`);
}

/** Deletes the oldest automatic backups beyond keep. Manual, uploaded and pre-restore ones stay. */
export async function pruneAutoBackups(keep: number, loc: BackupLocations = defaultLocations()): Promise<string[]> {
	const autos = (await listFiles(loc, false)).filter((f) => f.kind === 'auto');
	const removed: string[] = [];
	for (const file of autos.slice(Math.max(1, keep))) {
		await rm(join(loc.backupsDir, file.name), { force: true });
		removed.push(file.name);
	}
	if (removed.length > 0) log.info(`Removed ${removed.length} old automatic backup(s)`, { removed });
	return removed;
}

// ============================================
// Checking and restoring
// ============================================

export interface InspectOptions {
	appVersion?: string;
	/** Where the database is unpacked to be checked (default: the backups folder) */
	workDir?: string;
}

/**
 * Reads the whole archive without writing anything but a temporary copy of its database: every
 * name and entry type, the manifest, the version and the database itself. Throws ArchiveError.
 */
export async function inspectArchive(path: string, opts: InspectOptions = {}): Promise<ArchiveSummary> {
	const appVersion = opts.appVersion ?? APP_CONFIG.version;
	const workDir = opts.workDir ?? dirname(path);
	const tmpDatabase = join(workDir, `.inspect-${randomBytes(6).toString('hex')}.sqlite`);
	let manifest: BackupManifest | null = null;
	let sawDatabase = false;
	const seenFiles = new Set<string>();
	const sectionsSeen = new Set<SectionName>();
	const files: Partial<Record<SectionName, SectionCount>> = {};

	try {
		for await (const entry of readTarGz(path)) {
			const target = classifyEntry(entry.name, entry.type);
			if (!target) continue;
			const key = target.kind === 'section' ? `${target.section}/${target.path}` : target.kind;
			if (entry.type === 'file') {
				if (seenFiles.has(key)) throw new ArchiveError(`"${entry.name}" appears twice in the archive`);
				seenFiles.add(key);
			}

			if (target.kind === 'manifest') {
				manifest = parseManifest(await readBody(entry, MAX_MANIFEST_BYTES));
				checkVersion(manifest, appVersion); // before reading the rest of a large archive
			} else if (target.kind === 'database') {
				await pipeline(Readable.from(entry.body()), createWriteStream(tmpDatabase, { flags: 'wx' }));
				sawDatabase = true;
			} else {
				if (manifest && !manifest.sections.includes(target.section)) {
					throw new ArchiveError(`The backup holds ${target.section} files its manifest doesn't list`);
				}
				sectionsSeen.add(target.section);
				if (entry.type === 'file') {
					const count = (files[target.section] ??= { count: 0, bytes: 0 });
					count.count++;
					count.bytes += entry.size;
				}
			}
		}

		if (!manifest) throw new ArchiveError('Not a BookShelf backup: manifest.json is missing');
		if (!sawDatabase) throw new ArchiveError('The backup has no database.sqlite');
		for (const section of sectionsSeen) {
			if (!manifest.sections.includes(section)) throw new ArchiveError(`The backup holds ${section} files its manifest doesn't list`);
		}
		const database = checkDatabase(tmpDatabase);
		return { manifest, files, database };
	} finally {
		await removeDatabaseFiles(tmpDatabase);
	}
}

/** Unpacks the archive into the staging folders; every destination is held inside its folder */
async function extractArchive(path: string, loc: BackupLocations, sections: SectionName[], onFile: () => void): Promise<void> {
	const databaseTarget = join(pendingDir(loc), DATABASE_NAME);
	for await (const entry of readTarGz(path)) {
		const target = classifyEntry(entry.name, entry.type);
		if (!target || target.kind === 'manifest') continue;

		if (target.kind === 'database') {
			await writeEntry(entry, databaseTarget);
			continue;
		}
		if (!sections.includes(target.section)) {
			throw new ArchiveError(`The backup holds ${target.section} files its manifest doesn't list`);
		}
		const root = stagingDir(loc, target.section);
		const dest = target.path === '' ? root : resolveInside(root, target.path);
		if (!dest) throw new ArchiveError(`Refused "${entry.name}": it would leave the ${target.section} folder`);
		try {
			if (entry.type === 'directory') {
				await mkdir(dest, { recursive: true });
			} else {
				await mkdir(dirname(dest), { recursive: true });
				await writeEntry(entry, dest);
				onFile();
			}
		} catch (e) {
			const code = (e as NodeJS.ErrnoException).code;
			if (code === 'EEXIST' || code === 'ENOTDIR' || code === 'EISDIR') {
				throw new ArchiveError(`"${entry.name}" clashes with another entry of the archive`);
			}
			throw e;
		}
	}
}

/** Writes an entry to a new file: 'wx' never overwrites and never follows a link */
async function writeEntry(entry: TarEntry, dest: string): Promise<void> {
	await pipeline(Readable.from(entry.body()), createWriteStream(dest, { flags: 'wx', mode: 0o644 }));
}

export interface RestoreOptions {
	locations?: BackupLocations;
	appVersion?: string;
	onStep?: (step: string) => void;
	onProgress?: (progress: BackupProgress) => void;
}

/**
 * Checks the archive, takes a pre-restore backup and stages everything for the swap at the next
 * start. Nothing live changes until then; cancelPendingRestore() throws the staged files away.
 */
export async function stageRestore(name: string, opts: RestoreOptions = {}): Promise<PendingRestore> {
	const loc = opts.locations ?? defaultLocations();
	const path = backupPath(name, loc);
	if (!path) throw new BackupError('Not a backup file name');
	if (!existsSync(path)) throw new BackupError('Backup not found', 404);
	if (readPendingRestore(loc)) throw new BackupError('A restore is already waiting for a restart. Cancel it first.', 409);

	opts.onStep?.('Checking the archive');
	const summary = await inspectArchive(path, { appVersion: opts.appVersion, workDir: loc.backupsDir });
	const { manifest } = summary;

	opts.onStep?.('Backing up the current library');
	const preRestore = await createBackup({
		kind: 'pre-restore',
		includeEbooks: manifest.sections.includes('ebooks'),
		locations: loc,
		appVersion: opts.appVersion,
		onProgress: opts.onProgress
	});

	opts.onStep?.('Unpacking the backup');
	clearStagedRestore(loc);
	try {
		await mkdir(pendingDir(loc), { recursive: true });
		for (const section of manifest.sections) {
			await mkdir(loc.sections[section], { recursive: true });
			await mkdir(stagingDir(loc, section));
		}
		const totalFiles = Object.values(summary.files).reduce((sum, c) => sum + (c?.count ?? 0), 0);
		let done = 0;
		opts.onProgress?.({ files: 0, totalFiles });
		await extractArchive(path, loc, manifest.sections, () => {
			done++;
			if (done % 50 === 0 || done === totalFiles) opts.onProgress?.({ files: done, totalFiles });
		});
		if (done !== totalFiles) throw new ArchiveError('The archive changed while it was being restored');

		opts.onStep?.('Checking the restored database');
		checkDatabase(join(pendingDir(loc), DATABASE_NAME));

		const pending: PendingRestore = {
			source: name,
			stagedAt: new Date().toISOString(),
			preRestoreBackup: preRestore.name,
			archiveAppVersion: manifest.appVersion,
			archiveCreatedAt: manifest.createdAt,
			sections: manifest.sections
		};
		writePendingRestore(loc, pending);
		log.info(`Restore of ${name} staged; it applies at the next start`, { preRestoreBackup: preRestore.name });
		return pending;
	} catch (e) {
		clearStagedRestore(loc);
		throw e;
	}
}

/** Throws the staged restore away. False when none was waiting. */
export function cancelPendingRestore(loc: BackupLocations = defaultLocations()): boolean {
	const job = state().job;
	if (job?.state === 'running' && job.kind === 'restore') throw new BackupError('A restore is being prepared. Wait for it to finish.', 409);
	if (!readPendingRestore(loc)) return false;
	clearStagedRestore(loc);
	log.info('Pending restore cancelled');
	return true;
}

/**
 * Saves an uploaded archive in the backups folder after checking all of it. A file that fails
 * the check is deleted and the reason thrown as ArchiveError.
 */
export async function saveUploadedBackup(
	body: ReadableStream<Uint8Array>,
	opts: { locations?: BackupLocations; appVersion?: string } = {}
): Promise<{ file: BackupFile; summary: ArchiveSummary }> {
	const loc = opts.locations ?? defaultLocations();
	await mkdir(loc.backupsDir, { recursive: true });
	const name = await freeName(loc, 'upload');
	const finalPath = join(loc.backupsDir, name);
	const partPath = `${finalPath}.part`;
	try {
		await pipeline(Readable.fromWeb(body as WebReadableStream<Uint8Array>), createWriteStream(partPath, { flags: 'wx' }));
		const summary = await inspectArchive(partPath, { appVersion: opts.appVersion, workDir: loc.backupsDir });
		await rename(partPath, finalPath);
		const st = await stat(finalPath);
		log.info(`Backup uploaded: ${name}`, { size: st.size });
		return { file: { name, kind: 'upload', size: st.size, createdAt: fromStamp(NAME_PATTERN.exec(name)![2]), manifest: summary.manifest }, summary };
	} catch (e) {
		await rm(partPath, { force: true });
		throw e;
	}
}

// ============================================
// Jobs (one at a time, in the background)
// ============================================

export interface BackupJob {
	id: number;
	kind: 'backup' | 'restore';
	trigger: 'manual' | 'scheduled';
	state: 'running' | 'done' | 'failed';
	step: string;
	startedAt: string;
	finishedAt: string | null;
	error: string | null;
	/** The archive being written or restored */
	fileName: string | null;
	progress: BackupProgress | null;
}

interface BackupState {
	job: BackupJob | null;
	promise: Promise<void> | null;
	nextId: number;
	bootAt: number;
	lastScheduledAttemptAt: number | null;
}

const STATE_KEY = Symbol.for('bookshelf.backup');
const SCHEDULER_KEY = Symbol.for('bookshelf.backupScheduler');
type BackupGlobal = typeof globalThis & { [STATE_KEY]?: BackupState; [SCHEDULER_KEY]?: ReturnType<typeof setInterval> };

function state(): BackupState {
	const g = globalThis as BackupGlobal;
	g[STATE_KEY] ??= { job: null, promise: null, nextId: 1, bootAt: Date.now(), lastScheduledAttemptAt: null };
	return g[STATE_KEY];
}

export function getBackupJob(): BackupJob | null {
	const job = state().job;
	return job ? { ...job, progress: job.progress ? { ...job.progress } : null } : null;
}

/** Resolves when the running job (if any) has finished. For tests and shutdown. */
export function waitForBackupJob(): Promise<void> {
	return state().promise ?? Promise.resolve();
}

function startJob(kind: BackupJob['kind'], trigger: BackupJob['trigger'], fileName: string | null, run: (job: BackupJob) => Promise<void>): BackupJob {
	const s = state();
	if (s.job?.state === 'running') throw new BackupError('A backup or restore is already running', 409);
	const job: BackupJob = {
		id: s.nextId++,
		kind,
		trigger,
		state: 'running',
		step: kind === 'backup' ? 'Writing the backup' : 'Starting',
		startedAt: new Date().toISOString(),
		finishedAt: null,
		error: null,
		fileName,
		progress: null
	};
	s.job = job;
	s.promise = run(job)
		.then(
			() => {
				job.state = 'done';
				job.step = 'Done';
			},
			(e: unknown) => {
				job.state = 'failed';
				job.error = e instanceof Error ? e.message : String(e);
				if (httpStatusOf(e) === null) log.error(`${kind === 'backup' ? 'Backup' : 'Restore'} failed`, { error: job.error });
				else log.warn(`${kind === 'backup' ? 'Backup' : 'Restore'} refused`, { error: job.error });
			}
		)
		.finally(() => {
			job.finishedAt = new Date().toISOString();
			s.promise = null;
		});
	return { ...job };
}

export function startManualBackup(includeEbooks: boolean, loc: BackupLocations = defaultLocations()): BackupJob {
	return startJob('backup', 'manual', null, async (job) => {
		const file = await createBackup({
			kind: 'manual',
			includeEbooks,
			locations: loc,
			onProgress: (p) => (job.progress = p)
		});
		job.fileName = file.name;
	});
}

export function startRestore(name: string, loc: BackupLocations = defaultLocations()): BackupJob {
	const path = backupPath(name, loc);
	if (!path) throw new BackupError('Not a backup file name');
	if (!existsSync(path)) throw new BackupError('Backup not found', 404);
	if (readPendingRestore(loc)) throw new BackupError('A restore is already waiting for a restart. Cancel it first.', 409);
	return startJob('restore', 'manual', name, async (job) => {
		await stageRestore(name, {
			locations: loc,
			onStep: (step) => {
				job.step = step;
				job.progress = null;
			},
			onProgress: (p) => (job.progress = p)
		});
	});
}

// ============================================
// Schedule
// ============================================

/** Allowed automatic backup intervals in hours (0 = off) */
export const BACKUP_INTERVAL_HOURS = [0, 6, 12, 24, 168] as const;
export const BACKUP_RETENTION_MAX = 100;
const HOUR_MS = 60 * 60 * 1000;
export const BACKUP_TICK_MS = 5 * 60 * 1000;

export interface BackupSchedule {
	intervalHours: number;
	includeEbooks: boolean;
	retention: number;
	lastAutoAt: string | null;
	nextRunAt: string | null;
}

export async function getBackupSchedule(loc: BackupLocations = defaultLocations()): Promise<BackupSchedule> {
	const [interval, includeEbooks, retention] = await Promise.all([
		getSetting('backup.interval_hours'),
		getSetting('backup.include_ebooks'),
		getSetting('backup.retention_count')
	]);
	const intervalHours = (BACKUP_INTERVAL_HOURS as readonly number[]).includes(Number(interval)) ? Number(interval) : 0;
	const keep = Math.min(BACKUP_RETENTION_MAX, Math.max(1, parseInt(retention, 10) || 7));
	const lastAutoAt = (await listFiles(loc, false)).find((f) => f.kind === 'auto')?.createdAt ?? null;

	let nextRunAt: string | null = null;
	if (intervalHours > 0) {
		const s = state();
		let next = lastAutoAt ? Date.parse(lastAutoAt) + intervalHours * HOUR_MS : s.bootAt + BACKUP_TICK_MS;
		// After a failed attempt the next one waits an hour (or the interval, when shorter)
		if (s.lastScheduledAttemptAt !== null) next = Math.max(next, s.lastScheduledAttemptAt + Math.min(intervalHours * HOUR_MS, HOUR_MS));
		nextRunAt = new Date(next).toISOString();
	}
	return { intervalHours, includeEbooks: includeEbooks === 'true', retention: keep, lastAutoAt, nextRunAt };
}

export async function saveBackupSchedule(values: { intervalHours: number; includeEbooks: boolean; retention: number }): Promise<void> {
	if (!(BACKUP_INTERVAL_HOURS as readonly number[]).includes(values.intervalHours)) {
		throw new BackupError(`Interval must be one of ${BACKUP_INTERVAL_HOURS.join(', ')} hours`);
	}
	if (!Number.isInteger(values.retention) || values.retention < 1 || values.retention > BACKUP_RETENTION_MAX) {
		throw new BackupError(`Keep between 1 and ${BACKUP_RETENTION_MAX} automatic backups`);
	}
	await setSettings({
		'backup.interval_hours': String(values.intervalHours),
		'backup.include_ebooks': values.includeEbooks ? 'true' : 'false',
		'backup.retention_count': String(values.retention)
	});
}

export type BackupTickOutcome = 'busy' | 'pending-restore' | 'off' | 'not-due' | 'started' | 'error';

/** One scheduler check; the clock is injectable for tests */
export async function backupSchedulerTick(now: number = Date.now(), loc: BackupLocations = defaultLocations()): Promise<BackupTickOutcome> {
	try {
		if (state().job?.state === 'running') return 'busy';
		// The next start replaces everything anyway
		if (readPendingRestore(loc)) return 'pending-restore';
		const schedule = await getBackupSchedule(loc);
		if (schedule.nextRunAt === null) return 'off';
		if (now < Date.parse(schedule.nextRunAt)) return 'not-due';

		state().lastScheduledAttemptAt = now;
		startJob('backup', 'scheduled', null, async (job) => {
			try {
				const file = await createBackup({
					kind: 'auto',
					includeEbooks: schedule.includeEbooks,
					locations: loc,
					onProgress: (p) => (job.progress = p)
				});
				job.fileName = file.name;
				state().lastScheduledAttemptAt = null;
				await pruneAutoBackups(schedule.retention, loc);
				// The admin ntfy topic, when one is set
				await notifyBackupCompleted(file.name).catch(() => {});
			} catch (e) {
				await sendSystemNotification({
					title: 'Automatic backup failed',
					message: `BookShelf could not write its automatic backup: ${e instanceof Error ? e.message : String(e)}. It tries again within the hour.`,
					priority: 4,
					tags: ['warning']
				}).catch(() => {});
				throw e;
			}
		});
		return 'started';
	} catch (e) {
		if (e instanceof BackupError && e.status === 409) return 'busy';
		log.error('Scheduled backup check failed', { error: e instanceof Error ? e.message : String(e) });
		return 'error';
	}
}

/** Removes what a crash mid-backup or mid-restore left behind. Only at startup, with no job running. */
async function removeLeftovers(loc: BackupLocations): Promise<void> {
	if (!existsSync(loc.backupsDir)) return;
	for (const name of await readdir(loc.backupsDir)) {
		if (name.endsWith('.tar.gz.part') || name.startsWith('.snapshot-') || name.startsWith('.inspect-')) {
			await rm(join(loc.backupsDir, name), { force: true });
		}
	}
	// Staged files without the marker: a restore that never finished staging
	if (!readPendingRestore(loc)) clearStagedRestore(loc);
}

/** Start the background loop (idempotent): clean leftovers, then check every five minutes */
export function startBackupScheduler(): void {
	const g = globalThis as BackupGlobal;
	if (g[SCHEDULER_KEY]) return;
	state().bootAt = Date.now();
	const loc = defaultLocations();
	void removeLeftovers(loc).catch((e) => log.error('Failed to clean up after an interrupted backup', { error: e instanceof Error ? e.message : String(e) }));
	const last = readLastRestore(loc);
	if (last && !last.ok) log.error(`The restore of ${last.source} at ${last.appliedAt} failed`, { errors: last.errors });

	const interval = setInterval(() => void backupSchedulerTick(), BACKUP_TICK_MS);
	interval.unref?.();
	g[SCHEDULER_KEY] = interval;
}

// ============================================
// Overview for the admin panel
// ============================================

export interface BackupOverview {
	backups: BackupFile[];
	totalBytes: number;
	job: BackupJob | null;
	pending: PendingRestore | null;
	lastRestore: RestoreOutcome | null;
	schedule: BackupSchedule;
	backupsDir: string;
	appVersion: string;
}

export async function getBackupOverview(loc: BackupLocations = defaultLocations()): Promise<BackupOverview> {
	const backups = await listBackups(loc);
	return {
		backups,
		totalBytes: backups.reduce((sum, b) => sum + b.size, 0),
		job: getBackupJob(),
		pending: readPendingRestore(loc),
		lastRestore: readLastRestore(loc),
		schedule: await getBackupSchedule(loc),
		backupsDir: loc.backupsDir,
		appVersion: APP_CONFIG.version
	};
}
