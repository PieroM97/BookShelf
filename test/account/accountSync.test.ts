import { describe, it, expect } from 'vitest';
import { announceAccountChange, onAccountChange } from '#lib/utils/accountSync.ts';

const tick = () => new Promise((r) => setTimeout(r, 20));

describe('account change between tabs', () => {
	it('reaches listeners in other tabs', async () => {
		let heard = 0;
		const stop = onAccountChange(() => heard++);

		announceAccountChange();
		await tick();
		expect(heard).toBe(1);

		stop();
		announceAccountChange();
		await tick();
		expect(heard).toBe(1);
	});
});
