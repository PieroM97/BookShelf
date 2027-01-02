import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

function walk(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		return statSync(path).isDirectory() ? walk(path) : [path];
	});
}

// "Admin → Settings → Storage", "Admin > Widgets & API", "Account & settings → Devices", "My Account",
// in any language: the menus and the page title those directions named are gone
const OLD_PROSE =
	/Account & settings\s*[→>]|Account e impostazioni\s*[→>]|Compte et paramètres\s*[→>]|Konto und Einstellungen\s*[→>]|\b(Admin|Amministrazione|Administration)\s*[→>]|\*\*My Account\*\*|\bIn My Account\b/;

describe('links and directions to the old settings pages', () => {
	it('every link to System Settings names a section', () => {
		const BARE = /["'`]\/admin\/settings["'`?#]/;
		const offenders = walk('src').filter((file) => BARE.test(readFileSync(file, 'utf8')));
		expect(offenders).toEqual([]);
	});

	it('no message or comment in the source points through the old menus', () => {
		const offenders = walk('src').filter((file) => OLD_PROSE.test(readFileSync(file, 'utf8')));
		expect(offenders).toEqual([]);
	});

	it('the user docs point through Settings', () => {
		const docs = walk('docs').filter((file) => file.endsWith('.md') && !file.startsWith('docs/superpowers/'));
		const offenders = ['README.md', ...docs].filter((file) => OLD_PROSE.test(readFileSync(file, 'utf8')));
		expect(offenders).toEqual([]);
	});
});
