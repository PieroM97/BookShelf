/**
 * Backup archives: a gzip-compressed tar (ustar, with PAX records for long names and large files),
 * written and read as streams so a library of ebooks never has to fit in memory. Any tar tool can
 * list or unpack one (`tar -tzf bookshelf-backup-….tar.gz`).
 *
 * Layout:
 *   manifest.json      what the archive holds and which BookShelf version made it (written first)
 *   database.sqlite    a consistent snapshot of the SQLite database
 *   covers/…           static/covers
 *   photos/…           static/photos
 *   ebooks/…           static/ebooks (optional)
 *
 * Reading accepts regular files and folders only: links, devices and every other entry type are
 * refused, and so is a name that is absolute or holds `..`, `.`, an empty segment, a backslash or
 * a NUL byte. classifyEntry() then places each entry in the layout above or refuses it.
 */
import { createReadStream, createWriteStream } from 'fs';
import { stat } from 'fs/promises';
import { once } from 'events';
import { pipeline } from 'stream/promises';
import { createGunzip, createGzip } from 'zlib';

const BLOCK = 512;
/** PAX and GNU long-name records are read into memory: cap them */
const MAX_META_BYTES = 1024 * 1024;
const MAX_NAME_BYTES = 4096;
/** Largest size the 12-byte octal field holds (8 GiB - 1): anything bigger goes in a PAX record */
const MAX_OCTAL_SIZE = 0o77777777777;

export const MANIFEST_NAME = 'manifest.json';
export const DATABASE_NAME = 'database.sqlite';
export const SECTIONS = ['covers', 'photos', 'ebooks'] as const;
export type SectionName = (typeof SECTIONS)[number];
/** Folder names the restore uses inside a section folder; never taken from an archive */
export const RESERVED_PREFIX = '.bookshelf-';

/** The archive is damaged, not a BookShelf backup, or holds something a restore must refuse */
export class ArchiveError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ArchiveError';
	}
}

// ============================================
// Names
// ============================================

/**
 * The path segments of an entry name, or [] for the archive root ("./"). Throws ArchiveError for
 * a name that could leave the folder it is unpacked into.
 */
export function entrySegments(raw: string): string[] {
	let name = raw;
	while (name.startsWith('./')) name = name.slice(2);
	if (name === '.' || name === '') return [];
	if (name.endsWith('/')) name = name.slice(0, -1);
	if (name.includes('\0')) throw new ArchiveError(`Refused "${printable(raw)}": the name holds a NUL byte`);
	if (name.includes('\\')) throw new ArchiveError(`Refused "${printable(raw)}": backslashes are not allowed in names`);
	if (name.startsWith('/')) throw new ArchiveError(`Refused "${printable(raw)}": absolute paths are not allowed`);
	if (Buffer.byteLength(name) > MAX_NAME_BYTES) throw new ArchiveError(`Refused "${printable(raw.slice(0, 80))}…": the name is too long`);
	const segments = name.split('/');
	for (const s of segments) {
		if (s === '..') throw new ArchiveError(`Refused "${printable(raw)}": ".." would leave the restore folder`);
		if (s === '' || s === '.') throw new ArchiveError(`Refused "${printable(raw)}": empty or "." path segment`);
	}
	return segments;
}

export type EntryTarget =
	| { kind: 'manifest' }
	| { kind: 'database' }
	/** path is relative to the section folder, '' for the folder itself */
	| { kind: 'section'; section: SectionName; path: string };

/** Where an entry goes in a restore, null for the archive root. Throws for anything else. */
export function classifyEntry(raw: string, type: 'file' | 'directory'): EntryTarget | null {
	const segments = entrySegments(raw);
	if (segments.length === 0) return null;
	const [top, ...rest] = segments;

	if (rest.length === 0 && type === 'file') {
		if (top === MANIFEST_NAME) return { kind: 'manifest' };
		if (top === DATABASE_NAME) return { kind: 'database' };
	}
	if ((SECTIONS as readonly string[]).includes(top)) {
		if (rest.length === 0 && type === 'file') {
			throw new ArchiveError(`Refused "${printable(raw)}": ${top} must be a folder`);
		}
		if (rest.length > 0 && rest[0].startsWith(RESERVED_PREFIX)) {
			throw new ArchiveError(`Refused "${printable(raw)}": names starting with ${RESERVED_PREFIX} are reserved`);
		}
		return { kind: 'section', section: top as SectionName, path: rest.join('/') };
	}
	throw new ArchiveError(`Refused "${printable(raw)}": not part of a BookShelf backup`);
}

function printable(value: string): string {
	// eslint-disable-next-line no-control-regex
	return value.replace(/[\x00-\x1f\x7f]/g, '?').slice(0, 300);
}

// ============================================
// Writing
// ============================================

