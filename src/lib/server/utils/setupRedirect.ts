/**
 * Paths that are not sent to /setup while the first admin account does not exist yet: the setup page and its API,
 * and the health check, which install scripts, the home-server updater and Docker ask on a brand-new server.
 */
export function skipsSetupRedirect(pathname: string): boolean {
	return pathname.startsWith('/setup') || pathname.startsWith('/api/setup') || pathname === '/health';
}
