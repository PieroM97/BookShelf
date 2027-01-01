<script lang="ts">
	import { onMount } from 'svelte';
	import {
		Archive, Download, Upload, Trash2, RotateCcw, Loader2, AlertTriangle, CheckCircle2, Clock, Save, FolderOpen
	} from '@lucide/svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import ConfirmDialog from './ConfirmDialog.svelte';
	import { t, tp, currentLocale, type MessageKey } from '#lib/i18n/index.ts';

	// Backup and restore. Everything comes from the admin-only /api/admin/backups endpoints; a
	// backup or restore runs in the background on the server and this panel polls its progress.
	type SectionName = 'covers' | 'photos' | 'ebooks';
	interface Manifest {
		appVersion: string;
		createdAt: string;
		sections: SectionName[];
		files: Partial<Record<SectionName, { count: number; bytes: number }>>;
		database: { bytes: number; books: number; users: number };
	}
	interface BackupFile {
		name: string;
		kind: 'manual' | 'auto' | 'pre-restore' | 'upload';
		size: number;
		createdAt: string;
		manifest: Manifest | null;
	}
	interface Job {
		id: number;
		kind: 'backup' | 'restore';
		trigger: 'manual' | 'scheduled';
		state: 'running' | 'done' | 'failed';
		step: string;
		error: string | null;
		fileName: string | null;
		progress: { files: number; totalFiles: number } | null;
	}
	interface Pending {
		source: string;
		stagedAt: string;
		preRestoreBackup: string;
		archiveAppVersion: string;
		archiveCreatedAt: string;
		sections: SectionName[];
	}
	interface LastRestore {
		source: string;
		appliedAt: string;
		ok: boolean;
		replacedDatabase: string | null;
		errors: string[];
	}
	interface Schedule {
		intervalHours: number;
		includeEbooks: boolean;
		retention: number;
		lastAutoAt: string | null;
		nextRunAt: string | null;
	}
	interface Overview {
		backups: BackupFile[];
		totalBytes: number;
		job: Job | null;
		pending: Pending | null;
		lastRestore: LastRestore | null;
		schedule: Schedule;
		backupsDir: string;
		appVersion: string;
	}

	const API = '/api/admin/backups';
	const INTERVALS = $derived([
		{ value: 0, label: t('backup.intervalOff') },
		{ value: 6, label: t('adminSettings.every6Hours') },
		{ value: 12, label: t('adminSettings.every12Hours') },
		{ value: 24, label: t('adminSettings.daily') },
		{ value: 168, label: t('adminSettings.weekly') }
	]);
	const KIND_LABEL: Record<BackupFile['kind'], string> = $derived({
		manual: t('backup.kindManual'),
		auto: t('backup.kindAuto'),
		'pre-restore': t('backup.kindPreRestore'),
		upload: t('backup.kindUpload')
	});
	const SECTION_NAME: Record<SectionName, MessageKey> = {
		covers: 'backup.sectionCovers',
		photos: 'backup.sectionPhotos',
		ebooks: 'backup.sectionEbooks'
	};
	const SECTION_COUNT: Record<SectionName, MessageKey> = {
		covers: 'backup.countCovers',
		photos: 'backup.countPhotos',
		ebooks: 'backup.countEbooks'
	};

	let overview = $state<Overview | null>(null);
	let loadError = $state('');
	let includeEbooks = $state(false);
	let starting = $state(false);

	let uploadInput = $state<HTMLInputElement | null>(null);
	let uploadPercent = $state<number | null>(null);

	let confirmRestore = $state<BackupFile | null>(null);
	let confirmDelete = $state<BackupFile | null>(null);
	let confirmCancel = $state(false);
	let busy = $state(false);

	let interval = $state(0);
	let retention = $state(7);
	let scheduleEbooks = $state(false);
	let savingSchedule = $state(false);

	let lastJobId = 0;
	const running = $derived(overview?.job?.state === 'running');

	async function readError(res: Response, fallback: string): Promise<string> {
		const body = await res.json().catch(() => null);
		return body?.message || fallback;
	}

	async function load(): Promise<void> {
		try {
			const res = await fetch(API, { cache: 'no-store' });
			if (!res.ok) {
				loadError = await readError(res, t('backup.loadFailed'));
				return;
			}
			const next = (await res.json()) as Overview;
			const firstLoad = overview === null;
			reportFinishedJob(next.job);
			overview = next;
			loadError = '';
			if (firstLoad) {
				interval = next.schedule.intervalHours;
				retention = next.schedule.retention;
				scheduleEbooks = next.schedule.includeEbooks;
				lastJobId = next.job?.id ?? 0;
			}
		} catch {
			loadError = t('backup.loadFailed');
		}
	}

	/** One toast when a job this page watched finishes */
	function reportFinishedJob(job: Job | null): void {
		if (!job || job.state === 'running' || job.id <= lastJobId || overview === null) return;
		lastJobId = job.id;
		if (job.state === 'failed') {
			toasts.error(t(job.kind === 'backup' ? 'backup.backupFailedWith' : 'backup.restoreFailedWith', { error: job.error ?? '' }));
		} else if (job.kind === 'backup') {
			toasts.success(t('backup.backupReady', { file: job.fileName ?? '' }));
		} else {
			toasts.success(t('backup.restoreReadyRestart'));
		}
	}

	onMount(() => {
		void load();
	});

	// Poll while a job runs
	$effect(() => {
		if (!running) return;
		const timer = setInterval(() => void load(), 1500);
		return () => clearInterval(timer);
	});

	async function startBackup(): Promise<void> {
		starting = true;
		try {
			const res = await fetch(API, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ includeEbooks })
			});
			if (!res.ok) {
				toasts.error(await readError(res, t('backup.startFailed')));
				return;
			}
			await load();
		} finally {
			starting = false;
		}
	}

	function pickUpload(): void {
		uploadInput?.click();
	}

	/** XMLHttpRequest rather than fetch, for upload progress on large archives */
	function upload(file: File): void {
		uploadPercent = 0;
		const xhr = new XMLHttpRequest();
		xhr.open('POST', `${API}/upload`);
		xhr.setRequestHeader('Content-Type', 'application/gzip');
		xhr.upload.onprogress = (e) => {
			if (e.lengthComputable) uploadPercent = Math.round((e.loaded / e.total) * 100);
		};
		xhr.onload = async () => {
			uploadPercent = null;
			let body: { message?: string; file?: BackupFile } | null = null;
			try {
				body = JSON.parse(xhr.responseText);
			} catch {
				body = null;
			}
			if (xhr.status === 201 && body?.file) {
				toasts.success(t('backup.uploaded'));
				await load();
				confirmRestore = overview?.backups.find((b) => b.name === body!.file!.name) ?? body.file;
			} else if (xhr.status === 413) {
				toasts.error(t('backup.tooLarge'));
			} else {
				toasts.error(body?.message || t('backup.uploadFailedStatus', { status: xhr.status }));
			}
		};
		xhr.onerror = () => {
			uploadPercent = null;
			toasts.error(t('backup.uploadFailed'));
		};
		xhr.send(file);
	}

	function onFileChosen(e: Event): void {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (file) upload(file);
	}

	async function restore(): Promise<void> {
		if (!confirmRestore) return;
		busy = true;
		try {
			const res = await fetch(`${API}/${encodeURIComponent(confirmRestore.name)}/restore`, { method: 'POST' });
			if (!res.ok) {
				toasts.error(await readError(res, t('backup.restoreStartFailed')));
				return;
			}
			confirmRestore = null;
			await load();
		} finally {
			busy = false;
		}
	}

	async function remove(): Promise<void> {
		if (!confirmDelete) return;
		busy = true;
		try {
			const res = await fetch(`${API}/${encodeURIComponent(confirmDelete.name)}`, { method: 'DELETE' });
			if (!res.ok) {
				toasts.error(await readError(res, t('backup.deleteFailed')));
				return;
			}
			toasts.success(t('backup.deleted'));
			confirmDelete = null;
			await load();
		} finally {
			busy = false;
		}
	}

	async function cancelPending(): Promise<void> {
		busy = true;
		try {
			const res = await fetch(`${API}/pending`, { method: 'DELETE' });
			if (!res.ok && res.status !== 404) {
				toasts.error(await readError(res, t('backup.cancelFailed')));
				return;
			}
			toasts.success(t('backup.cancelled'));
			confirmCancel = false;
			await load();
		} finally {
			busy = false;
		}
	}

	async function saveSchedule(): Promise<void> {
		savingSchedule = true;
		try {
			const res = await fetch(`${API}/schedule`, {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ intervalHours: interval, includeEbooks: scheduleEbooks, retention: Number(retention) })
			});
			if (!res.ok) {
				toasts.error(await readError(res, t('backup.scheduleFailed')));
				return;
			}
			toasts.success(interval === 0 ? t('backup.autoOff') : t('backup.autoSaved'));
			await load();
		} finally {
			savingSchedule = false;
		}
	}

	function size(bytes: number): string {
		if (bytes < 1024) return `${bytes} B`;
		const units = ['KB', 'MB', 'GB', 'TB'];
		let value = bytes / 1024;
		let i = 0;
		while (value >= 1024 && i < units.length - 1) {
			value /= 1024;
			i++;
		}
		return `${value.toFixed(value < 10 ? 1 : 0)} ${units[i]}`;
	}

	const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(currentLocale()) : t('backup.never'));

	function contents(m: Manifest | null): string {
		if (!m) return t('backup.contentsUnknown');
		const parts = [tp('common.books', m.database.books)];
		for (const s of m.sections) parts.push(t(SECTION_COUNT[s], { count: m.files[s]?.count ?? 0 }));
		return parts.join(' · ');
	}

	const sectionList = (sections: SectionName[]) => sections.map((s) => t(SECTION_NAME[s])).join(', ');
