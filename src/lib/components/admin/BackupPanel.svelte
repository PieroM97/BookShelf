<script lang="ts">
	import { onMount } from 'svelte';
	import {
		Archive, Download, Upload, Trash2, RotateCcw, Loader2, AlertTriangle, CheckCircle2, Clock, Save, FolderOpen
	} from '@lucide/svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import ConfirmDialog from './ConfirmDialog.svelte';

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
	const INTERVALS = [
		{ value: 0, label: 'Off' },
		{ value: 6, label: 'Every 6 hours' },
		{ value: 12, label: 'Every 12 hours' },
		{ value: 24, label: 'Daily' },
		{ value: 168, label: 'Weekly' }
	];
	const KIND_LABEL: Record<BackupFile['kind'], string> = {
		manual: 'Manual',
		auto: 'Automatic',
		'pre-restore': 'Before restore',
		upload: 'Uploaded'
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
				loadError = await readError(res, "Couldn't load the backups");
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
			loadError = "Couldn't load the backups";
		}
	}

	/** One toast when a job this page watched finishes */
	function reportFinishedJob(job: Job | null): void {
		if (!job || job.state === 'running' || job.id <= lastJobId || overview === null) return;
		lastJobId = job.id;
		if (job.state === 'failed') {
			toasts.error(job.kind === 'backup' ? `Backup failed: ${job.error}` : `Restore failed: ${job.error}`);
		} else if (job.kind === 'backup') {
			toasts.success(`Backup ready: ${job.fileName}`);
		} else {
			toasts.success('Restore ready. Restart BookShelf to apply it.');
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
				toasts.error(await readError(res, "Couldn't start the backup"));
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
				toasts.success('Backup uploaded and checked');
				await load();
				confirmRestore = overview?.backups.find((b) => b.name === body!.file!.name) ?? body.file;
			} else if (xhr.status === 413) {
				toasts.error('The file is larger than the server accepts (BODY_SIZE_LIMIT). Copy it into the backups folder instead.');
			} else {
				toasts.error(body?.message || `Upload failed (${xhr.status})`);
			}
		};
		xhr.onerror = () => {
			uploadPercent = null;
			toasts.error('Upload failed');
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
				toasts.error(await readError(res, "Couldn't start the restore"));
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
				toasts.error(await readError(res, "Couldn't delete the backup"));
				return;
			}
			toasts.success('Backup deleted');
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
				toasts.error(await readError(res, "Couldn't cancel the restore"));
				return;
			}
			toasts.success('Restore cancelled. Nothing was changed.');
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
				toasts.error(await readError(res, "Couldn't save the schedule"));
				return;
			}
			toasts.success(interval === 0 ? 'Automatic backups are off' : 'Automatic backups saved');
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

	const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : 'never');

	function contents(m: Manifest | null): string {
		if (!m) return 'Contents unknown';
		const parts = [`${m.database.books} books`];
		for (const s of m.sections) parts.push(`${m.files[s]?.count ?? 0} ${s}`);
		return parts.join(' · ');
	}
</script>

