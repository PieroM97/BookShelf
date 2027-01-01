<script lang="ts">
	import { Loader2, KeyRound, Unlink, RefreshCw } from '@lucide/svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import { t, tp, currentLocale } from '#lib/i18n/index.ts';

	interface Connection {
		connected: boolean;
		absUsername: string | null;
		keySource: 'own' | 'site' | null;
		keyFingerprint: string | null;
		syncListening: boolean;
		pending: boolean;
		connectedAt: string | null;
		connectedByOther: boolean;
		lastSyncAt: string | null;
		lastError: string | null;
		lastErrorAt: string | null;
	}
	interface Member {
		userId: number;
		username: string;
		role: string | null;
		connection: Connection;
		connectedByName: string | null;
	}

	let members = $state<Member[] | null>(null);
	let cadence = $state<{ scheduled: boolean; intervalMinutes: number } | null>(null);
	let secretAvailable = $state(true);
	let assigningId = $state<number | null>(null);
	let assignKey = $state('');
	let busyId = $state<number | null>(null);

	async function load() {
		const res = await fetch('/api/admin/abs/members');
		if (!res.ok) return;
		const body = await res.json();
		members = body.members;
		cadence = body.cadence;
		secretAvailable = body.secretAvailable;
	}

	$effect(() => {
		load();
	});

	async function act(userId: number, path: string, method: string, body?: unknown, done?: string) {
		busyId = userId;
		try {
			const res = await fetch(`/api/admin/abs/members/${userId}${path}`, {
				method,
				headers: body ? { 'Content-Type': 'application/json' } : undefined,
				body: body ? JSON.stringify(body) : undefined
			});
			const result = await res.json().catch(() => ({}));
			if (!res.ok) {
				toasts.error(result.message ?? t('adminAbs.actionFailed'));
				return false;
			}
			if (done) toasts.success(done);
			await load();
			return true;
		} finally {
			busyId = null;
		}
	}

	async function assign(m: Member) {
		if (await act(m.userId, '', 'PUT', { apiKey: assignKey }, t('absMembers.keyAssigned', { name: m.username }))) {
			assignKey = '';
			assigningId = null;
		}
	}

	const errorLabel: Record<string, string> = $derived({
		key_rejected: t('absMembers.error.keyRejected'),
		identity_changed: t('absMembers.error.identityChanged'),
		identity_conflict: t('absMembers.error.identityConflict'),
		decrypt_failed: t('absMembers.error.decryptFailed')
	});
	const roleLabel: Record<string, string> = $derived({
		admin: t('absMembers.role.admin'),
		librarian: t('absMembers.role.librarian'),
		member: t('absMembers.role.member'),
		viewer: t('absMembers.role.viewer'),
		guest: t('absMembers.role.guest')
	});
</script>

<div class="space-y-3">
	<div class="card p-4 text-sm space-y-1" style="color: var(--text-secondary);">
		<p>
			{t('absMembers.intro')}
		</p>
		{#if cadence}
			<p style="color: var(--text-muted);">
				{cadence.scheduled ? tp('absMembers.cadence', cadence.intervalMinutes) : t('absMembers.notScheduled')}
			</p>
		{/if}
		{#if !secretAvailable}
			<p style="color: #ef4444;">{t('absMembers.noSecret')}</p>
		{/if}
	</div>

	<div class="card overflow-hidden">
		{#if members === null}
			<div class="p-4"><Loader2 class="w-4 h-4 animate-spin" /></div>
		{:else}
			<div class="divide-y" style="border-color: var(--border-color);">
				{#each members as m (m.userId)}
					{@const c = m.connection}
					<div class="px-4 py-3 text-sm">
						<div class="flex items-start gap-3 flex-wrap">
							<div class="flex-1 min-w-0">
								<p class="font-medium" style="color: var(--text-primary);">{m.username} <span class="text-xs" style="color: var(--text-muted);">{roleLabel[m.role ?? ''] ?? m.role}</span></p>
								{#if c.connected}
									<p style="color: var(--text-secondary);">
										{c.pending ? t('absMembers.pending') : `ABS: ${c.absUsername ?? '?'}`}
										· {c.keySource === 'site' ? t('absMembers.siteKey') : t('absMembers.ownKey')}
										{#if m.connectedByName} · {t('absMembers.connectedBy', { name: m.connectedByName })}{/if}
										· {c.syncListening ? t('absMembers.syncOn') : t('absMembers.syncOff')}
										{#if c.lastSyncAt} · {t('absMembers.lastSync', { date: new Date(c.lastSyncAt).toLocaleString(currentLocale()) })}{/if}
									</p>
									{#if c.lastError}<p style="color: #ef4444;">{errorLabel[c.lastError] ?? c.lastError}</p>{/if}
								{:else}
									<p style="color: var(--text-muted);">{t('absMembers.notConnected')}</p>
								{/if}
							</div>
							<div class="flex gap-2">
								{#if c.keySource === 'site' && (c.pending || c.lastError === 'identity_changed' || c.lastError === 'identity_conflict')}
									<button type="button" class="btn-secondary flex items-center gap-1" disabled={busyId !== null}
										title={t('absMembers.rebindHelp')}
										onclick={() => act(m.userId, '/rebind', 'POST', undefined, t('absMembers.rebound'))}>
										<RefreshCw class="w-4 h-4" /> {t('absMembers.rebind')}
									</button>
								{/if}
								<button type="button" class="btn-secondary flex items-center gap-1" disabled={busyId !== null || !secretAvailable}
									onclick={() => { assigningId = assigningId === m.userId ? null : m.userId; assignKey = ''; }}>
									<KeyRound class="w-4 h-4" /> {t('absMembers.assignKey')}
								</button>
								{#if c.connected}
									<button type="button" class="btn-ghost flex items-center gap-1" style="color: #ef4444;" disabled={busyId !== null}
										onclick={() => confirm(t('absMembers.confirmDisconnect', { name: m.username })) && act(m.userId, '', 'DELETE', undefined, t('absMembers.disconnected'))}>
										<Unlink class="w-4 h-4" /> {t('absAccount.disconnect')}
									</button>
								{/if}
							</div>
						</div>
						{#if assigningId === m.userId}
							<div class="flex gap-2 mt-2">
								<input type="password" class="input flex-1" placeholder={t('absMembers.keyPlaceholder', { name: m.username })} bind:value={assignKey} autocomplete="off" />
								<button type="button" class="btn-accent flex items-center gap-1" disabled={!assignKey.trim() || busyId !== null} onclick={() => assign(m)}>
									{#if busyId === m.userId}<Loader2 class="w-4 h-4 animate-spin" />{/if} {t('absMembers.testAssign')}
								</button>
							</div>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
	</div>
</div>
