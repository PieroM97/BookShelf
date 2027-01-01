/**
 * Helpers for batched loads: fetch a relation for many rows with one inArray query, then group the
 * result in JS instead of querying once per row.
 */

/** Distinct, non-null ids picked from rows, for an inArray lookup */
export function distinctIds<T>(rows: readonly T[], pick: (row: T) => number | null | undefined): number[] {
	const ids = new Set<number>();
	for (const row of rows) {
		const id = pick(row);
		if (id != null) ids.add(id);
	}
	return [...ids];
}

/** Rows grouped by their bookId, each group in the rows' order, the bookId field dropped */
export function groupByBook<T extends { bookId: number }>(rows: readonly T[]): Map<number, Omit<T, 'bookId'>[]> {
	const groups = new Map<number, Omit<T, 'bookId'>[]>();
	for (const { bookId, ...rest } of rows) {
		const group = groups.get(bookId);
		if (group) group.push(rest);
		else groups.set(bookId, [rest]);
	}
	return groups;
}

/** Rows by id */
export function byId<T extends { id: number }>(rows: readonly T[]): Map<number, T> {
	return new Map(rows.map((row) => [row.id, row]));
}
