/** The period the dashboard's reading figures cover, remembered in a cookie so the page renders with it */
export type StatsPeriod = 'year' | 'all';

export const STATS_PERIOD_COOKIE = 'dashboardStatsPeriod';

export function parseStatsPeriod(value: string | undefined | null): StatsPeriod {
	return value === 'all' ? 'all' : 'year';
}

/** Cookie line that keeps the choice for a year */
export function statsPeriodCookie(period: StatsPeriod): string {
	return `${STATS_PERIOD_COOKIE}=${period}; path=/; max-age=31536000; SameSite=Lax`;
}