</script>

<div class="space-y-6 backup-panel">
	<!-- Header and manual backup -->
	<section class="rounded-xl overflow-hidden" style="background: var(--bg-secondary);">
		<div class="p-4 border-b flex items-center gap-3" style="border-color: var(--border-color);">
			<div class="w-10 h-10 rounded-lg flex items-center justify-center" style="background: var(--bg-tertiary);">
				<Archive class="w-5 h-5" style="color: var(--accent);" />
			</div>
			<div>
				<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('adminSettings.backups')}</h2>
				<p class="text-sm" style="color: var(--text-muted);">
					{t('backup.intro')}
				</p>
			</div>
		</div>

		<div class="p-4 space-y-4">
			{#if overview?.pending}
				{@const p = overview.pending}
				<div class="backup-pending rounded-lg p-4 border border-amber-500/40 bg-amber-500/10">
					<div class="flex items-start gap-2">
						<AlertTriangle class="w-5 h-5 flex-shrink-0 mt-0.5 text-amber-500" />
						<div class="text-sm space-y-2" style="color: var(--text-secondary);">
							<p class="font-medium" style="color: var(--text-primary);">{t('backup.restoreReady')}</p>
							<p>
								<strong>{p.source}</strong>{t('backup.pendingMade', { date: when(p.archiveCreatedAt), version: p.archiveAppVersion, sections: sectionList(p.sections) })} <code>docker compose restart</code>{t('backup.pendingLost')} <strong>{p.preRestoreBackup}</strong>.
							</p>
							<button type="button" class="backup-cancel-restore hover:underline" style="color: var(--accent);" onclick={() => (confirmCancel = true)} disabled={busy}>
								{t('backup.cancelRestore')}
							</button>
						</div>
					</div>
				</div>
			{/if}

			{#if overview?.lastRestore}
				{@const r = overview.lastRestore}
				{#if r.ok}
					<p class="flex items-center gap-2 text-sm" style="color: var(--text-muted);">
						<CheckCircle2 class="w-4 h-4 text-green-500" />
						{t('backup.restoredFrom', { source: r.source, date: when(r.appliedAt) })}
					</p>
				{:else}
					<div class="rounded-lg p-3 border border-red-500/40 bg-red-500/10 text-sm" style="color: var(--text-secondary);">
						<p class="font-medium" style="color: var(--text-primary);">{t('backup.restoreIncomplete', { source: r.source, date: when(r.appliedAt) })}</p>
						<ul class="list-disc ml-5 mt-1">
							{#each r.errors as err}<li>{err}</li>{/each}
						</ul>
					</div>
				{/if}
			{/if}

			{#if overview?.job}
				{@const job = overview.job}
				{#if job.state === 'running'}
					<div class="backup-job flex items-center gap-3 p-3 rounded-lg" style="background: var(--bg-tertiary);">
						<Loader2 class="w-5 h-5 animate-spin" style="color: var(--accent);" />
						<div class="text-sm" style="color: var(--text-secondary);">
							<span class="font-medium" style="color: var(--text-primary);">
								{job.kind === 'backup' ? (job.trigger === 'scheduled' ? t('backup.jobAuto') : t('backup.jobBackup')) : t('backup.jobRestore')}:
							</span>
							{job.step}{#if job.progress && job.progress.totalFiles > 0}, {t('backup.progressFiles', { files: job.progress.files, total: job.progress.totalFiles })}{/if}
						</div>
					</div>
				{:else if job.state === 'failed'}
					<div class="backup-job-failed rounded-lg p-3 border border-red-500/40 bg-red-500/10 text-sm" style="color: var(--text-secondary);">
						<span class="font-medium" style="color: var(--text-primary);">{job.kind === 'backup' ? t('backup.backupFailed') : t('backup.restoreFailed')}:</span>
						{job.error}
					</div>
				{/if}
			{/if}

			{#if loadError}
				<p class="text-sm text-red-500">{loadError}</p>
			{/if}

			<div class="flex flex-wrap items-center gap-4">
				<button type="button" class="backup-now btn-accent flex items-center gap-2" onclick={startBackup} disabled={starting || running || !overview}>
					{#if starting}<Loader2 class="w-4 h-4 animate-spin" />{:else}<Archive class="w-4 h-4" />{/if}
					{t('backup.backUpNow')}
				</button>
				<label class="flex items-center gap-2 text-sm cursor-pointer" style="color: var(--text-secondary);">
					<input type="checkbox" bind:checked={includeEbooks} class="rounded" />
					{t('backup.includeEbooks')}
				</label>
				<button type="button" class="backup-upload btn-secondary flex items-center gap-2" onclick={pickUpload} disabled={uploadPercent !== null || running || !!overview?.pending}>
					{#if uploadPercent !== null}
						<Loader2 class="w-4 h-4 animate-spin" />
						{uploadPercent < 100 ? t('backup.uploading', { percent: uploadPercent }) : t('backup.checking')}
					{:else}
						<Upload class="w-4 h-4" />
						{t('backup.uploadBackup')}
					{/if}
				</button>
				<input bind:this={uploadInput} type="file" accept=".gz,.tgz,application/gzip" class="hidden" onchange={onFileChosen} />
			</div>
		</div>
	</section>

	<!-- Backups in the folder -->
	<section class="rounded-xl overflow-hidden" style="background: var(--bg-secondary);">
		<div class="p-4 border-b flex items-center justify-between gap-3" style="border-color: var(--border-color);">
			<h3 class="font-semibold" style="color: var(--text-primary);">{t('backup.savedBackups')}</h3>
			{#if overview}
				<span class="text-sm" style="color: var(--text-muted);">{overview.backups.length} · {size(overview.totalBytes)}</span>
			{/if}
		</div>
		{#if !overview}
			<div class="p-6 flex justify-center"><Loader2 class="w-5 h-5 animate-spin" style="color: var(--text-muted);" /></div>
		{:else if overview.backups.length === 0}
			<p class="p-4 text-sm" style="color: var(--text-muted);">{t('backup.none')}</p>
		{:else}
			<ul class="backup-list divide-y" style="border-color: var(--border-color);">
				{#each overview.backups as b (b.name)}
					<li class="p-4 flex flex-wrap items-center justify-between gap-3" style="border-color: var(--border-color);">
						<div class="min-w-0">
							<div class="flex items-center gap-2">
								<span class="font-medium truncate" style="color: var(--text-primary);">{when(b.createdAt)}</span>
								<span class="text-xs px-2 py-0.5 rounded-full" style="background: var(--bg-tertiary); color: var(--text-secondary);">{KIND_LABEL[b.kind]}</span>
							</div>
							<div class="text-xs mt-1 truncate" style="color: var(--text-muted);">
								{size(b.size)} · {contents(b.manifest)}{#if b.manifest} · BookShelf {b.manifest.appVersion}{/if}
							</div>
							<div class="text-xs mt-0.5 truncate font-mono" style="color: var(--text-muted);">{b.name}</div>
						</div>
						<div class="flex items-center gap-1">
							<a class="btn-ghost btn-sm flex items-center gap-1" href="{API}/{encodeURIComponent(b.name)}" download title={t('backup.download')}>
								<Download class="w-4 h-4" /> {t('backup.download')}
							</a>
							<button type="button" class="backup-restore btn-ghost btn-sm flex items-center gap-1" onclick={() => (confirmRestore = b)} disabled={running || !!overview.pending} title={t('backup.restoreThis')}>
								<RotateCcw class="w-4 h-4" /> {t('backup.restore')}
							</button>
							<button type="button" class="backup-delete btn-ghost btn-sm" onclick={() => (confirmDelete = b)} disabled={running} title={t('common.delete')} aria-label={t('backup.deleteName', { name: b.name })}>
								<Trash2 class="w-4 h-4" />
							</button>
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<!-- Schedule -->
	<section class="rounded-xl overflow-hidden" style="background: var(--bg-secondary);">
		<div class="p-4 border-b flex items-center gap-3" style="border-color: var(--border-color);">
			<Clock class="w-5 h-5" style="color: var(--accent);" />
			<h3 class="font-semibold" style="color: var(--text-primary);">{t('backup.autoTitle')}</h3>
		</div>
		<div class="p-4 space-y-4">
			<div class="grid grid-cols-1 md:grid-cols-3 gap-4">
				<div>
					<label class="label" for="backup-interval">{t('backup.backUp')}</label>
					<select id="backup-interval" class="select" bind:value={interval}>
						{#each INTERVALS as opt}<option value={opt.value}>{opt.label}</option>{/each}
					</select>
				</div>
				<div>
					<label class="label" for="backup-retention">{t('backup.keep')}</label>
					<input id="backup-retention" class="input" type="number" min="1" max="100" bind:value={retention} />
				</div>
				<label class="flex items-center gap-2 text-sm cursor-pointer md:pt-7" style="color: var(--text-secondary);">
					<input type="checkbox" bind:checked={scheduleEbooks} class="rounded" />
					{t('backup.includeEbooks')}
				</label>
			</div>
			<div class="flex flex-wrap items-center justify-between gap-3">
				<p class="text-sm" style="color: var(--text-muted);">
					{#if overview}
						{t('backup.lastAuto', { date: when(overview.schedule.lastAutoAt) })}
						{#if overview.schedule.nextRunAt}{t('backup.next', { date: when(overview.schedule.nextRunAt) })}{/if}
						{t('backup.retentionNote')}
					{/if}
				</p>
				<button type="button" class="backup-save-schedule btn-accent flex items-center gap-2" onclick={saveSchedule} disabled={savingSchedule || !overview}>
					{#if savingSchedule}<Loader2 class="w-4 h-4 animate-spin" />{:else}<Save class="w-4 h-4" />{/if}
					{t('backup.saveSchedule')}
				</button>
			</div>
		</div>
	</section>

	<div class="p-4 rounded-lg text-sm space-y-2" style="background: var(--bg-secondary); color: var(--text-muted);">
		<h3 class="font-medium flex items-center gap-2" style="color: var(--text-primary);"><FolderOpen class="w-4 h-4" /> {t('backup.aboutTitle')}</h3>
		{#if overview}
			<p>{t('backup.keptInBefore')} <code class="px-1.5 py-0.5 rounded" style="background: var(--bg-tertiary);">{overview.backupsDir}</code>{t('backup.keptInAfter')}</p>
		{/if}
		<p>{t('backup.noAudiobooks')}</p>
		<p>{t('backup.manualCopy')}</p>
	</div>
</div>

{#if confirmRestore}
	{@const b = confirmRestore}
	<ConfirmDialog title={t('backup.confirmRestoreTitle')} confirmLabel={t('backup.restore')} busyLabel={t('backup.starting')} {busy} onConfirm={restore} onCancel={() => (confirmRestore = null)}>
		<div class="space-y-2 text-sm" style="color: var(--text-secondary);">
			<p><strong>{b.name}</strong></p>
			{#if b.manifest}
				<p>{tp('backup.madeBy', b.manifest.database.users, { date: when(b.manifest.createdAt), version: b.manifest.appVersion, contents: contents(b.manifest) })}</p>
			{/if}
			<p>
				{t('backup.restoreExplain', { sections: b.manifest ? sectionList(b.manifest.sections) : t('backup.coversAndPhotos') })}
				{#if b.manifest && !b.manifest.sections.includes('ebooks')}{t('backup.ebooksStay')}{/if}
			</p>
			<p>{t('backup.signInAgain')}</p>
		</div>
	</ConfirmDialog>
{/if}

{#if confirmDelete}
	<ConfirmDialog title={t('backup.confirmDeleteTitle')} confirmLabel={t('common.delete')} busyLabel={t('backup.deletingBusy')} {busy} onConfirm={remove} onCancel={() => (confirmDelete = null)}>
		<p class="text-sm" style="color: var(--text-secondary);"><strong>{confirmDelete.name}</strong> {t('backup.deleteAfter')}</p>
	</ConfirmDialog>
{/if}

{#if confirmCancel}
	<ConfirmDialog title={t('backup.confirmCancelTitle')} confirmLabel={t('backup.cancelRestoreShort')} busyLabel={t('backup.cancelling')} {busy} onConfirm={cancelPending} onCancel={() => (confirmCancel = false)}>
		<p class="text-sm" style="color: var(--text-secondary);">{t('backup.cancelExplain')}</p>
	</ConfirmDialog>
{/if}