export interface TarGzWriter {
	addDirectory(name: string, mtime?: Date): Promise<void>;
	/** Stores a file from disk (exactly the size it had when added) or from memory */
	addFile(name: string, source: { path: string } | { data: Buffer }, mtime?: Date): Promise<void>;
	/** Ends the archive and waits until it is fully on disk */
	finish(): Promise<void>;
	/** Stops writing; the partial file is left for the caller to delete */
	abort(): Promise<void>;
}

/** Creates outPath (refusing to overwrite) and returns a writer for it */
export function createTarGzWriter(outPath: string): TarGzWriter {
	const gzip = createGzip({ level: 6 });
	const out = createWriteStream(outPath, { flags: 'wx' });
	let failure: Error | null = null;
	const done = pipeline(gzip, out).catch((e: Error) => {
		failure = e;
		throw e;
	});
	done.catch(() => {}); // reported by write() and finish()
	let paxIndex = 0;

	async function write(buf: Buffer): Promise<void> {
		if (failure) throw failure;
		if (!gzip.write(buf)) await Promise.race([once(gzip, 'drain'), done]);
	}

	async function writeHeaders(name: string, size: number, type: '0' | '5', mtime: Date): Promise<void> {
		const seconds = Math.floor(mtime.getTime() / 1000);
		const pax: [string, string][] = [];
		const plain = /^[\x20-\x7e]*$/.test(name) && name.length <= 100;
		if (!plain) pax.push(['path', name]);
		if (size > MAX_OCTAL_SIZE) pax.push(['size', String(size)]);
		if (pax.length > 0) {
			const body = Buffer.from(pax.map(([k, v]) => paxRecord(k, v)).join(''), 'utf8');
			await write(header(`PaxHeaders/${paxIndex++}`, body.length, 'x', seconds, 0o644));
			await write(body);
			await write(padding(body.length));
		}
		const fallback = plain ? name : Buffer.from(name, 'utf8').subarray(0, 100).toString('latin1');
		await write(header(fallback, size > MAX_OCTAL_SIZE ? 0 : size, type, seconds, type === '5' ? 0o755 : 0o644));
	}

	return {
		async addDirectory(name, mtime = new Date()) {
			await writeHeaders(name.endsWith('/') ? name : `${name}/`, 0, '5', mtime);
		},

		async addFile(name, source, mtime) {
			if ('data' in source) {
				await writeHeaders(name, source.data.length, '0', mtime ?? new Date());
				await write(source.data);
				await write(padding(source.data.length));
				return;
			}
			const st = await stat(source.path);
			const size = st.size;
			await writeHeaders(name, size, '0', mtime ?? st.mtime);
			let written = 0;
			if (size > 0) {
				// A file that grows while it is read is cut at its size; one that shrinks is padded
				for await (const chunk of createReadStream(source.path, { start: 0, end: size - 1 })) {
					const buf = chunk as Buffer;
					const take = Math.min(buf.length, size - written);
					if (take <= 0) break;
					await write(take === buf.length ? buf : buf.subarray(0, take));
					written += take;
				}
			}
			if (written < size) await write(Buffer.alloc(size - written));
			await write(padding(size));
		},

		async finish() {
			await write(Buffer.alloc(BLOCK * 2));
			gzip.end();
			await done;
		},

		async abort() {
			gzip.destroy();
			out.destroy();
			await done.catch(() => {});
		}
	};
}

function header(name: string, size: number, type: '0' | '5' | 'x', mtime: number, mode: number): Buffer {
	const buf = Buffer.alloc(BLOCK);
	buf.write(name, 0, 100, 'latin1');
	writeOctal(buf, mode, 100, 8);
	writeOctal(buf, 0, 108, 8); // uid
	writeOctal(buf, 0, 116, 8); // gid
	writeOctal(buf, size, 124, 12);
	writeOctal(buf, Math.max(0, mtime), 136, 12);
	buf.fill(0x20, 148, 156); // checksum counts as spaces while summing
	buf.write(type, 156, 1, 'latin1');
	buf.write('ustar\0', 257, 6, 'latin1');
	buf.write('00', 263, 2, 'latin1');
	let sum = 0;
	for (const b of buf) sum += b;
	buf.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'latin1');
	return buf;
}

function writeOctal(buf: Buffer, value: number, offset: number, length: number): void {
	buf.write(`${Math.floor(value).toString(8).padStart(length - 1, '0')}\0`, offset, length, 'latin1');
}

/** "<length> <key>=<value>\n", where length counts the whole record including its own digits */
function paxRecord(key: string, value: string): string {
	const body = ` ${key}=${value}\n`;
	const base = Buffer.byteLength(body, 'utf8');
	let length = base + String(base).length;
	if (String(length).length !== String(base).length) length = base + String(length).length;
	return `${length}${body}`;
}

