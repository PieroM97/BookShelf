import type { PageServerLoad } from './$types';
import { getFullDashboardData } from '#lib/server/services/dashboardService.ts';
import { STATS_PERIOD_COOKIE, parseStatsPeriod } from '#lib/utils/statsPeriod.ts';

export const load: PageServerLoad = async ({ locals, cookies }) => {
	const dashboardData = await getFullDashboardData(locals.user);

	return { ...dashboardData, statsPeriod: parseStatsPeriod(cookies.get(STATS_PERIOD_COOKIE)) };
};
