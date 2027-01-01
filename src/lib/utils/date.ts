/**
 * Centralized date formatting utilities for BookShelf
 *
 * Calendar dates (release, started, completed, birth/death) are stored as date-only
 * strings: "2023-12-12". Legacy rows may hold "2023-12-12 00:00:00.000 +00:00".
 * Both are treated as calendar dates, never as UTC-midnight instants.
 * Timestamps (createdAt, expiresAt, ...) are full ISO strings and display in local time.
 * HTML date inputs require: "YYYY-MM-DD"
 * Display should be consistent: "December 12, 2023" or configurable
 */

export type DateDisplayFormat = 'long' | 'short' | 'iso';

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
// A calendar date stored as a UTC-midnight timestamp, e.g. "2023-12-12 00:00:00.000 +00:00"
const UTC_MIDNIGHT_RE = /^(\d{4}-\d{2}-\d{2})[T ]00:00:00(?:\.0+)?\s*(?:Z|[+-]00:?00)$/;

/**
 * True for a date-only string (YYYY-MM-DD). Date-only values are calendar dates,
 * not timestamps: new Date() would read them as UTC midnight and local display
 * would shift them a day early west of UTC.
 */
export function isDateOnly(value: unknown): value is string {
	return typeof value === 'string' && DATE_ONLY_RE.test(value);
}

const YEAR_RE = /^\d{4}$/;
const YEAR_MONTH_RE = /^(\d{4})-(\d{2})$/;

/**
 * True for a Released value: a year (1862), a year and month (1862-03) or a full
 * calendar date (1862-03-30). A book's first publication is often known only to the year.
 */
export function isReleaseDate(value: string): boolean {
	if (YEAR_RE.test(value)) return true;
	const ym = value.match(YEAR_MONTH_RE);
	if (ym) return Number(ym[2]) >= 1 && Number(ym[2]) <= 12;
	if (!DATE_ONLY_RE.test(value)) return false;
	const [year, month, day] = value.split('-').map(Number);
	const utc = new Date(Date.UTC(year, month - 1, day));
	return utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day;
}

/**
 * Value for a Released form field: partial dates stay as they are (toInputDate would
 * turn 1862 into a day), anything else goes through toInputDate
 */
export function toReleaseInput(value: string | null | undefined): string {
	if (!value) return '';
	const trimmed = value.trim();
	if (YEAR_RE.test(trimmed) || YEAR_MONTH_RE.test(trimmed)) return trimmed;
	return toInputDate(trimmed);
}

/**
 * True for a Completed value: a year alone (2019), when the day a book was finished is not
 * known, or a full calendar date. A year-month is not offered for Completed.
 */
export function isCompletedDate(value: string): boolean {
	if (YEAR_RE.test(value)) return true;
	return DATE_ONLY_RE.test(value) && isReleaseDate(value);
}

/** True for a Completed value that holds only the year ("2019") */
export function isYearOnly(value: string | null | undefined): boolean {
	return typeof value === 'string' && YEAR_RE.test(value.trim());
}

/**
 * Value for a Completed form field: a year stays a year (toInputDate would read
 * "2019" as an instant and turn it into a day), anything else goes through toInputDate
 */
export function toCompletedInput(value: string | null | undefined): string {
	if (!value) return '';
	if (isYearOnly(value)) return value.trim();
	return toInputDate(value);
}

/**
 * A Released value from a request body: the value to store, null for nothing, false when
 * it is not a year, year-month or calendar date (a legacy timestamp becomes its day)
 */
export function parseReleaseDateInput(value: unknown): string | null | false {
	if (value === null || value === undefined || value === '') return null;
	if (typeof value !== 'string') return false;
	const trimmed = value.trim();
	if (!trimmed) return null;
	if (isReleaseDate(trimmed)) return trimmed;
	// ISO timestamps only: new Date() would also read free text like "March 1862" as a day
	if (!/^\d{4}-\d{2}-\d{2}[T ]/.test(trimmed)) return false;
	const day = toInputDate(trimmed);
	return isReleaseDate(day) ? day : false;
}

/**
 * A full YYYY-MM-DD for consumers that need one (Kobo): a partial date gets the first
 * month and day. Other values are returned unchanged.
 */
export function padReleaseDate(value: string): string {
	if (YEAR_RE.test(value)) return `${value}-01-01`;
	if (YEAR_MONTH_RE.test(value)) return `${value}-01`;
	return value;
}

/**
 * The YYYY-MM-DD calendar date carried by a value, or null if it is a true timestamp
 */
function calendarDate(dateStr: string): string | null {
	const value = dateStr.trim();
	if (DATE_ONLY_RE.test(value)) return value;
	const match = value.match(UTC_MIDNIGHT_RE);
	return match ? match[1] : null;
}

/**
 * Parse a date value to a Date at local midnight for calendar dates, or the exact
 * instant for true timestamps. Use this instead of new Date() when reading
 * local fields (getMonth, getDate, toLocaleDateString) from a possibly date-only value.
 */
export function toLocalDate(dateStr: string): Date {
	// A year or year-month (a partial release date) is its first local day, not UTC midnight
	const partial = /^(\d{4})(?:-(\d{2}))?$/.exec(dateStr.trim());
	if (partial) return new Date(Number(partial[1]), partial[2] ? Number(partial[2]) - 1 : 0, 1);
	const day = calendarDate(dateStr);
	if (!day) return new Date(dateStr);
	const [year, month, date] = day.split('-').map(Number);
	return new Date(year, month - 1, date);
}