function padding(size: number): Buffer {
	const rest = size % BLOCK;
	return rest === 0 ? Buffer.alloc(0) : Buffer.alloc(BLOCK - rest);
}

// ============================================
// Reading
// ============================================

export interface TarEntry {
	/** The stored name (after PAX or GNU long-name records), not yet checked: see classifyEntry() */
	name: string;
	type: 'file' | 'directory';
	size: number;
	/** The file's bytes, exactly size of them; left unread, they are skipped */
	body(): AsyncIterable<Buffer>;
}

/** Pulls exact byte counts out of a chunked stream */
class ByteSource {
	private chunks: Buffer[] = [];
	private buffered = 0;
	private ended = false;

	constructor(private readonly iterator: AsyncIterator<Buffer>) {}

	private async fill(): Promise<boolean> {
		if (this.ended) return false;
		const next = await this.iterator.next();
		if (next.done) {
			this.ended = true;
			return false;
		}
		const chunk: Buffer = Buffer.isBuffer(next.value) ? next.value : Buffer.from(next.value as Uint8Array);
		if (chunk.length > 0) {
			this.chunks.push(chunk);
			this.buffered += chunk.length;
		}
		return true;
	}

	/** n bytes, or null at a clean end of data */
	async readExact(n: number): Promise<Buffer | null> {
		while (this.buffered < n) {
			if (!(await this.fill())) {
				if (this.buffered === 0) return null;
				throw new ArchiveError('The archive is cut short');
			}
		}
		const out = Buffer.allocUnsafe(n);
		let offset = 0;
		while (offset < n) {
			const chunk = this.chunks[0];
			const take = Math.min(chunk.length, n - offset);
			chunk.copy(out, offset, 0, take);
			offset += take;
			if (take === chunk.length) this.chunks.shift();
			else this.chunks[0] = chunk.subarray(take);
		}
		this.buffered -= n;
		return out;
	}

	async *stream(n: number): AsyncGenerator<Buffer> {
		let left = n;
		while (left > 0) {
			if (this.buffered === 0 && !(await this.fill())) throw new ArchiveError('The archive is cut short');
			if (this.buffered === 0) continue;
			const chunk = this.chunks[0];
			if (chunk.length <= left) {
				this.chunks.shift();
				this.buffered -= chunk.length;
				left -= chunk.length;
				yield chunk;
			} else {
				this.chunks[0] = chunk.subarray(left);
				this.buffered -= left;
				yield chunk.subarray(0, left);
				left = 0;
			}
		}
	}

	async skip(n: number): Promise<void> {
		// eslint-disable-next-line @typescript-eslint/no-unused-vars
		for await (const _ of this.stream(n)) {
			/* discard */
		}
	}
}

/**
 * Reads a .tar.gz entry by entry. Throws ArchiveError for a damaged archive or an entry type a
 * backup never holds (links, devices, sparse files…). Names are returned as stored: check them
 * with classifyEntry() before using them.
 */
export async function* readTarGz(path: string): AsyncGenerator<TarEntry> {
	const gunzip = createGunzip();
	const piping = pipeline(createReadStream(path), gunzip);
	piping.catch(() => {}); // surfaced through the iterator below
	const source = new ByteSource(gunzip[Symbol.asyncIterator]());

	try {
		let longName: string | null = null;
		let pax: Map<string, string> | null = null;

		for (;;) {
			const block = await source.readExact(BLOCK).catch(rethrowAsArchiveError);
			if (block === null) throw new ArchiveError('The archive ends without its end marker: it may be incomplete');
			if (block.every((b) => b === 0)) return; // end of archive

			const h = parseHeader(block);
			const dataBlocks = Math.ceil(h.size / BLOCK) * BLOCK;

			if (h.type === 'x' || h.type === 'L' || h.type === 'g') {
				if (h.size > MAX_META_BYTES) throw new ArchiveError('An extended header is too large');
				const data = h.size === 0 ? Buffer.alloc(0) : await source.readExact(h.size).catch(rethrowAsArchiveError);
				if (data === null) throw new ArchiveError('The archive is cut short');
				await source.skip(dataBlocks - h.size).catch(rethrowAsArchiveError);
				if (h.type === 'x') pax = parsePax(data);
				else if (h.type === 'L') longName = data.toString('utf8').replace(/\0+$/, '');
				continue; // 'g' (global) records only carry metadata a restore doesn't use
			}

			const name = pax?.get('path') ?? longName ?? h.name;
			const paxSize = pax?.get('size');
			const size = paxSize !== undefined ? parseDecimal(paxSize) : h.size;
			longName = null;
			pax = null;

			let type: 'file' | 'directory';
			if (h.type === '0' || h.type === '\0' || h.type === '7') type = 'file';
			else if (h.type === '5') type = 'directory';
			else throw new ArchiveError(`Refused "${printable(name)}": ${describeType(h.type)} (backups hold only files and folders)`);

			// Whatever the consumer leaves unread (all of it, or the rest after a break) is skipped, and
			// so is any data a folder entry declares
			const padded = Math.ceil(size / BLOCK) * BLOCK;
			let read = 0;
			let opened = false;
			const entry: TarEntry = {
				name,
				type,
				size: type === 'directory' ? 0 : size,
				body: () => {
					if (opened) throw new Error('An entry body can be read only once');
					opened = true;
					if (type === 'directory') return (async function* () {})();
					return (async function* () {
						for await (const chunk of wrapErrors(source.stream(size))) {
							read += chunk.length;
							yield chunk;
						}
					})();
				}
			};
			yield entry;
			await source.skip(padded - read).catch(rethrowAsArchiveError);
		}
	} finally {
		gunzip.destroy();
		await piping.catch(() => {});
	}
}

