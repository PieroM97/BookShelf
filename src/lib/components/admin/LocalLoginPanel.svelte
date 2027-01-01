<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { KeyRound, AlertTriangle, Eye, EyeOff, Copy, RefreshCw, Loader2 } from '@lucide/svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import ConfirmDialog from './ConfirmDialog.svelte';
	import { t, currentLocale } from '#lib/i18n/index.ts';

	// Password sign-in switch and the emergency sign-in URL. The load sends state only: the URL is
	// fetched from the admin-only no-store endpoint when Show or Copy is clicked, never rendered.
	interface LocalLoginState {
		disabled: boolean;
		secretSet: boolean;
		needsRepair: boolean;
		lastUsedAt: string | null;
		enabledProviderCount: number;
		actingAdminLinked: boolean;
		unlinkedUsers: { username: string }[];
		allowSignup: boolean;
	}

	let { state: s, origin }: { state: LocalLoginState; origin: string } = $props();

	const API = '/api/admin/auth/local-login';
	const masked = $derived(`${origin}/login?local=1&t=••••••••••••`);

	let confirming = $state<'off' | 'rotate' | null>(null);
	let busy = $state(false);
	let revealedUrl = $state<string | null>(null);

	async function readError(res: Response, fallback: string): Promise<string> {
		const body = await res.json().catch(() => null);
		return body?.message || fallback;
	}

	async function fetchUrl(): Promise<string | null> {
		const res = await fetch(API, { cache: 'no-store' });
		if (!res.ok) {
			toasts.error(await readError(res, t('localLogin.loadFailed')));
			return null;
		}
		const body = await res.json();
		return body.url ?? null;
	}

	async function show() {
		if (revealedUrl) {
			revealedUrl = null;
			return;
		}
		revealedUrl = await fetchUrl();
	}

	async function copy() {
		const url = revealedUrl ?? (await fetchUrl());
		if (!url) return;
		try {
			await navigator.clipboard.writeText(url);
			toasts.success(t('localLogin.copied'));
		} catch {
			revealedUrl = url;
			toasts.error(t('localLogin.copyFailed'));
		}
	}

	async function setDisabled(disabled: boolean) {
		busy = true;
		try {
			const res = await fetch(API, {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ disabled })
			});
			if (!res.ok) {
				toasts.error(await readError(res, t('localLogin.changeFailed')));
				return;
			}
			confirming = null;
			revealedUrl = null;
			toasts.success(disabled
				? t('localLogin.turnedOff')
				: t('localLogin.turnedOn'));
			await invalidateAll();
		} catch {
			toasts.error(t('localLogin.errorOccurred'));
		} finally {
			busy = false;
		}
	}

	async function rotate() {
		busy = true;
		try {
			const res = await fetch(`${API}/rotate`, { method: 'POST', cache: 'no-store' });
			if (!res.ok) {
				toasts.error(await readError(res, t('localLogin.rotateFailed')));
				return;
			}
			const body = await res.json();
			confirming = null;
			revealedUrl = body.url ?? null;
			toasts.success(t('localLogin.rotated'));
			await invalidateAll();
		} catch {
			toasts.error(t('localLogin.errorOccurred'));
		} finally {
			busy = false;
		}
	}

	const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(currentLocale()) : t('localLogin.never'));
</script>

