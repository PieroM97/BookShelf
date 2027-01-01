/**
 * The list rows change a book's primary series (the one they show) in place. PUT /api/books/[id]
 * replaces the whole series list, so the other series the book is in go along unchanged.
 */
export type BookSeriesEntry = { id: number; bookNum?: number | null; bookNumEnd?: number | null };

/** The series and number picked in the row; null takes the book out of its primary series */
export type PrimarySeriesChoice = { id: number; bookNum: number | null } | null;

/** Whether the choice differs from the book's primary series as stored */
export function primarySeriesChanged(current: BookSeriesEntry[], next: PrimarySeriesChoice): boolean {
	const primary = current[0];
	if (!primary || !next) return !!primary !== !!next;
	return primary.id !== next.id || (primary.bookNum ?? null) !== next.bookNum;
}

/**
 * The book's series list with its primary series replaced by the choice (or removed). A series the
 * book is already in moves to the front instead of being listed twice; an omnibus range
 * (bookNumEnd) stays only while series and number are unchanged.
 */
export function replacePrimarySeries(current: BookSeriesEntry[], next: PrimarySeriesChoice): BookSeriesEntry[] {
	const [primary, ...others] = current;
	if (!next) return others;
	const unchanged = !primarySeriesChanged(current, next);
	const first: BookSeriesEntry = {
		id: next.id,
		bookNum: next.bookNum,
		bookNumEnd: unchanged ? (primary?.bookNumEnd ?? null) : null
	};
	return [first, ...others.filter((s) => s.id !== next.id)];
}
