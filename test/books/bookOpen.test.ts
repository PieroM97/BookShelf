import { describe, it, expect } from 'vitest';
import {
	shouldAnimateBookOpen,
	containedRect,
	coverFitRect,
	liftTransform,
	landingPath,
	unfoldHinge
} from '#lib/utils/bookOpen.ts';

const base = {
	type: 'goto',
	toRouteId: '/books/[id]',
	fromPath: '/books',
	toPath: '/books/5',
	willUnload: false,
	reducedMotion: false,
	modifiedClick: false
};

describe('shouldAnimateBookOpen', () => {
	it('animates a goto from the library to a book page', () => {
		expect(shouldAnimateBookOpen(base)).toBe(true);
	});

	it('animates a plain link click', () => {
		expect(shouldAnimateBookOpen({ ...base, type: 'link' })).toBe(true);
	});

	it('skips Back/Forward', () => {
		expect(shouldAnimateBookOpen({ ...base, type: 'popstate' })).toBe(false);
	});

	it('skips other routes under /books/[id]', () => {
		expect(shouldAnimateBookOpen({ ...base, toRouteId: '/books/[id]/edit', toPath: '/books/5/edit' })).toBe(false);
	});

	it('skips the book page it is already on', () => {
		expect(shouldAnimateBookOpen({ ...base, fromPath: '/books/5' })).toBe(false);
	});

	it('skips when the system asks for reduced motion', () => {
		expect(shouldAnimateBookOpen({ ...base, reducedMotion: true })).toBe(false);
	});

	it('skips Ctrl/Cmd/Shift/Alt clicks', () => {
		expect(shouldAnimateBookOpen({ ...base, modifiedClick: true })).toBe(false);
	});

	it('skips navigations that reload the document', () => {
		expect(shouldAnimateBookOpen({ ...base, willUnload: true })).toBe(false);
	});
});

describe('containedRect', () => {
	const box = { x: 10, y: 20, width: 200, height: 300 };

	it('letterboxes a square image top and bottom', () => {
		expect(containedRect(box, 400, 400)).toEqual({ x: 10, y: 70, width: 200, height: 200 });
	});

	it('pillarboxes a tall image left and right', () => {
		expect(containedRect(box, 100, 300)).toEqual({ x: 60, y: 20, width: 100, height: 300 });
	});

	it('falls back to the box while the image has no natural size', () => {
		expect(containedRect(box, 0, 0)).toEqual(box);
	});
});

describe('coverFitRect', () => {
	it('keeps the centre and height of a cropped cover, at the image aspect', () => {
		expect(coverFitRect({ x: 0, y: 0, width: 40, height: 60 }, 0.5)).toEqual({ x: 5, y: 0, width: 30, height: 60 });
	});
});

describe('liftTransform', () => {
	it('grows the cover about its own centre', () => {
		const t = liftTransform({ x: 100, y: 200, width: 100, height: 150 }, 1.2);
		expect(t.x).toBeCloseTo(-10);
		expect(t.y).toBeCloseTo(-15);
		expect(t.scale).toBe(1.2);
	});
});

describe('landingPath', () => {
	const source = { x: 100, y: 200, width: 100, height: 150 };
	const target = { x: 40, y: 100, width: 200, height: 300 };

	it('ends exactly on the page cover', () => {
		expect(landingPath(source, target, 1.1).end).toEqual({ x: -60, y: -100, scale: 2 });
	});

	it('passes over the page cover, closer (bigger) than its final size', () => {
		const { mid } = landingPath(source, target, 1.1);
		expect(mid.scale).toBeCloseTo(2.2);
		expect(mid.x).toBeCloseTo(-70);
		expect(mid.y).toBeCloseTo(-115);
	});
});

describe('unfoldHinge', () => {
	const cover = { x: 0, y: 0, width: 200, height: 300 };

	it('hinges the details on their left edge when they sit beside the cover', () => {
		expect(unfoldHinge(cover, { x: 224, y: 0, width: 600, height: 900 })).toBe('left');
	});

	it('hinges the details on their top edge when they sit below (phone)', () => {
		expect(unfoldHinge(cover, { x: 0, y: 420, width: 375, height: 900 })).toBe('top');
	});
});