<section class="local-login-panel rounded-lg p-4 mb-6" style="background: var(--bg-secondary); border: 1px solid var(--border-color);">
	<div class="flex items-start justify-between gap-4">
		<div class="flex items-start gap-3">
			<KeyRound class="w-5 h-5 mt-0.5 flex-shrink-0" style="color: var(--accent);" />
			<div>
				<h2 class="font-semibold" style="color: var(--text-primary);">{t('localLogin.title')}</h2>
				<p class="text-sm" style="color: var(--text-muted);">
					{#if s.disabled}
						{t('localLogin.stateOff')}
					{:else}
						{t('localLogin.stateOn')}
					{/if}
				</p>
			</div>
		</div>
		{#if s.disabled}
			<button type="button" class="local-login-on btn-ghost px-4 py-2 rounded-lg text-sm" onclick={() => setDisabled(false)} disabled={busy}>
				{t('localLogin.turnBackOn')}
			</button>
		{:else}
			<button type="button" class="local-login-off px-4 py-2 rounded-lg text-sm font-medium" style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);" onclick={() => (confirming = 'off')} disabled={busy}>
				{t('localLogin.turnOff')}
			</button>
		{/if}
	</div>

	{#if !s.disabled && (s.enabledProviderCount === 0 || !s.actingAdminLinked)}
		<p class="local-login-precheck text-xs mt-3" style="color: var(--text-muted);">
			{#if s.enabledProviderCount === 0}
				{t('localLogin.precheckNoProvider')}
			{:else}
				{t('localLogin.precheckNotLinked')}
			{/if}
		</p>
	{/if}

	{#if !s.disabled && s.secretSet}
		<p class="text-xs mt-3" style="color: var(--text-muted);">
			{t('localLogin.keptSecret')}
			<button type="button" class="local-login-rotate-off hover:underline" style="color: var(--accent);" onclick={() => (confirming = 'rotate')}>{t('localLogin.rotateIt')}</button>
		</p>
	{/if}

	{#if s.disabled}
		<div class="local-login-warning mt-4 rounded-lg p-4 border border-amber-500/40 bg-amber-500/10">
			{#if s.needsRepair}
				<p class="local-login-repair text-sm mb-3 text-red-400">
					{t('localLogin.needsRepair')}
				</p>
			{/if}
			<div class="flex items-start gap-2">
				<AlertTriangle class="w-5 h-5 flex-shrink-0 text-amber-500" />
				<div class="text-sm space-y-3" style="color: var(--text-secondary);">
					<p>
						<strong>{t('localLogin.offStrong')}</strong> {t('localLogin.offWarning')}
					</p>
					{#if s.secretSet}
						<div class="flex flex-wrap items-center gap-2">
							<code class="local-login-url text-xs px-2 py-1 rounded break-all" style="background: var(--bg-primary); color: var(--accent);">{revealedUrl ?? masked}</code>
							<button type="button" class="flex items-center gap-1 text-xs hover:underline" style="color: var(--accent);" onclick={show}>
								{#if revealedUrl}<EyeOff class="w-3.5 h-3.5" /> {t('localLogin.hide')}{:else}<Eye class="w-3.5 h-3.5" /> {t('localLogin.show')}{/if}
							</button>
							<button type="button" class="flex items-center gap-1 text-xs hover:underline" style="color: var(--accent);" onclick={copy}>
								<Copy class="w-3.5 h-3.5" /> {t('localLogin.copy')}
							</button>
						</div>
					{/if}
					<p>
						{t('localLogin.saveOutside')}
					</p>
					<p class="flex flex-wrap items-center gap-2">
						<span class="local-login-last-used">{t('localLogin.lastUsed', { when: when(s.lastUsedAt) })}</span>
						<span aria-hidden="true">·</span>
						<button type="button" class="local-login-rotate flex items-center gap-1 hover:underline" style="color: var(--accent);" onclick={() => (confirming = 'rotate')} disabled={busy}>
							<RefreshCw class="w-3.5 h-3.5" /> {t('localLogin.rotateUrl')}
						</button>
					</p>
				</div>
			</div>
		</div>
	{/if}

	<details class="local-login-help mt-3 text-xs" style="color: var(--text-muted);">
		<summary class="cursor-pointer">{t('localLogin.helpTitle')}</summary>
		<ul class="list-disc pl-5 mt-2 space-y-1">
			<li>{t('localLogin.helpSessions')}</li>
			<li>{t('localLogin.helpOpds')}</li>
			<li>{t('localLogin.helpUnlinked')}</li>
			<li>
				{t('localLogin.helpProxyLogs')}
			</li>
			<li>
				{t('localLogin.helpBrowserHistory')}
			</li>
			<li>
				{t('localLogin.helpRateLimit')}
			</li>
		</ul>
	</details>
</section>

{#if confirming === 'off'}
	<ConfirmDialog
		title={t('localLogin.turnOff')}
		confirmLabel={t('localLogin.turnOff')}
		busyLabel={t('localLogin.turningOff')}
		{busy}
		onConfirm={() => setDisabled(true)}
		onCancel={() => (confirming = null)}
	>
		<p>{t('localLogin.confirmOffIntro')}</p>
		{#if s.unlinkedUsers.length > 0}
			<p class="local-login-unlinked">
				{t('localLogin.confirmOffUnlinked')} <strong>{s.unlinkedUsers.map((u) => u.username).join(', ')}</strong>.
			</p>
		{/if}
		{#if s.allowSignup}
			<p class="local-login-signup">
				{t('localLogin.confirmOffSignup')}
			</p>
		{/if}
		<p>{t('localLogin.confirmOffSessions')}</p>
		<p>{t('localLogin.confirmOffUrl')}</p>
	</ConfirmDialog>
{:else if confirming === 'rotate'}
	<ConfirmDialog
		title={t('localLogin.rotateTitle')}
		confirmLabel={t('localLogin.rotateUrl')}
		busyLabel={t('localLogin.rotating')}
		{busy}
		onConfirm={rotate}
		onCancel={() => (confirming = null)}
	>
		<p>
			{t('localLogin.rotateBody')}
		</p>
	</ConfirmDialog>
{/if}
