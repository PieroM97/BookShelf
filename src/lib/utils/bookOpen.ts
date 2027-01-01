/** Geometry and go/no-go rule for the "open the book" animation (see BookOpenOverlay) */

export interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface BookOpenCheck {
	/** SvelteKit navigation type */
	type: string;
	toRouteId: string | null;
	fromPath: string | null;
	toPath: string;
	willUnload: boolean;
	reducedMotion: boolean;
	modifiedClick: boolean;
}

export const BOOK_PAGE_ROUTE = '/books/[id]';

/** In-app click or goto onto a book page other than the current one, with motion allowed */
export function shouldAnimateBookOpen(c: BookOpenCheck): boolean {
	return (
		(c.type === 'link' || c.type === 'goto') &&
		c.toRouteId === BOOK_PAGE_ROUTE &&
		c.fromPath !== c.toPath &&
		!c.willUnload &&
		!c.reducedMotion &&
		!c.modifiedClick
	);
}

/** Where an image with object-fit: contain actually paints inside its box */
export function containedRect(box: Rect, naturalWidth: number, naturalHeight: number): Rect {
	if (!naturalWidth || !naturalHeight) return box;
	const scale = Math.min(box.width / naturalWidth, box.height / naturalHeight);
	const width = naturalWidth * scale;
	const height = naturalHeight * scale;
	return {
		x: box.x + (box.width - width) / 2,
		y: box.y + (box.height - height) / 2,
		width,
		height
	};
}

/** A cropped (object-fit: cover) cover as the whole image: same centre and height, at the image aspect */
export function coverFitRect(box: Rect, aspect: number): Rect {
	const width = box.height * aspect;
	return { x: box.x + (box.width - width) / 2, y: box.y, width, height: box.height };
}

export interface Transform {
	x: number;
	y: number;
	scale: number;
}

/** Translate + uniform scale, transform-origin top-left, that lays `source` over `target` */
export function flightTransform(source: Rect, target: Rect): Transform {
	return {
		x: target.x - source.x,
		y: target.y - source.y,
		scale: target.height / source.height
	};
}

/** The cover comes toward the reader while the page loads: bigger, about its own centre */
export function liftTransform(source: Rect, lift: number): Transform {
	return {
		x: (-(lift - 1) * source.width) / 2,
		y: (-(lift - 1) * source.height) / 2,
		scale: lift
	};
}

/** Flight onto the page cover: over it and `overshoot` times bigger (closer), then settled on it */
export function landingPath(source: Rect, target: Rect, overshoot: number): { mid: Transform; end: Transform } {
	const end = flightTransform(source, target);
	const scale = end.scale * overshoot;
	return {
		mid: {
			x: target.x + target.width / 2 - (source.width * scale) / 2 - source.x,
			y: target.y + target.height / 2 - (source.height * scale) / 2 - source.y,
			scale
		},
		end
	};
}

/** Details beside the cover open like a right-hand page (left hinge); stacked on a phone, from the top */
export function unfoldHinge(cover: Rect, details: Rect): 'left' | 'top' {
	return details.x >= cover.x + cover.width ? 'left' : 'top';
}
