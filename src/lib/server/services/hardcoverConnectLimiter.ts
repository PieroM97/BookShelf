import { checkRateLimit, type RateLimitResult } from '#lib/server/middleware/rateLimiter.ts';

/**
 * Hardcover connect attempts, keyed by the acting user, never by IP (same numbers as
 * absConnectLimiter): 10 attempts per 15 minutes, then 15 minutes blocked.
 */
export function checkHardcoverConnectLimit(actorUserId: number): RateLimitResult {
	return checkRateLimit(`hardcover-connect:user:${actorUserId}`, {
		windowMs: 15 * 60 * 1000,
		maxRequests: 10,
		blockDurationMs: 15 * 60 * 1000
	});
}
