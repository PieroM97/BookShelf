import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The home-server compose file (deploy/docker-compose.yml), read as text: what the updater and the app rely on.
const compose = readFileSync(join(process.cwd(), 'deploy', 'docker-compose.yml'), 'utf8');

/** The list items under a key such as `ports:` or `volumes:` of the service */
function items(key: string): string[] {
	const lines = compose.split('\n');
	const start = lines.findIndex((l) => l.trim() === `${key}:` && l.startsWith('    '));
	if (start < 0) return [];
	const out: string[] = [];
	for (const line of lines.slice(start + 1)) {
		const m = /^\s+-\s+(.*)$/.exec(line);
		if (!m) break;
		out.push(m[1].replace(/^["']|["']$/g, ''));
	}
	return out;
}

describe('deploy/docker-compose.yml', () => {
	it('runs the fork image at the version pinned in .env', () => {
		expect(compose).toContain('image: ghcr.io/pierom97/bookshelf:${BOOKSHELF_VERSION:?');
	});

	it('listens on 127.0.0.1 only', () => {
		const ports = items('ports');
		expect(ports.length).toBeGreaterThan(0);
		for (const p of ports) expect(p.startsWith('127.0.0.1:')).toBe(true);
	});

	it('mounts every folder the app writes to', () => {
		// host:container — the host side holds ${DATA_DIR:-...}, so the container path is after the last colon
		const targets = items('volumes').map((v) => v.split(':').at(-1));
		expect(targets).toEqual(
			expect.arrayContaining(['/data', '/logs', '/app/static/covers', '/app/static/ebooks', '/app/static/photos', '/app/data/audiobooks'])
		);
	});

	it('keeps the database where the updater copies it from, and requires the secrets', () => {
		const env = items('environment');
		expect(env).toContain('DATABASE_PATH=/data/bookshelf.sqlite');
		expect(env.some((e) => e.startsWith('SESSION_SECRET=${SESSION_SECRET:?'))).toBe(true);
		expect(env.some((e) => e.startsWith('ORIGIN=${ORIGIN:?'))).toBe(true);
	});
});
