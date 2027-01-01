/**
 * A personal rating is 0.5 to 5 stars in half-star steps; null (or 0) means not rated.
 * Shared by the star widget of the book page and of the book list.
 */
export const RATING_MAX = 5;
export const RATING_STEP = 0.5;

export type StarFill = 'full' | 'half' | 'empty';

function toHalf(value: number): number {
	return Math.round(value / RATING_STEP) * RATING_STEP;
}

/** How much of star `star` (1-based) a rating fills; the rating is rounded to the nearest half first */
export function starFill(rating: number | null | undefined, star: number): StarFill {
	const value = toHalf(rating ?? 0);
	if (value >= star) return 'full';
	if (value >= star - RATING_STEP) return 'half';
	return 'empty';
}

/** The rating a pointer `x` pixels into star `star` picks: the left half of a star is half a star less */
export function ratingAtPointer(star: number, x: number, width: number): number {
	return width > 0 && x < width / 2 ? star - RATING_STEP : star;
}

/** Picking the current rating again clears it */
export function nextRating(current: number | null | undefined, picked: number): number | null {
	return picked === (current ?? null) ? null : picked;
}

/** One arrow-key step (direction 1 or -1) from a rating, kept between 0 (none) and 5 */
export function stepRating(current: number | null | undefined, direction: 1 | -1): number {
	const next = toHalf(current ?? 0) + direction * RATING_STEP;
	return Math.min(RATING_MAX, Math.max(0, next));
}
