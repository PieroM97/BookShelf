<script lang="ts">
	import { RefreshCw, Loader2, AlertTriangle, ChevronDown, ChevronRight, Headphones } from '@lucide/svelte';
	import AbsRunSummary from '#lib/components/audiobook/AbsRunSummary.svelte';
	import AbsAttentionRow from '#lib/components/audiobook/AbsAttentionRow.svelte';
	import AbsMembersPanel from '#lib/components/audiobook/AbsMembersPanel.svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import { t, tp, currentLocale } from '#lib/i18n/index.ts';

	let { data } = $props();

	type Overview = typeof data.overview;
	type Run = (typeof data.runs)[number];
	type AttentionItem = (typeof data.attention)[number];
	interface RunDetail {
		pass: string;
		action: string;
		absItemId?: string;
		title?: string;
		bookId?: number;
		tier?: string;
		reason?: string;
		fields?: string[];
	}

	let overview = $state<Overview>(data.overview);
	let runs = $state<Run[]>(data.runs);
	let attention = $state<AttentionItem[]>(data.attention);
	let activeTab = $state<'runs' | 'attention' | 'members'>(data.attention.length > 0 ? 'attention' : 'runs');
	let attentionFilter = $state<'open' | 'ignored' | 'resolved'>('open');
	let starting = $state(false);
	let busyAttentionId = $state<number | null>(null);
	let expandedRunId = $state<number | null>(null);
	let runDetails = $state<Record<number, RunDetail[]>>({});
	interface MemberRun {
		userId: number;
		username: string;
		status: string;
		progressSeen: number;
		statusFlips: number;
		autoAdded: number;
		notReachable: number;
		unlinked: number;
		error: string | null;
		details: { action: string; bookId?: number; to?: string }[];
	}
	let runMembers = $state<Record<number, MemberRun[]>>({});

	const running = $derived(!!overview.running || starting);

	async function refresh() {
		try {
			const [o, r] = await Promise.all([fetch('/api/admin/abs/sync'), fetch('/api/admin/abs/runs?limit=25')]);
			if (o.ok) overview = await o.json();
			if (r.ok) runs = (await r.json()).runs;
		} catch {
			// Keep the last known state
		}
	}

	async function loadAttention() {
		const res = await fetch(`/api/admin/abs/attention?status=${attentionFilter}`);
		if (res.ok) attention = (await res.json()).items;
	}

	// Poll every 5 seconds while a run is in flight; reload the queue when it ends
	$effect(() => {
		if (!overview.running) return;
		const timer = setInterval(async () => {
			await refresh();
			if (!overview.running) await loadAttention();
		}, 5000);
		return () => clearInterval(timer);
	});

	async function startRun(mode: 'apply' | 'preview') {
		starting = true;
		try {
			const res = await fetch('/api/admin/abs/sync', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ mode })
			});
			const body = await res.json();
			if (res.status === 202) toasts.success(mode === 'preview' ? t('adminAbs.previewStarted', { id: body.runId }) : t('adminAbs.syncStarted', { id: body.runId }));
			else toasts.error(body.message || t('adminAbs.syncStartFailed'));
		} catch {
			toasts.error(t('adminAbs.startFailed'));
		} finally {
			starting = false;
			await refresh();
		}
	}

	async function toggleRun(id: number) {
		if (expandedRunId === id) {
			expandedRunId = null;
			return;
		}
		expandedRunId = id;
		if (!runDetails[id]) {
			const res = await fetch(`/api/admin/abs/runs/${id}`);
			if (res.ok) {
				const body = await res.json();
				runDetails = { ...runDetails, [id]: body.details ?? [] };
				runMembers = { ...runMembers, [id]: body.members ?? [] };
			}
		}
	}

	async function attentionAction(id: number, body: Record<string, unknown>) {
		busyAttentionId = id;
		try {
			const res = await fetch(`/api/admin/abs/attention/${id}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});
			const result = await res.json();
			if (!res.ok) {
				toasts.error(result.message || t('adminAbs.actionFailed'));
				return;
			}
			const verb: Record<string, string> = { link: t('adminAbs.done.link'), create: t('adminAbs.done.create'), keep: t('adminAbs.done.keep'), ignore: t('adminAbs.done.ignore'), reopen: t('adminAbs.done.reopen') };
			toasts.success(`${verb[body.action as string] ?? t('adminAbs.done.fallback')}${result.book ? `: ${result.book.title}` : ''}`);
			attention = attention.filter((a) => a.id !== id);
			await refresh();
		} catch {
			toasts.error(t('adminAbs.actionFailed'));
		} finally {
			busyAttentionId = null;
		}
	}

	function formatTime(iso: string | null): string {
		return iso ? new Date(iso).toLocaleString(currentLocale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
	}

	function formatDuration(ms: number | null): string {
		if (ms === null) return '';
		if (ms < 1000) return `${ms} ms`;
		const s = ms / 1000;
		return s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
	}

	const statusColor: Record<string, string> = {
		running: 'var(--accent)',
		succeeded: '#22c55e',
		partial: '#f59e0b',
		failed: '#ef4444',
		abandoned: 'var(--text-muted)'
	};

	const actionLabel = (action: string, preview: boolean): string => {
		const labels: Record<string, [string, string]> = {
			linked: [t('adminAbs.action.linked'), t('adminAbs.action.wouldLink')],
			created: [t('adminAbs.action.created'), t('adminAbs.action.wouldCreate')],
			pushed: [t('adminAbs.action.pushed'), t('adminAbs.action.wouldPush')],
			queued: [t('adminAbs.action.queued'), t('adminAbs.action.queued')],
			skipped: [t('adminAbs.action.skipped'), t('adminAbs.action.skipped')],
			stale: [t('adminAbs.action.stale'), t('adminAbs.action.wouldStale')],
			cleared: [t('adminAbs.action.cleared'), t('adminAbs.action.wouldClear')],
			status: [t('adminAbs.action.status'), t('adminAbs.action.wouldStatus')],
			duplicate_link: [t('adminAbs.action.duplicateLink'), t('adminAbs.action.duplicateLink')],
			failed: [t('adminAbs.action.failed'), t('adminAbs.action.failed')]
		};
		return labels[action]?.[preview ? 1 : 0] ?? action;
	};

	const statusLabel: Record<string, string> = $derived({
		running: t('adminAbs.status.running'),
		succeeded: t('adminAbs.status.succeeded'),
		partial: t('adminAbs.status.partial'),
		failed: t('adminAbs.status.failed'),
		abandoned: t('adminAbs.status.abandoned'),
		skipped: t('adminAbs.status.skipped')
	});
	const triggerLabel: Record<string, string> = $derived({ manual: t('adminAbs.trigger.manual'), scheduled: t('adminAbs.trigger.scheduled') });
	const modeLabel: Record<string, string> = $derived({ apply: t('adminAbs.mode.apply'), preview: t('adminAbs.mode.preview') });
	const tierLabel: Record<string, string> = $derived({
		asin: 'ASIN',
		isbn: 'ISBN',
		title: t('absAttention.tier.title'),
		core: t('absAttention.tier.core'),
		base: t('absAttention.tier.base')
	});
	const filterLabel = $derived({ open: t('adminAbs.filter.open'), ignored: t('adminAbs.filter.ignored'), resolved: t('adminAbs.filter.resolved') });

	function groupDetails(details: RunDetail[]): [string, RunDetail[]][] {
		const groups = new Map<string, RunDetail[]>();
		for (const d of details) groups.set(d.action, [...(groups.get(d.action) ?? []), d]);
		return [...groups.entries()];
	}

	const nextRunLabel = $derived.by(() => {
		if (!overview.enabled) return t('adminAbs.syncOff');
		if (overview.schedule.nextRunAt === null) return t('adminAbs.scheduleOff');
		const next = new Date(overview.schedule.nextRunAt);
		return next.getTime() <= Date.now() ? t('adminAbs.nextRunDue') : t('adminAbs.nextRunAt', { date: next.toLocaleString(currentLocale()) });
	});
</script>

<svelte:head>
	<title>{t('adminAbs.pageTitle')}</title>
</svelte:head>

<div class="p-6 max-w-6xl mx-auto">
	<!-- Header -->
	<div class="mb-6 flex items-start justify-between gap-4 flex-wrap">
		<div>
			<h1 class="text-2xl font-bold flex items-center gap-2" style="color: var(--text-primary);">
				<Headphones class="w-6 h-6" /> {t('top.absSync')}
			</h1>
			<p style="color: var(--text-secondary);">
				{#if overview.running}
					<span class="inline-flex items-center gap-1.5" style="color: var(--accent);">
						<Loader2 class="w-4 h-4 animate-spin" /> {t('adminAbs.running', { id: overview.running.id, mode: modeLabel[overview.running.mode] ?? overview.running.mode })}
					</span>
				{:else}
					{t('adminAbs.idle')}
				{/if}
				· {nextRunLabel}
				{#if overview.owner} · {t('adminAbs.ownedBy', { name: overview.owner.username })}{/if}
				· {tp('adminAbs.linkedCount', overview.linkedCount)} · {tp('adminAbs.unlinkedAudio', overview.unlinkedAudioCount)}
				· <a href="/admin/settings/integrations" class="underline">{t('adminSettings.integrations')}</a>
			</p>
		</div>
		<div class="flex gap-2">
			<button type="button" class="btn-secondary flex items-center gap-2" disabled={running || !overview.enabled} onclick={() => startRun('preview')} title={t('adminAbs.previewHelp')}>
				{t('adminAbs.preview')}
			</button>
			<button type="button" class="btn-accent flex items-center gap-2" disabled={running || !overview.enabled} onclick={() => startRun('apply')}>
				{#if running}<Loader2 class="w-4 h-4 animate-spin" />{:else}<RefreshCw class="w-4 h-4" />{/if}
				{t('adminAbs.syncNow')}
			</button>
		</div>
	</div>

	{#if !overview.enabled || !overview.configured || !overview.owner}
		<div class="card p-4 mb-6 text-sm" style="color: var(--text-secondary);">
			{#if !overview.configured}
				{t('adminAbs.notConfigured')}
			{:else if !overview.enabled}
				{t('adminAbs.syncOffStart')} <strong>{t('adminAbs.enableAbsLabel')}</strong> {t('adminAbs.syncOffAnd')} <strong>{t('adminAbs.syncItemsLabel')}</strong> {t('adminAbs.syncOffIn')}
			{:else}
				{t('adminAbs.noOwner')}
			{/if}
			<a href="/admin/settings/integrations" class="underline" style="color: var(--accent);">{t('adminAbs.settingsPath')}</a>.
		</div>
	{/if}

	{#if overview.consecutiveScheduledFailures >= 2}
		<div class="card p-4 mb-6 flex items-start gap-3" style="border: 1px solid rgba(239, 68, 68, 0.4);">
			<AlertTriangle class="w-5 h-5 shrink-0" style="color: #ef4444;" />
			<p class="text-sm" style="color: var(--text-primary);">
				{t('adminAbs.scheduledFailed', { count: overview.consecutiveScheduledFailures })}{#if overview.lastApplyRun?.error}: {overview.lastApplyRun.error}{/if}.
				{t('adminAbs.backoff')}
			</p>
		</div>
	{/if}

	<!-- Tabs -->
	<div class="flex gap-2 mb-4">
		<button type="button" class={activeTab === 'runs' ? 'btn-accent' : 'btn-secondary'} onclick={() => (activeTab = 'runs')}>{t('adminAbs.tabRuns')}</button>
		<button type="button" class={activeTab === 'attention' ? 'btn-accent' : 'btn-secondary'} onclick={() => (activeTab = 'attention')}>
			{t('adminAbs.tabAttention')}{#if overview.attentionOpen > 0} ({overview.attentionOpen}){/if}
		</button>
		<button type="button" class={activeTab === 'members' ? 'btn-accent' : 'btn-secondary'} onclick={() => (activeTab = 'members')}>{t('adminAbs.tabMembers')}</button>
		{#if overview.staleLinks > 0}
			<span class="self-center text-sm ml-2" style="color: #ef4444;">
				{tp('adminAbs.staleLinks', overview.staleLinks)}
			</span>
		{/if}
	</div>

	{#if activeTab === 'runs'}
		<div class="card overflow-hidden">
			{#if runs.length === 0}
				<p class="p-4 text-sm" style="color: var(--text-muted);">{t('adminAbs.noRuns')}</p>
			{:else}
				<div class="divide-y" style="border-color: var(--border-color);">
					{#each runs as run (run.id)}
						<div>
							<button type="button" class="w-full text-left px-4 py-3 flex items-start gap-3 hover:opacity-90" onclick={() => toggleRun(run.id)}>
								{#if expandedRunId === run.id}<ChevronDown class="w-4 h-4 mt-1 shrink-0" />{:else}<ChevronRight class="w-4 h-4 mt-1 shrink-0" />{/if}
								<div class="flex-1 min-w-0">
									<div class="flex items-center gap-2 flex-wrap text-sm">
										<span class="font-medium" style="color: var(--text-primary);">#{run.id}</span>
										<span style="color: var(--text-muted);">{formatTime(run.startedAt)}</span>
										<span class="px-2 py-0.5 rounded-full text-xs" style="background: var(--bg-tertiary); color: var(--text-secondary);">{triggerLabel[run.triggerType] ?? run.triggerType}</span>
										{#if run.mode === 'preview'}
											<span class="px-2 py-0.5 rounded-full text-xs font-medium" style="background: rgba(14, 165, 233, 0.15); color: #0ea5e9;">{t('adminAbs.mode.preview')}</span>
										{/if}
										<span class="font-medium" style="color: {statusColor[run.status] ?? 'inherit'};">{statusLabel[run.status] ?? run.status}</span>
										{#if run.durationMs !== null}<span style="color: var(--text-muted);">{formatDuration(run.durationMs)}</span>{/if}
										{#if run.alertedAt}<span class="text-xs" style="color: #ef4444;">{t('adminAbs.alertSent')}</span>{/if}
									</div>
									<AbsRunSummary {run} />
									{#if run.error}<p class="text-sm" style="color: #ef4444;">{run.error}</p>{/if}
								</div>
							</button>
							{#if expandedRunId === run.id}
								<div class="px-11 pb-4 space-y-3">
									{#if !runDetails[run.id]}
										<Loader2 class="w-4 h-4 animate-spin" />
									{:else if runDetails[run.id].length === 0 && !runMembers[run.id]?.length}
										<p class="text-sm" style="color: var(--text-muted);">{t('adminAbs.nothingChanged')}</p>
									{:else}
										{#if runMembers[run.id]?.length}
											<div>
												<p class="text-xs font-medium uppercase tracking-wide mb-1" style="color: var(--text-muted);">{t('adminAbs.membersListening', { count: runMembers[run.id].length })}</p>
												<ul class="text-sm space-y-0.5" style="color: var(--text-secondary);">
													{#each runMembers[run.id] as m (m.userId)}
														<li>
															{m.username}: <span style="color: {statusColor[m.status] ?? 'inherit'};">{statusLabel[m.status] ?? m.status}</span>
															· {tp('adminAbs.memberSeen', m.progressSeen)} · {run.mode === 'preview' ? tp('adminAbs.memberWouldChange', m.statusFlips) : tp('adminAbs.memberChanged', m.statusFlips)} · {run.mode === 'preview' ? tp('adminAbs.memberWouldAdd', m.autoAdded) : tp('adminAbs.memberAdded', m.autoAdded)}
															{#if m.unlinked + m.notReachable > 0} · {tp('adminAbs.memberNotLinked', m.unlinked)} · {tp('adminAbs.memberNotReachable', m.notReachable)}{/if}
															{#if m.error}<span style="color: #ef4444;"> · {m.error}</span>{/if}
															{#each m.details.filter((d) => d.bookId) as d, i (i)}
																{' '}<a href="/books/{d.bookId}" class="underline">#{d.bookId}</a>{d.action === 'auto_added' ? '+' : ''}{d.action === 'failed' ? '!' : ''}
															{/each}
														</li>
													{/each}
												</ul>
											</div>
										{/if}
										{#each groupDetails(runDetails[run.id]) as [action, entries] (action)}
											<div>
												<p class="text-xs font-medium uppercase tracking-wide mb-1" style="color: var(--text-muted);">
													{actionLabel(action, run.mode === 'preview')} ({entries.length})
												</p>
												<ul class="text-sm space-y-0.5" style="color: var(--text-secondary);">
													{#each entries as d, i (i)}
														<li>
															{#if d.bookId}<a href="/books/{d.bookId}" class="underline">{d.title ?? t('adminAbs.bookNumber', { id: d.bookId })}</a>{:else}{d.title ?? d.absItemId ?? d.pass}{/if}
															{#if d.tier}<span style="color: var(--text-muted);"> · {t('adminAbs.byTier', { tier: tierLabel[d.tier] ?? d.tier })}</span>{/if}
															{#if d.fields?.length}<span style="color: var(--text-muted);"> · {d.fields.join(', ')}</span>{/if}
															{#if d.reason}<span style="color: {action === 'failed' ? '#ef4444' : 'var(--text-muted)'};"> · {d.reason}</span>{/if}
														</li>
													{/each}
												</ul>
											</div>
										{/each}
									{/if}
								</div>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</div>
	{:else if activeTab === 'members'}
		<AbsMembersPanel />
	{:else}
		<div class="flex gap-2 mb-3">
			{#each ['open', 'ignored', 'resolved'] as const as f (f)}
				<button
					type="button"
					class="px-3 py-1 rounded-full text-sm"
					style={attentionFilter === f ? 'background: var(--accent); color: white;' : 'background: var(--bg-tertiary); color: var(--text-secondary);'}
					onclick={() => {
						attentionFilter = f;
						loadAttention();
					}}
				>
					{filterLabel[f]}
				</button>
			{/each}
		</div>
		<div class="card overflow-hidden">
			{#if attention.length === 0}
				<p class="p-4 text-sm" style="color: var(--text-muted);">
					{attentionFilter === 'open' ? t('adminAbs.attentionEmpty') : t('adminAbs.nothingHere')}
				</p>
			{:else}
				<div class="divide-y" style="border-color: var(--border-color);">
					{#each attention as item (item.id)}
						<AbsAttentionRow {item} absBaseUrl={data.absBaseUrl} busy={busyAttentionId === item.id} onAction={attentionAction} />
					{/each}
				</div>
			{/if}
		</div>
	{/if}
</div>
