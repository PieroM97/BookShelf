<script lang="ts">
	import {
		Activity,
		Database,
		HardDrive,
		Users,
		Book,
		AlertTriangle,
		CheckCircle,
		Info,
		Wrench,
		RefreshCw,
		Loader2,
		Trash2,
		XCircle,
		Library,
		Globe,
		FileText,
		BookOpen,
		User,
		ShoppingBag
	} from '@lucide/svelte';
	import { t, tp } from '#lib/i18n/index.ts';

	let { data } = $props();

	let loading = $state(false);
	let repairLoading = $state<string | null>(null);
	let message = $state<{ type: 'success' | 'error'; text: string } | null>(null);
	let health = $state(data.health);

	async function refreshDiagnostics() {
		loading = true;
		message = null;

		try {
			const res = await fetch('/api/admin/diagnostics');
			if (res.ok) {
				health = await res.json();
				message = { type: 'success', text: t('diagnostics.refreshed') };
			}
		} catch {
			message = { type: 'error', text: t('diagnostics.refreshFailed') };
		} finally {
			loading = false;
		}
	}

	async function runRepair(repairType: string) {
		repairLoading = repairType;
		message = null;

		try {
			const res = await fetch('/api/admin/diagnostics/repair', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ type: repairType })
			});

			const result = await res.json();

			if (res.ok) {
				message = {
					type: 'success',
					text: tp('diagnostics.repairComplete', result.repaired)
				};
				// Refresh diagnostics
				await refreshDiagnostics();
			} else {
				message = { type: 'error', text: result.message || t('diagnostics.repairFailed') };
			}
		} catch {
			message = { type: 'error', text: t('diagnostics.repairRunFailed') };
		} finally {
			repairLoading = null;
		}
	}

	async function runAllRepairs() {
		repairLoading = 'all';
		message = null;

		try {
			const res = await fetch('/api/admin/diagnostics/repair', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ type: 'all' })
			});

			const result = await res.json();

			if (res.ok) {
				message = {
					type: 'success',
					text: tp('diagnostics.allRepairsComplete', result.totalRepaired)
				};
				await refreshDiagnostics();
			} else {
				message = { type: 'error', text: result.message || t('diagnostics.repairsFailed') };
			}
		} catch {
			message = { type: 'error', text: t('diagnostics.repairsRunFailed') };
		} finally {
			repairLoading = null;
		}
	}

	function getSeverityColor(severity: string) {
		switch (severity) {
			case 'error':
				return 'text-red-500';
			case 'warning':
				return 'text-yellow-500';
			default:
				return 'text-blue-500';
		}
	}

	function getSeverityIcon(severity: string) {
		switch (severity) {
			case 'error':
				return XCircle;
			case 'warning':
				return AlertTriangle;
			default:
				return Info;
		}
	}

	function getStatusColor(status: string) {
		switch (status) {
			case 'healthy':
				return 'bg-green-500';
			case 'warning':
				return 'bg-yellow-500';
			default:
				return 'bg-red-500';
		}
	}
</script>

<svelte:head>
	<title>{t('diagnostics.pageTitle')}</title>
</svelte:head>

