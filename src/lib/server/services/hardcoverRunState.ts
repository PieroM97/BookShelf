/**
 * Which users have a Hardcover sync run in progress in this process, and how far it got. Kept apart
 * from hardcoverSyncService so the connection view can show progress without importing the run
 * (and the run can import the view's types). On globalThis so a dev reload keeps one registry.
 */

type RunRegistry = Map<number, { done: number; total: number; startedAt: number }>;
const g = globalThis as typeof globalThis & { __hardcoverRuns?: RunRegistry };
const runs = (): RunRegistry => (g.__hardcoverRuns ??= new Map());

export function markRunStart(userId: number, total: number): void {
	runs().set(userId, { done: 0, total, startedAt: Date.now() });
}

export function markRunProgress(userId: number, done: number, total?: number): void {
	const run = runs().get(userId);
	if (!run) return;
	run.done = done;
	if (total !== undefined) run.total = total;
}

export function markRunEnd(userId: number): void {
	runs().delete(userId);
}

export function getRunProgress(userId: number): { done: number; total: number } | null {
	const run = runs().get(userId);
	return run ? { done: run.done, total: run.total } : null;
}

export function isRunActive(userId: number): boolean {
	return runs().has(userId);
}
