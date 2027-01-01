/** Numbers written with the interface language's separators ("4,5" and "12.345" in Italian) */
import { currentLocale } from './index.ts';

/** A rating with one decimal, such as 4.5 */
export function formatRating(value: number): string {
	return value.toLocaleString(currentLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** A whole number with digit grouping, such as 12,345 */
export function formatNumber(value: number): string {
	return value.toLocaleString(currentLocale());
}