<div class="space-y-6 backup-panel">
	<!-- Header and manual backup -->
	<section class="rounded-xl overflow-hidden" style="background: var(--bg-secondary);">
		<div class="p-4 border-b flex items-center gap-3" style="border-color: var(--border-color);">
			<div class="w-10 h-10 rounded-lg flex items-center justify-center" style="background: var(--bg-tertiary);">
				<Archive class="w-5 h-5" style="color: var(--accent);" />
			</div>
			<div>
				<h2 class="text-lg font-semibold" style="color: var(--text-primary);">Backups</h2>
				<p class="text-sm" style="color: var(--text-muted);">
					One .tar.gz with the database, covers and photos, and the ebooks if you want them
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
							<p class="font-medium" style="color: var(--text-primary);">Restore ready: restart BookShelf to apply it</p>
							<p>
								<strong>{p.source}</strong>, made {when(p.archiveCreatedAt)} by BookShelf {p.archiveAppVersion}, replaces the
								database, {p.sections.join(', ')} at the next start (for Docker: <code>docker compose restart</code>).
								Changes made here until then are lost. The library as it was is saved in <strong>{p.preRestoreBackup}</strong>.
							</p>
							<button type="button" class="backup-cancel-restore hover:underline" style="color: var(--accent);" onclick={() => (confirmCancel = true)} disabled={busy}>
								Cancel the restore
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
						Restored from {r.source} at {when(r.appliedAt)}.
					</p>
				{:else}
					<div class="rounded-lg p-3 border border-red-500/40 bg-red-500/10 text-sm" style="color: var(--text-secondary);">
						<p class="font-medium" style="color: var(--text-primary);">The restore of {r.source} at {when(r.appliedAt)} did not complete</p>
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
								{job.kind === 'backup' ? (job.trigger === 'scheduled' ? 'Automatic backup' : 'Backup') : 'Restore'}:
							</span>
							{job.step}{#if job.progress && job.progress.totalFiles > 0}, {job.progress.files} of {job.progress.totalFiles} files{/if}
						</div>
					</div>
				{:else if job.state === 'failed'}
					<div class="backup-job-failed rounded-lg p-3 border border-red-500/40 bg-red-500/10 text-sm" style="color: var(--text-secondary);">
						<span class="font-medium" style="color: var(--text-primary);">{job.kind === 'backup' ? 'Backup failed' : 'Restore failed'}:</span>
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
					Back up now
				</button>
				<label class="flex items-center gap-2 text-sm cursor-pointer" style="color: var(--text-secondary);">
					<input type="checkbox" bind:checked={includeEbooks} class="rounded" />
					Include ebooks
				</label>
				<button type="button" class="backup-upload btn-secondary flex items-center gap-2" onclick={pickUpload} disabled={uploadPercent !== null || running || !!overview?.pending}>
					{#if uploadPercent !== null}
						<Loader2 class="w-4 h-4 animate-spin" />
						{uploadPercent < 100 ? `Uploading ${uploadPercent}%` : 'Checking…'}
					{:else}
						<Upload class="w-4 h-4" />
						Upload a backup…
					{/if}
				</button>
				<input bind:this={uploadInput} type="file" accept=".gz,.tgz,application/gzip" class="hidden" onchange={onFileChosen} />
			</div>
		</div>
	</section>

	<!-- Backups in the folder -->
	<section class="rounded-xl overflow-hidden" style="background: var(--bg-secondary);">
		<div class="p-4 border-b flex items-center justify-between gap-3" style="border-color: var(--border-color);">
			<h3 class="font-semibold" style="color: var(--text-primary);">Saved backups</h3>
			{#if overview}
				<span class="text-sm" style="color: var(--text-muted);">{overview.backups.length} · {size(overview.totalBytes)}</span>
			{/if}
		</div>
		{#if !overview}
			<div class="p-6 flex justify-center"><Loader2 class="w-5 h-5 animate-spin" style="color: var(--text-muted);" /></div>
		{:else if overview.backups.length === 0}
			<p class="p-4 text-sm" style="color: var(--text-muted);">No backups yet.</p>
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
							<a class="btn-ghost btn-sm flex items-center gap-1" href="{API}/{encodeURIComponent(b.name)}" download title="Download">
								<Download class="w-4 h-4" /> Download
							</a>
							<button type="button" class="backup-restore btn-ghost btn-sm flex items-center gap-1" onclick={() => (confirmRestore = b)} disabled={running || !!overview.pending} title="Restore this backup">
								<RotateCcw class="w-4 h-4" /> Restore
							</button>
							<button type="button" class="backup-delete btn-ghost btn-sm" onclick={() => (confirmDelete = b)} disabled={running} title="Delete" aria-label="Delete {b.name}">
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
			<h3 class="font-semibold" style="color: var(--text-primary);">Automatic backups</h3>
		</div>
		<div class="p-4 space-y-4">
			<div class="grid grid-cols-1 md:grid-cols-3 gap-4">
				<div>
					<label class="label" for="backup-interval">Back up</label>
					<select id="backup-interval" class="select" bind:value={interval}>
						{#each INTERVALS as opt}<option value={opt.value}>{opt.label}</option>{/each}
					</select>
				</div>
				<div>
					<label class="label" for="backup-retention">Automatic backups to keep</label>
					<input id="backup-retention" class="input" type="number" min="1" max="100" bind:value={retention} />
				</div>
				<label class="flex items-center gap-2 text-sm cursor-pointer md:pt-7" style="color: var(--text-secondary);">
					<input type="checkbox" bind:checked={scheduleEbooks} class="rounded" />
					Include ebooks
				</label>
			</div>
			<div class="flex flex-wrap items-center justify-between gap-3">
				<p class="text-sm" style="color: var(--text-muted);">
					{#if overview}
						Last automatic backup: {when(overview.schedule.lastAutoAt)}.
						{#if overview.schedule.nextRunAt}Next: {when(overview.schedule.nextRunAt)}.{/if}
						Older automatic backups beyond the number kept are deleted; manual, uploaded and pre-restore backups stay until you delete them.
					{/if}
				</p>
				<button type="button" class="backup-save-schedule btn-accent flex items-center gap-2" onclick={saveSchedule} disabled={savingSchedule || !overview}>
					{#if savingSchedule}<Loader2 class="w-4 h-4 animate-spin" />{:else}<Save class="w-4 h-4" />{/if}
					Save schedule
				</button>
			</div>
		</div>
	</section>

	<div class="p-4 rounded-lg text-sm space-y-2" style="background: var(--bg-secondary); color: var(--text-muted);">
		<h3 class="font-medium flex items-center gap-2" style="color: var(--text-primary);"><FolderOpen class="w-4 h-4" /> About backups</h3>
		{#if overview}
			<p>Backups are kept in <code class="px-1.5 py-0.5 rounded" style="background: var(--bg-tertiary);">{overview.backupsDir}</code>. Copy them somewhere else too: a backup on the same disk doesn't survive that disk.</p>
		{/if}
		<p>Audiobook files are not included. A backup holds everyone's accounts and password hashes: keep it private.</p>
		<p>An archive too large to upload can be copied into the backups folder by hand; it appears in the list.</p>
	</div>
</div>

{#if confirmRestore}
	{@const b = confirmRestore}
	<ConfirmDialog title="Restore this backup?" confirmLabel="Restore" busyLabel="Starting…" {busy} onConfirm={restore} onCancel={() => (confirmRestore = null)}>
		<div class="space-y-2 text-sm" style="color: var(--text-secondary);">
			<p><strong>{b.name}</strong></p>
			{#if b.manifest}
				<p>Made {when(b.manifest.createdAt)} by BookShelf {b.manifest.appVersion}: {contents(b.manifest)}, {b.manifest.database.users} users.</p>
			{/if}
			<p>
				BookShelf checks the archive and backs up the current library first. The database,
				{b.manifest ? b.manifest.sections.join(', ') : 'covers and photos'} are then replaced at the next restart.
				{#if b.manifest && !b.manifest.sections.includes('ebooks')}Ebooks stay as they are.{/if}
			</p>
			<p>Accounts and sign-ins come from the backup: you may need to sign in again.</p>
		</div>
	</ConfirmDialog>
{/if}

{#if confirmDelete}
	<ConfirmDialog title="Delete this backup?" confirmLabel="Delete" busyLabel="Deleting…" {busy} onConfirm={remove} onCancel={() => (confirmDelete = null)}>
		<p class="text-sm" style="color: var(--text-secondary);"><strong>{confirmDelete.name}</strong> is deleted from the server. This can't be undone.</p>
	</ConfirmDialog>
{/if}

{#if confirmCancel}
	<ConfirmDialog title="Cancel the restore?" confirmLabel="Cancel restore" busyLabel="Cancelling…" {busy} onConfirm={cancelPending} onCancel={() => (confirmCancel = false)}>
		<p class="text-sm" style="color: var(--text-secondary);">The staged files are thrown away and nothing changes at the next restart. The backups stay in the list.</p>
	</ConfirmDialog>
{/if}