async function* wrapErrors(inner: AsyncGenerator<Buffer>): AsyncGenerator<Buffer> {
	try {
		yield* inner;
	} catch (e) {
		rethrowAsArchiveError(e);
	}
}

function rethrowAsArchiveError(e: unknown): never {
	if (e instanceof ArchiveError) throw e;
	const code = (e as NodeJS.ErrnoException)?.code;
	if (typeof code === 'string' && code.startsWith('Z_')) {
		throw new ArchiveError('The file is damaged or is not a .tar.gz archive');
	}
	throw e;
}

interface RawHeader {
	name: string;
	size: number;
	type: string;
}

function parseHeader(block: Buffer): RawHeader {
	const stored = parseNumber(block, 148, 8, 'checksum');
	let sum = 0;
	for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 0x20 : block[i];
	if (stored !== sum) throw new ArchiveError('The archive is damaged (bad header checksum) or is not a tar archive');

	let name = cString(block, 0, 100);
	const magic = block.toString('latin1', 257, 263);
	if (magic === 'ustar\0') {
		const prefix = cString(block, 345, 155);
		if (prefix) name = `${prefix}/${name}`;
	}
	return {
		name,
		size: parseNumber(block, 124, 12, 'size'),
		type: block.toString('latin1', 156, 157)
	};
}

function cString(block: Buffer, offset: number, length: number): string {
	const field = block.subarray(offset, offset + length);
	const end = field.indexOf(0);
	return field.subarray(0, end === -1 ? length : end).toString('utf8');
}

/** Octal (NUL/space padded) or GNU base-256 numeric field */
function parseNumber(block: Buffer, offset: number, length: number, what: string): number {
	const field = block.subarray(offset, offset + length);
	if (field[0] & 0x80) {
		let value = field[0] & 0x7f;
		for (let i = 1; i < length; i++) {
			value = value * 256 + field[i];
			if (value > Number.MAX_SAFE_INTEGER) throw new ArchiveError(`The archive is damaged (${what} out of range)`);
		}
		return value;
	}
	const text = field.toString('latin1').replace(/[\0 ]+$/, '').replace(/^[ ]+/, '');
	if (text === '') return 0;
	if (!/^[0-7]+$/.test(text)) throw new ArchiveError(`The archive is damaged (bad ${what} field) or is not a tar archive`);
	return parseInt(text, 8);
}

function parseDecimal(text: string): number {
	if (!/^\d{1,16}$/.test(text)) throw new ArchiveError('The archive is damaged (bad size record)');
	const value = Number(text);
	if (!Number.isSafeInteger(value)) throw new ArchiveError('The archive is damaged (size out of range)');
	return value;
}

function parsePax(data: Buffer): Map<string, string> {
	const records = new Map<string, string>();
	let pos = 0;
	while (pos < data.length) {
		if (data[pos] === 0) break;
		const space = data.indexOf(0x20, pos);
		if (space === -1) throw new ArchiveError('The archive is damaged (bad extended header)');
		const length = Number(data.toString('latin1', pos, space));
		if (!Number.isInteger(length) || length <= space - pos || pos + length > data.length) {
			throw new ArchiveError('The archive is damaged (bad extended header)');
		}
		const record = data.toString('utf8', space + 1, pos + length - 1); // without the trailing \n
		const eq = record.indexOf('=');
		if (eq > 0) records.set(record.slice(0, eq), record.slice(eq + 1));
		pos += length;
	}
	return records;
}

function describeType(type: string): string {
	switch (type) {
		case '1':
			return 'a hard link';
		case '2':
			return 'a symbolic link';
		case '3':
		case '4':
			return 'a device file';
		case '6':
			return 'a named pipe';
		case 'S':
			return 'a sparse file';
		default:
			return `an unsupported entry type (${JSON.stringify(type)})`;
	}
}