<div class="p-6 max-w-6xl mx-auto">
	<!-- Header -->
	<div class="flex items-center justify-between mb-6">
		<div>
			<h1 class="text-2xl font-bold" style="color: var(--text-primary);">{t('diagnostics.title')}</h1>
			<p style="color: var(--text-secondary);">{t('diagnostics.subtitle')}</p>
		</div>

		<div class="flex gap-3">
			<button
				class="btn-secondary flex items-center gap-2"
				onclick={refreshDiagnostics}
				disabled={loading}
			>
				{#if loading}
					<Loader2 class="w-4 h-4 animate-spin" />
				{:else}
					<RefreshCw class="w-4 h-4" />
				{/if}
				{t('diagnostics.refresh')}
			</button>

			{#if health.issues.length > 0}
				<button
					class="btn-accent flex items-center gap-2"
					onclick={runAllRepairs}
					disabled={repairLoading !== null}
				>
					{#if repairLoading === 'all'}
						<Loader2 class="w-4 h-4 animate-spin" />
					{:else}
						<Wrench class="w-4 h-4" />
					{/if}
					{t('diagnostics.repairAll')}
				</button>
			{/if}
		</div>
	</div>

	<!-- Message -->
	{#if message}
		<div
			class="mb-6 p-4 rounded-lg flex items-center gap-3 {message.type === 'success' ? 'bg-green-500/10 border-green-500/30 text-green-400' : 'bg-red-500/10 border-red-500/30 text-red-400'}"
			style="border-width: 1px;"
		>
			{#if message.type === 'success'}
				<CheckCircle class="w-5 h-5" />
			{:else}
				<XCircle class="w-5 h-5" />
			{/if}
			{message.text}
		</div>
	{/if}

	<!-- Status Overview -->
	<div class="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
		<!-- System Status -->
		<div class="card p-4">
			<div class="flex items-center gap-3 mb-3">
				<div class="w-10 h-10 rounded-lg flex items-center justify-center {getStatusColor(health.status)}">
					<Activity class="w-5 h-5 text-white" />
				</div>
				<div>
					<h3 class="font-semibold" style="color: var(--text-primary);">{t('diagnostics.systemStatus')}</h3>
					<p class="text-sm capitalize" style="color: var(--text-secondary);">{health.status}</p>
				</div>
			</div>
			<p class="text-sm" style="color: var(--text-muted);">
				{health.issues.length === 0 ? t('diagnostics.noIssues') : tp('diagnostics.issuesFound', health.issues.length)}
			</p>
		</div>

		<!-- Database -->
		<div class="card p-4">
			<div class="flex items-center gap-3 mb-3">
				<div class="w-10 h-10 rounded-lg flex items-center justify-center" style="background-color: var(--accent);">
					<Database class="w-5 h-5 text-white" />
				</div>
				<div>
					<h3 class="font-semibold" style="color: var(--text-primary);">{t('diagnostics.database')}</h3>
					<p class="text-sm" style="color: var(--text-secondary);">{health.database.size}</p>
				</div>
			</div>
			<p class="text-sm truncate" style="color: var(--text-muted);">{health.database.path}</p>
		</div>

		<!-- Storage -->
		<div class="card p-4">
			<div class="flex items-center gap-3 mb-3">
				<div class="w-10 h-10 rounded-lg flex items-center justify-center bg-purple-500">
					<HardDrive class="w-5 h-5 text-white" />
				</div>
				<div>
					<h3 class="font-semibold" style="color: var(--text-primary);">{t('diagnostics.storage')}</h3>
					<p class="text-sm" style="color: var(--text-secondary);">
						{t('diagnostics.storageSizes', { covers: health.storage.coversSize, ebooks: health.storage.ebooksSize })}
					</p>
				</div>
			</div>
			<p class="text-sm" style="color: var(--text-muted);">
				{t('diagnostics.storageCounts', { covers: health.storage.coversCount, ebooks: health.storage.ebooksCount })}
			</p>
		</div>
	</div>

	<!-- Data Counts -->
	<div class="card p-4 mb-6">
		<h3 class="font-semibold mb-4" style="color: var(--text-primary);">{t('diagnostics.databaseTables')}</h3>
		<div class="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-4">
			<div class="text-center">
				<div class="text-2xl font-bold" style="color: var(--accent);">{health.counts.books}</div>
				<div class="text-sm" style="color: var(--text-muted);">{t('diagnostics.books')}</div>
			</div>
			<div class="text-center">
				<div class="text-2xl font-bold" style="color: var(--accent);">{health.counts.authors}</div>
				<div class="text-sm" style="color: var(--text-muted);">{t('diagnostics.authors')}</div>
			</div>
			<div class="text-center">
				<div class="text-2xl font-bold" style="color: var(--accent);">{health.counts.series}</div>
				<div class="text-sm" style="color: var(--text-muted);">{t('diagnostics.series')}</div>
			</div>
			<div class="text-center">
				<div class="text-2xl font-bold" style="color: var(--accent);">{health.counts.genres}</div>
				<div class="text-sm" style="color: var(--text-muted);">{t('diagnostics.genres')}</div>
			</div>
			<div class="text-center">
				<div class="text-2xl font-bold" style="color: var(--accent);">{health.counts.mediaSources}</div>
				<div class="text-sm" style="color: var(--text-muted);">{t('diagnostics.mediaSources')}</div>
			</div>
			<div class="text-center">
				<div class="text-2xl font-bold" style="color: var(--accent);">{health.counts.users}</div>
				<div class="text-sm" style="color: var(--text-muted);">{t('diagnostics.users')}</div>
			</div>
			<div class="text-center">
				<div class="text-2xl font-bold" style="color: var(--accent);">{health.counts.sessions}</div>
				<div class="text-sm" style="color: var(--text-muted);">{t('diagnostics.sessions')}</div>
			</div>
		</div>
	</div>

	<!-- Media Sources -->
	<div class="card p-4 mb-6">
		<div class="flex items-center gap-3 mb-4">
			<div class="w-10 h-10 rounded-lg flex items-center justify-center bg-orange-500">
				<ShoppingBag class="w-5 h-5 text-white" />
			</div>
			<div>
				<h3 class="font-semibold" style="color: var(--text-primary);">{t('diagnostics.mediaSources')}</h3>
				<p class="text-sm" style="color: var(--text-secondary);">{t('diagnostics.mediaSourcesHint')}</p>
			</div>
		</div>
		<div class="grid grid-cols-3 gap-4">
			<div class="p-3 rounded-lg text-center" style="background-color: var(--bg-tertiary);">
				<div class="text-2xl font-bold" style="color: var(--accent);">{health.counts.mediaSources}</div>
				<div class="text-sm" style="color: var(--text-muted);">{t('diagnostics.totalSources')}</div>
			</div>
			<div class="p-3 rounded-lg text-center" style="background-color: var(--bg-tertiary);">
				<div class="text-2xl font-bold" style="color: var(--accent);">{health.counts.systemMediaSources}</div>
				<div class="text-sm" style="color: var(--text-muted);">{t('diagnostics.systemSources')}</div>
			</div>
			<div class="p-3 rounded-lg text-center" style="background-color: var(--bg-tertiary);">
				<div class="text-2xl font-bold" style="color: var(--accent);">{health.counts.userMediaSources}</div>
				<div class="text-sm" style="color: var(--text-muted);">{t('diagnostics.userSources')}</div>
			</div>
		</div>
	</div>

	<!-- Library Statistics -->
	<div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
		<!-- Total Library -->
		<div class="card p-4">
			<div class="flex items-center gap-3 mb-4">
				<div class="w-10 h-10 rounded-lg flex items-center justify-center bg-blue-500">
					<Library class="w-5 h-5 text-white" />
				</div>
				<div>
					<h3 class="font-semibold" style="color: var(--text-primary);">{t('diagnostics.totalLibrary')}</h3>
					<p class="text-sm" style="color: var(--text-secondary);">{t('diagnostics.totalLibraryHint')}</p>
				</div>
			</div>
			<div class="grid grid-cols-2 gap-4">
				<div class="p-3 rounded-lg" style="background-color: var(--bg-tertiary);">
					<div class="flex items-center gap-2 mb-1">
						<Book class="w-4 h-4" style="color: var(--text-muted);" />
						<span class="text-sm" style="color: var(--text-muted);">{t('diagnostics.books')}</span>
					</div>
					<div class="text-xl font-bold" style="color: var(--accent);">{health.libraryStats.total.totalBooks}</div>
				</div>
				<div class="p-3 rounded-lg" style="background-color: var(--bg-tertiary);">
					<div class="flex items-center gap-2 mb-1">
						<FileText class="w-4 h-4" style="color: var(--text-muted);" />
						<span class="text-sm" style="color: var(--text-muted);">{t('diagnostics.withEbooks')}</span>
					</div>
					<div class="text-xl font-bold" style="color: var(--accent);">{health.libraryStats.total.booksWithEbooks}</div>
				</div>
				<div class="p-3 rounded-lg" style="background-color: var(--bg-tertiary);">
					<div class="flex items-center gap-2 mb-1">
						<User class="w-4 h-4" style="color: var(--text-muted);" />
						<span class="text-sm" style="color: var(--text-muted);">{t('diagnostics.authorsLinked')}</span>
					</div>
					<div class="text-xl font-bold" style="color: var(--accent);">{health.libraryStats.total.totalAuthors}</div>
				</div>
				<div class="p-3 rounded-lg" style="background-color: var(--bg-tertiary);">
					<div class="flex items-center gap-2 mb-1">
						<BookOpen class="w-4 h-4" style="color: var(--text-muted);" />
						<span class="text-sm" style="color: var(--text-muted);">{t('diagnostics.seriesLinked')}</span>
					</div>
					<div class="text-xl font-bold" style="color: var(--accent);">{health.libraryStats.total.totalSeries}</div>
				</div>
			</div>
		</div>

		<!-- Public Library -->
		<div class="card p-4">
			<div class="flex items-center gap-3 mb-4">
				<div class="w-10 h-10 rounded-lg flex items-center justify-center bg-green-500">
					<Globe class="w-5 h-5 text-white" />
				</div>
				<div>
					<h3 class="font-semibold" style="color: var(--text-primary);">{t('diagnostics.publicLibrary')}</h3>
					<p class="text-sm" style="color: var(--text-secondary);">{t('diagnostics.publicLibraryHint')}</p>
				</div>
			</div>
			<div class="grid grid-cols-2 gap-4">
				<div class="p-3 rounded-lg" style="background-color: var(--bg-tertiary);">
					<div class="flex items-center gap-2 mb-1">
						<Book class="w-4 h-4" style="color: var(--text-muted);" />
						<span class="text-sm" style="color: var(--text-muted);">{t('diagnostics.books')}</span>
					</div>
					<div class="text-xl font-bold" style="color: var(--accent);">{health.libraryStats.publicLibrary.totalBooks}</div>
				</div>
				<div class="p-3 rounded-lg" style="background-color: var(--bg-tertiary);">
					<div class="flex items-center gap-2 mb-1">
						<FileText class="w-4 h-4" style="color: var(--text-muted);" />
						<span class="text-sm" style="color: var(--text-muted);">{t('diagnostics.withEbooks')}</span>
					</div>
					<div class="text-xl font-bold" style="color: var(--accent);">{health.libraryStats.publicLibrary.booksWithEbooks}</div>
				</div>
				<div class="p-3 rounded-lg" style="background-color: var(--bg-tertiary);">
					<div class="flex items-center gap-2 mb-1">
						<User class="w-4 h-4" style="color: var(--text-muted);" />
						<span class="text-sm" style="color: var(--text-muted);">{t('diagnostics.authorsLinked')}</span>
					</div>
					<div class="text-xl font-bold" style="color: var(--accent);">{health.libraryStats.publicLibrary.totalAuthors}</div>
				</div>
				<div class="p-3 rounded-lg" style="background-color: var(--bg-tertiary);">
					<div class="flex items-center gap-2 mb-1">
						<BookOpen class="w-4 h-4" style="color: var(--text-muted);" />
						<span class="text-sm" style="color: var(--text-muted);">{t('diagnostics.seriesLinked')}</span>
					</div>
					<div class="text-xl font-bold" style="color: var(--accent);">{health.libraryStats.publicLibrary.totalSeries}</div>
				</div>
			</div>
		</div>
	</div>

	<!-- User Libraries -->
	<div class="card p-4 mb-6">
		<div class="flex items-center gap-3 mb-4">
			<div class="w-10 h-10 rounded-lg flex items-center justify-center bg-purple-500">
				<Users class="w-5 h-5 text-white" />
			</div>
			<div>
				<h3 class="font-semibold" style="color: var(--text-primary);">{t('diagnostics.userLibraries')}</h3>
				<p class="text-sm" style="color: var(--text-secondary);">{t('diagnostics.userLibrariesHint')}</p>
			</div>
		</div>
		<div class="overflow-x-auto">
			<table class="w-full">
				<thead>
					<tr style="border-bottom: 1px solid var(--border-color);">
						<th class="text-left py-2 px-3 text-sm font-medium" style="color: var(--text-muted);">{t('diagnostics.user')}</th>
						<th class="text-left py-2 px-3 text-sm font-medium" style="color: var(--text-muted);">{t('diagnostics.email')}</th>
						<th class="text-right py-2 px-3 text-sm font-medium" style="color: var(--text-muted);">{t('diagnostics.books')}</th>
					</tr>
				</thead>
				<tbody>
					{#each health.libraryStats.userLibraries as user}
						<tr style="border-bottom: 1px solid var(--border-color);">
							<td class="py-2 px-3" style="color: var(--text-primary);">
								<div class="flex items-center gap-2">
									<User class="w-4 h-4" style="color: var(--text-muted);" />
									{user.username}
								</div>
							</td>
							<td class="py-2 px-3" style="color: var(--text-secondary);">{user.email}</td>
							<td class="py-2 px-3 text-right">
								<span class="px-2 py-1 rounded-full text-sm font-medium" style="background-color: var(--accent); color: white;">
									{user.bookCount}
								</span>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</div>

	<!-- Issues -->
	<div class="card p-4">
		<h3 class="font-semibold mb-4" style="color: var(--text-primary);">{t('diagnostics.issuesAndRepairs')}</h3>

		{#if health.issues.length === 0}
			<div class="flex items-center gap-3 p-4 rounded-lg" style="background-color: var(--bg-tertiary);">
				<CheckCircle class="w-5 h-5 text-green-500" />
				<span style="color: var(--text-primary);">{t('diagnostics.healthy')}</span>
			</div>
		{:else}
			<div class="space-y-3">
				{#each health.issues as issue}
					{@const Icon = getSeverityIcon(issue.severity)}
					<div class="flex items-center justify-between p-4 rounded-lg" style="background-color: var(--bg-tertiary);">
						<div class="flex items-center gap-3">
							<Icon class="w-5 h-5 {getSeverityColor(issue.severity)}" />
							<div>
								<div class="font-medium" style="color: var(--text-primary);">
									{issue.description}
								</div>
								<div class="text-sm" style="color: var(--text-muted);">
									{issue.count} {issue.entity} • {issue.type}
								</div>
							</div>
						</div>

						{#if issue.canRepair}
							<button
								class="btn-secondary text-sm flex items-center gap-2"
								onclick={() => runRepair(issue.entity)}
								disabled={repairLoading !== null}
							>
								{#if repairLoading === issue.entity}
									<Loader2 class="w-4 h-4 animate-spin" />
								{:else}
									<Wrench class="w-4 h-4" />
								{/if}
								{t('diagnostics.repair')}
							</button>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
	</div>

	<!-- Quick Actions -->
	<div class="card p-4 mt-6">
		<h3 class="font-semibold mb-4" style="color: var(--text-primary);">{t('diagnostics.quickActions')}</h3>
		<div class="grid grid-cols-1 md:grid-cols-3 gap-4">
			<button
				class="p-4 rounded-lg text-left transition-colors hover:opacity-80"
				style="background-color: var(--bg-tertiary);"
				onclick={() => runRepair('sessions')}
				disabled={repairLoading !== null}
			>
				<div class="flex items-center gap-3 mb-2">
					{#if repairLoading === 'sessions'}
						<Loader2 class="w-5 h-5 animate-spin" style="color: var(--accent);" />
					{:else}
						<Trash2 class="w-5 h-5" style="color: var(--accent);" />
					{/if}
					<span class="font-medium" style="color: var(--text-primary);">{t('diagnostics.cleanSessions')}</span>
				</div>
				<p class="text-sm" style="color: var(--text-muted);">{t('diagnostics.cleanSessionsHint')}</p>
			</button>

			<button
				class="p-4 rounded-lg text-left transition-colors hover:opacity-80"
				style="background-color: var(--bg-tertiary);"
				onclick={() => runRepair('orphaned')}
				disabled={repairLoading !== null}
			>
				<div class="flex items-center gap-3 mb-2">
					{#if repairLoading === 'orphaned'}
						<Loader2 class="w-5 h-5 animate-spin" style="color: var(--accent);" />
					{:else}
						<Wrench class="w-5 h-5" style="color: var(--accent);" />
					{/if}
					<span class="font-medium" style="color: var(--text-primary);">{t('diagnostics.cleanOrphans')}</span>
				</div>
				<p class="text-sm" style="color: var(--text-muted);">{t('diagnostics.cleanOrphansHint')}</p>
			</button>

			<button
				class="p-4 rounded-lg text-left transition-colors hover:opacity-80"
				style="background-color: var(--bg-tertiary);"
				onclick={() => runRepair('references')}
				disabled={repairLoading !== null}
			>
				<div class="flex items-center gap-3 mb-2">
					{#if repairLoading === 'references'}
						<Loader2 class="w-5 h-5 animate-spin" style="color: var(--accent);" />
					{:else}
						<Database class="w-5 h-5" style="color: var(--accent);" />
					{/if}
					<span class="font-medium" style="color: var(--text-primary);">{t('diagnostics.fixReferences')}</span>
				</div>
				<p class="text-sm" style="color: var(--text-muted);">{t('diagnostics.fixReferencesHint')}</p>
			</button>
		</div>
	</div>
</div>
