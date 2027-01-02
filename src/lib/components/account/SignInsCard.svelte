<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { Shield, Check, AlertCircle, Loader2, Unlink, Link } from '@lucide/svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import { t } from '#lib/i18n/index.ts';

	interface OidcLinkView {
		id: number;
		providerId: number;
		providerName: string;
		providerSlug: string;
		providerColor: string | null;
		providerIcon: string | null;
		oidcEmail: string | null;
	}

	interface ProviderView {
		id: number;
		slug: string;
		name: string;
		buttonColor: string | null;
		iconUrl: string | null;
	}

	let {
		oidcLinks,
		availableProviders,
		justLinked,
		alreadyLinked,
		linkingError
	}: {
		oidcLinks: OidcLinkView[];
		availableProviders: ProviderView[];
		justLinked: boolean;
		alreadyLinked: boolean;
		linkingError: string | null;
	} = $props();

	let unlinkingProvider = $state<number | null>(null);

	async function unlinkOidcAccount(providerId: number) {
		if (!confirm(t('accountSettings.confirmUnlink'))) {
			return;
		}

		unlinkingProvider = providerId;

		try {
			const res = await fetch('/api/auth/oidc/unlink', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ providerId })
			});

			if (!res.ok) {
				// The last-link refusal explains itself; anything else keeps the generic text
				const body = res.status === 409 ? await res.json().catch(() => null) : null;
				toasts.error(body?.code === 'last_sso_link' && body.message ? body.message : t('accountSettings.unlinkFailed'));
				return;
			}

			toasts.success(t('accountSettings.accountUnlinked'));
			invalidateAll();
		} catch {
			toasts.error(t('account.errorOccurred'));
		} finally {
			unlinkingProvider = null;
		}
	}
</script>

<section class="card p-6" id="sign-ins">
	<div class="flex items-center gap-2 mb-4">
		<Shield class="w-5 h-5" style="color: var(--accent);" />
		<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('accountSettings.connectedAccounts')}</h2>
	</div>

	{#if justLinked}
		<div class="mb-4 p-3 rounded-lg flex items-center gap-2" style="background: rgba(34, 197, 94, 0.1); color: #22c55e;">
			<Check class="w-4 h-4" />
			<span class="text-sm">{t('accountSettings.linkedSuccess')}</span>
		</div>
	{:else if alreadyLinked}
		<div class="mb-4 p-3 rounded-lg flex items-center gap-2" style="background: rgba(59, 130, 246, 0.1); color: #3b82f6;">
			<Check class="w-4 h-4" />
			<span class="text-sm">{t('accountSettings.alreadyLinked')}</span>
		</div>
	{:else if linkingError}
		<div class="mb-4 p-3 rounded-lg flex items-center gap-2" style="background: rgba(239, 68, 68, 0.1); color: #ef4444;">
			<AlertCircle class="w-4 h-4" />
			<span class="text-sm">{linkingError}</span>
		</div>
	{/if}

	<p class="text-sm mb-4" style="color: var(--text-muted);">
		{t('accountSettings.connectedIntro')}
	</p>

	<div class="space-y-3">
		<!-- Linked Accounts -->
		{#each oidcLinks as link}
			<div class="flex items-center justify-between p-3 rounded-lg" style="background-color: var(--bg-tertiary);">
				<div class="flex items-center gap-3">
					{#if link.providerIcon}
						<img src={link.providerIcon} alt="" class="w-8 h-8 rounded" />
					{:else}
						<div
							class="w-8 h-8 rounded flex items-center justify-center text-white font-bold text-sm"
							style="background: {link.providerColor || 'var(--accent)'};"
						>
							{link.providerName.charAt(0)}
						</div>
					{/if}
					<div>
						<p class="font-medium" style="color: var(--text-primary);">{link.providerName}</p>
						{#if link.oidcEmail}
							<p class="text-xs" style="color: var(--text-muted);">{link.oidcEmail}</p>
						{/if}
					</div>
				</div>
				<div class="flex items-center gap-2">
					<span class="text-xs px-2 py-1 rounded-full" style="background: rgba(34, 197, 94, 0.1); color: #22c55e;">
						{t('accountSettings.linked')}
					</span>
					<button
						type="button"
						class="p-2 rounded-lg hover:bg-red-500/10 transition-colors"
						title={t('accountSettings.unlinkAccount')}
						onclick={() => unlinkOidcAccount(link.providerId)}
						disabled={unlinkingProvider === link.providerId}
					>
						{#if unlinkingProvider === link.providerId}
							<Loader2 class="w-4 h-4 animate-spin" style="color: var(--text-muted);" />
						{:else}
							<Unlink class="w-4 h-4 text-red-400" />
						{/if}
					</button>
				</div>
			</div>
		{/each}

		<!-- Available Providers to Link -->
		{#each availableProviders as provider}
			<a
				href="/auth/oidc/{provider.slug}"
				class="flex items-center justify-between p-3 rounded-lg transition-colors hover:opacity-90"
				style="background-color: var(--bg-tertiary); border: 1px dashed var(--border-color);"
			>
				<div class="flex items-center gap-3">
					{#if provider.iconUrl}
						<img src={provider.iconUrl} alt="" class="w-8 h-8 rounded opacity-50" />
					{:else}
						<div
							class="w-8 h-8 rounded flex items-center justify-center text-white font-bold text-sm opacity-50"
							style="background: {provider.buttonColor || 'var(--accent)'};"
						>
							{provider.name.charAt(0)}
						</div>
					{/if}
					<div>
						<p class="font-medium" style="color: var(--text-primary);">{provider.name}</p>
						<p class="text-xs" style="color: var(--text-muted);">{t('accountSettings.clickToLink')}</p>
					</div>
				</div>
				<Link class="w-4 h-4" style="color: var(--text-muted);" />
			</a>
		{/each}
	</div>
</section>