/**
 * Format a date string for display to users
 * @param dateStr - Date-only string (YYYY-MM-DD) or full timestamp
 * @param format - Display format: 'long' (December 12, 2023), 'short' (12/12/2023), 'iso' (2023-12-12)
 * @param locale - Language of month names and order, e.g. currentLocale() from i18n
 * @returns Formatted date string or empty string if invalid
 */
export function formatDate(
	dateStr: string | null | undefined,
	format: DateDisplayFormat = 'long',
	locale: string = 'en-US'
): string {
	if (!dateStr) return '';

	// Partial release dates show only what is known: "1862", "March 1862"
	if (YEAR_RE.test(dateStr)) return dateStr;
	const ym = dateStr.match(YEAR_MONTH_RE);
	if (ym) {
		if (format !== 'long') return dateStr;
		const utc = new Date(Date.UTC(Number(ym[1]), Number(ym[2]) - 1, 1));
		if (isNaN(utc.getTime())) return '';
		return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', timeZone: 'UTC' }).format(utc);
	}

	try {
		if (format === 'iso') return toInputDate(dateStr);

		const options: Intl.DateTimeFormatOptions =
			format === 'short'
				? { year: 'numeric', month: '2-digit', day: '2-digit' }
				: { year: 'numeric', month: 'long', day: 'numeric' };

		// Calendar dates are formatted in UTC so the day never shifts
		const day = calendarDate(dateStr);
		if (day) {
			const [year, month, date] = day.split('-').map(Number);
			const utc = new Date(Date.UTC(year, month - 1, date));
			if (isNaN(utc.getTime())) return '';
			return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(utc);
		}

		const date = new Date(dateStr);
		if (isNaN(date.getTime())) return '';
		return date.toLocaleDateString(locale, options);
	} catch {
		return '';
	}
}

/**
 * Convert a database date string to HTML date input format (YYYY-MM-DD)
 * @param dateStr - Date-only string (returned as-is) or full timestamp (converted to its local date)
 * @returns Date in YYYY-MM-DD format for HTML input, or empty string if invalid
 */
export function toInputDate(dateStr: string | null | undefined): string {
	if (!dateStr) return '';

	// Calendar dates pass through untouched so saving a form never shifts them
	const day = calendarDate(dateStr);
	if (day) return day;

	try {
		const date = new Date(dateStr);
		if (isNaN(date.getTime())) return '';

		const year = date.getFullYear();
		const month = String(date.getMonth() + 1).padStart(2, '0');
		const dayOfMonth = String(date.getDate()).padStart(2, '0');

		return `${year}-${month}-${dayOfMonth}`;
	} catch {
		return '';
	}
}

/**
 * Convert an HTML date input value to database format (ISO string)
 * @param inputDate - Date from HTML input (YYYY-MM-DD)
 * @returns ISO date string for database storage, or null if empty/invalid
 */
export function fromInputDate(inputDate: string | null | undefined): string | null {
	if (!inputDate || inputDate.trim() === '') return null;

	try {
		// Parse as local date to avoid timezone issues
		const [year, month, day] = inputDate.split('-').map(Number);
		const date = new Date(year, month - 1, day);

		if (isNaN(date.getTime())) return null;

		// Return ISO string
		return date.toISOString();
	} catch {
		return null;
	}
}

/**
 * Format a date for display with relative time (e.g., "2 days ago")
 * @param dateStr - Date string from database
 * @returns Relative time string or formatted date if too old
 */
export function formatRelativeDate(dateStr: string | null | undefined): string {
	if (!dateStr) return '';

	try {
		const date = toLocalDate(dateStr);
		if (isNaN(date.getTime())) return '';

		const now = new Date();
		const diffMs = now.getTime() - date.getTime();
		const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

		if (diffDays === 0) return 'Today';
		if (diffDays === 1) return 'Yesterday';
		if (diffDays < 7) return `${diffDays} days ago`;
		if (diffDays < 30) return `${Math.floor(diffDays / 7)} weeks ago`;
		if (diffDays < 365) return `${Math.floor(diffDays / 30)} months ago`;

		// Fall back to long format for older dates
		return formatDate(dateStr, 'long');
	} catch {
		return '';
	}
}

/**
 * Get current date in HTML input format (YYYY-MM-DD)
 */
export function getCurrentInputDate(): string {
	const now = new Date();
	const year = now.getFullYear();
	const month = String(now.getMonth() + 1).padStart(2, '0');
	const day = String(now.getDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
}

/**
 * True when a book's releaseDate is after today (local date, string compare on YYYY-MM-DD)
 */
export function isPrerelease(releaseDate: string | null | undefined): boolean {
	if (!releaseDate) return false;
	return releaseDate.slice(0, 10) > getCurrentInputDate();
}

/**
 * Release date as shown in the pre-release tooltip, e.g. "Nov 17, 2026" ("17 nov 2026" in 'it')
 */
export function formatReleaseDate(releaseDate: string | null | undefined, locale: string = 'en-US'): string {
	if (!releaseDate) return '';
	const match = releaseDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
	if (!match) return releaseDate;
	// Build a local date so the day never shifts across timezones
	const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
	return date.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' });
}

/**
 * Get current date/time as ISO string for database storage
 */
export function getCurrentISODate(): string {
	return new Date().toISOString();
}
