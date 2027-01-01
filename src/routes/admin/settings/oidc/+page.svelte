<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import {
		Shield,
		Plus,
		Trash2,
		Edit,
		Save,
		X,
		Loader2,
		Check,
		AlertCircle,
		TestTube,
		ExternalLink,
		Eye,
		EyeOff,
		ChevronLeft
	} from '@lucide/svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import LocalLoginPanel from '#lib/components/admin/LocalLoginPanel.svelte';
	import ConfirmDialog from '#lib/components/admin/ConfirmDialog.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Provider {
		id: number;
		name: string;
		slug: string;
		issuerUrl: string;
		clientId: string;
		clientSecret: string;
		scopes: string | null;
		enabled: boolean | null;
		autoCreateUsers: boolean | null;
		defaultRole: string | null;
		iconUrl: string | null;
		buttonColor: string | null;
		displayOrder: number | null;
		groupsClaim: string | null;
		requiredGroup: string | null;
	}

	interface Preset {
		name: string;
		issuerUrl: string;
		scopes: readonly string[];
		buttonColor: string;
		iconUrl: string;
		note?: string;
	}

	let { data } = $props();

	let providers = $state<Provider[]>(data.providers as Provider[]);
	let presets = $state<Record<string, Preset>>(data.presets as unknown as Record<string, Preset>);

	// Modal state
	let showModal = $state(false);
	let editingProvider = $state<Provider | null>(null);
	let isNew = $state(false);

	// Form state
	let formData = $state({
		name: '',
		slug: '',
		issuerUrl: '',
		clientId: '',
		clientSecret: '',
		scopes: '["openid", "profile", "email"]',
		enabled: true,
		autoCreateUsers: false,
		defaultRole: 'member',
		iconUrl: '',
		buttonColor: '',
		groupsClaim: 'groups',
		requiredGroup: ''
	});

	let saving = $state(false);
	let testing = $state(false);
	let testResult = $state<{ success: boolean; error?: string } | null>(null);
	let showSecret = $state(false);
	let deleting = $state<number | null>(null);

	function openNewModal() {
		isNew = true;
		editingProvider = null;
		formData = {
			name: '',
			slug: '',
			issuerUrl: '',
			clientId: '',
			clientSecret: '',
			scopes: '["openid", "profile", "email"]',
			enabled: true,
			autoCreateUsers: false,
			defaultRole: 'member',
			iconUrl: '',
			buttonColor: '',
			groupsClaim: 'groups',
			requiredGroup: ''
		};
		testResult = null;
		showSecret = false;
		showModal = true;
	}

	function openEditModal(provider: Provider) {
		isNew = false;
		editingProvider = provider;
		formData = {
			name: provider.name,
			slug: provider.slug,
			issuerUrl: provider.issuerUrl,
			clientId: provider.clientId,
			clientSecret: provider.clientSecret,
			scopes: provider.scopes || '["openid", "profile", "email"]',
			enabled: provider.enabled ?? true,
			autoCreateUsers: provider.autoCreateUsers ?? false,
			defaultRole: provider.defaultRole || 'member',
			iconUrl: provider.iconUrl || '',
			buttonColor: provider.buttonColor || '',
			groupsClaim: provider.groupsClaim || 'groups',
			requiredGroup: provider.requiredGroup || ''
		};
		testResult = null;
		showSecret = false;
		showModal = true;
	}

	function closeModal() {
		showModal = false;
		editingProvider = null;
		testResult = null;
	}

	function applyPreset(presetKey: string) {
		const preset = presets[presetKey];
		if (preset) {
			formData.name = preset.name;
			formData.issuerUrl = preset.issuerUrl;
			formData.scopes = JSON.stringify(preset.scopes);
			formData.buttonColor = preset.buttonColor;
			formData.iconUrl = preset.iconUrl;
		}
	}

	async function testConnection() {
		if (!formData.issuerUrl || !formData.clientId || !formData.clientSecret) {
			testResult = { success: false, error: t('adminOidc.fillRequiredFirst') };
			return;
		}

		testing = true;
		testResult = null;

		try {
			const res = await fetch('/api/admin/oidc/test', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					issuerUrl: formData.issuerUrl,
					clientId: formData.clientId,
					clientSecret: formData.clientSecret === '••••••••' && editingProvider
						? undefined // Let server use existing
						: formData.clientSecret
				})
			});

			const data = await res.json();
			testResult = data;
		} catch {
			testResult = { success: false, error: t('adminOidc.testFailed') };
		} finally {
			testing = false;
		}
	}

	// Password sign-in off: a changed required group can shut everyone out, so it gets a confirm first
	let confirmGroup = $state(false);
	function requestSave() {
		const before = (editingProvider?.requiredGroup ?? '').trim();
		const after = formData.requiredGroup.trim();
		if (data.localLogin?.disabled && after !== '' && after !== before) {
			confirmGroup = true;
			return;
		}
		saveProvider();
	}

	async function saveProvider() {
		confirmGroup = false;
		saving = true;

		try {
			const url = isNew
				? '/api/admin/oidc/providers'
				: `/api/admin/oidc/providers/${editingProvider?.id}`;

			const method = isNew ? 'POST' : 'PATCH';

			const res = await fetch(url, {
				method,
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(formData)
			});

			const result = await res.json();

			if (!res.ok) {
				if (result.validationFailed) {
					testResult = { success: false, error: result.error };
				} else {
					toasts.error(result.message || result.error || t('adminOidc.saveFailed'));
				}
				return;
			}

			toasts.success(isNew ? t('adminOidc.created') : t('adminOidc.updated'));
			closeModal();
			await invalidateAll();
			providers = (await (await fetch('/api/admin/oidc/providers')).json()).providers;
		} catch {
			toasts.error(t('adminOidc.errorOccurred'));
		} finally {
			saving = false;
		}
	}

	async function deleteProvider(id: number) {
		if (!confirm(t('adminOidc.deleteConfirm'))) {
			return;
		}

		deleting = id;

		try {
			const res = await fetch(`/api/admin/oidc/providers/${id}`, {
				method: 'DELETE'
			});

			if (!res.ok) {
				const body = res.status === 409 ? await res.json().catch(() => null) : null;
				toasts.error(body?.message || t('adminOidc.deleteFailed'));
				return;
			}

			toasts.success(t('adminOidc.deleted'));
			providers = providers.filter((p) => p.id !== id);
		} catch {
			toasts.error(t('adminOidc.errorOccurred'));
		} finally {
			deleting = null;
		}
	}

	async function toggleEnabled(provider: Provider) {
		try {
			const res = await fetch(`/api/admin/oidc/providers/${provider.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ enabled: !provider.enabled })
			});

			if (!res.ok) {
				const body = res.status === 409 ? await res.json().catch(() => null) : null;
				toasts.error(body?.message || t('adminOidc.updateFailed'));
				return;
			}

			provider.enabled = !provider.enabled;
			providers = [...providers];
		} catch {
			toasts.error(t('adminOidc.errorOccurred'));
		}
	}
</script>

<svelte:head>
	<title>{t('adminOidc.pageTitle')}</title>
</svelte:head>

<div class="max-w-4xl mx-auto px-4 py-8">
	<!-- Back link -->
	<a href="/admin/settings" class="flex items-center gap-2 text-sm mb-6 hover:underline" style="color: var(--text-muted);">
		<ChevronLeft class="w-4 h-4" />
		{t('adminOidc.backToSettings')}
	</a>

	<div class="flex items-center justify-between mb-8">
		<div class="flex items-center gap-3">
			<div class="w-10 h-10 rounded-lg flex items-center justify-center" style="background: var(--bg-tertiary);">
				<Shield class="w-5 h-5" style="color: var(--accent);" />
			</div>
			<div>
				<h1 class="text-2xl font-bold" style="color: var(--text-primary);">{t('adminOidc.title')}</h1>
				<p class="text-sm" style="color: var(--text-muted);">{t('adminOidc.subtitle')}</p>
			</div>
		</div>

		<button
			type="button"
			class="flex items-center gap-2 px-4 py-2 rounded-lg font-medium"
			style="background: var(--accent); color: white;"
			onclick={openNewModal}
		>
			<Plus class="w-4 h-4" />
			{t('adminOidc.addProvider')}
		</button>
	</div>

	<!-- Info Box -->
	<div class="rounded-lg p-4 mb-6" style="background: var(--bg-tertiary); border: 1px solid var(--border-color);">
		<p class="text-sm" style="color: var(--text-secondary);">
			{t('adminOidc.intro')}
			{#if data.localLogin?.disabled}
				{t('adminOidc.introLocalOff')}
			{:else}
				{t('adminOidc.introLocalOn')}
			{/if}
		</p>
	</div>

	{#if data.localLogin}
		<LocalLoginPanel state={data.localLogin} origin={data.localLoginOrigin} />
	{/if}

	<!-- Setup Instructions -->
	<details class="rounded-lg mb-6" style="background: var(--bg-secondary); border: 1px solid var(--border-color);">
		<summary class="cursor-pointer p-4 flex items-center gap-2 font-medium" style="color: var(--text-primary);">
			<AlertCircle class="w-5 h-5" style="color: var(--accent);" />
			{t('adminOidc.setupInstructions')}
		</summary>

		<div class="px-4 pb-4 space-y-4">
			<!-- Redirect URI Info -->
			<div class="p-3 rounded-lg" style="background: var(--bg-tertiary);">
				<p class="text-sm font-medium mb-2" style="color: var(--text-primary);">{t('adminOidc.redirectUri')}</p>
				<p class="text-xs mb-2" style="color: var(--text-muted);">{t('adminOidc.redirectUriHelp')}</p>
				<code class="block text-xs px-3 py-2 rounded select-all" style="background: var(--bg-primary); color: var(--accent);">
					{typeof window !== 'undefined' ? window.location.origin : 'https://your-bookshelf-url'}/auth/oidc/callback
				</code>
			</div>

			<!-- Provider Guides -->
			<div class="space-y-3">
				<p class="text-sm font-medium" style="color: var(--text-primary);">{t('adminOidc.setupGuides')}</p>

				<!-- Authentik -->
				<div class="p-3 rounded-lg" style="background: var(--bg-tertiary);">
					<div class="flex items-center justify-between mb-2">
						<span class="font-medium text-sm" style="color: var(--text-primary);">Authentik</span>
						<a
							href="https://docs.goauthentik.io/docs/applications"
							target="_blank"
							rel="noopener noreferrer"
							class="text-xs flex items-center gap-1 hover:underline"
							style="color: var(--accent);"
						>
							{t('adminOidc.documentation')} <ExternalLink class="w-3 h-3" />
						</a>
					</div>
					<ol class="text-xs space-y-1 list-decimal list-inside" style="color: var(--text-muted);">
						<li>{t('adminOidc.goTo')} <strong>Applications → Providers</strong>{t('adminOidc.authentikStep1Middle')} <strong>OAuth2/OpenID Provider</strong></li>
						<li>{t('adminOidc.authentikStep2')}</li>
						<li>{t('adminOidc.goTo')} <strong>Applications → Applications</strong>{t('adminOidc.authentikStep3After')}</li>
						<li>{t('adminOidc.authentikStep4Before')} <strong>Client ID</strong>{t('adminOidc.authentikStep4Middle')} <strong>Client Secret</strong>{t('adminOidc.authentikStep4After')}</li>
						<li>{t('adminOidc.issuerFormat')} <code style="color: var(--accent);">https://authentik.example.com/application/o/your-app-slug/</code></li>
					</ol>
				</div>

				<!-- Keycloak -->
				<div class="p-3 rounded-lg" style="background: var(--bg-tertiary);">
					<div class="flex items-center justify-between mb-2">
						<span class="font-medium text-sm" style="color: var(--text-primary);">Keycloak</span>
						<a
							href="https://www.keycloak.org/docs/latest/server_admin/#_oidc_clients"
							target="_blank"
							rel="noopener noreferrer"
							class="text-xs flex items-center gap-1 hover:underline"
							style="color: var(--accent);"
						>
							{t('adminOidc.documentation')} <ExternalLink class="w-3 h-3" />
						</a>
					</div>
					<ol class="text-xs space-y-1 list-decimal list-inside" style="color: var(--text-muted);">
						<li>{t('adminOidc.goTo')} <strong>Clients</strong>{t('adminOidc.keycloakStep1Middle')} <strong>Create client</strong></li>
						<li>{t('adminOidc.keycloakStep2Before')} <strong>OpenID Connect</strong></li>
						<li>{t('adminOidc.keycloakStep3Before')} <strong>Client authentication</strong>{t('adminOidc.keycloakStep3After')}</li>
						<li>{t('adminOidc.addRedirectUriTo')} <strong>Valid redirect URIs</strong></li>
						<li>{t('adminOidc.issuerFormat')} <code style="color: var(--accent);">https://keycloak.example.com/realms/your-realm</code></li>
					</ol>
				</div>

				<!-- Google -->
				<div class="p-3 rounded-lg" style="background: var(--bg-tertiary);">
					<div class="flex items-center justify-between mb-2">
						<span class="font-medium text-sm" style="color: var(--text-primary);">Google</span>
						<a
							href="https://developers.google.com/identity/openid-connect/openid-connect"
							target="_blank"
							rel="noopener noreferrer"
							class="text-xs flex items-center gap-1 hover:underline"
							style="color: var(--accent);"
						>
							{t('adminOidc.documentation')} <ExternalLink class="w-3 h-3" />
						</a>
					</div>
					<ol class="text-xs space-y-1 list-decimal list-inside" style="color: var(--text-muted);">
						<li>{t('adminOidc.goTo')} <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer" class="hover:underline" style="color: var(--accent);">Google Cloud Console</a></li>
						<li>{t('adminOidc.googleStep2Before')} <strong>OAuth 2.0 Client ID</strong>{t('adminOidc.googleStep2After')}</li>
						<li>{t('adminOidc.addRedirectUriTo')} <strong>Authorized redirect URIs</strong></li>
						<li>Issuer URL: <code style="color: var(--accent);">https://accounts.google.com</code></li>
					</ol>
				</div>

				<!-- GitHub -->
				<div class="p-3 rounded-lg" style="background: var(--bg-tertiary);">
					<div class="flex items-center justify-between mb-2">
						<span class="font-medium text-sm" style="color: var(--text-primary);">GitHub</span>
						<a
							href="https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app"
							target="_blank"
							rel="noopener noreferrer"
							class="text-xs flex items-center gap-1 hover:underline"
							style="color: var(--accent);"
						>
							{t('adminOidc.documentation')} <ExternalLink class="w-3 h-3" />
						</a>
					</div>
					<ol class="text-xs space-y-1 list-decimal list-inside" style="color: var(--text-muted);">
						<li>{t('adminOidc.goTo')} <a href="https://github.com/settings/developers" target="_blank" rel="noopener noreferrer" class="hover:underline" style="color: var(--accent);">GitHub Developer Settings</a></li>
						<li>{t('adminOidc.githubStep2Before')} <strong>New OAuth App</strong></li>
						<li>{t('adminOidc.githubStep3')}</li>
						<li>{t('adminOidc.githubStep4Before')} <code style="color: var(--accent);">https://github.com</code></li>
					</ol>
				</div>
			</div>

			<!-- Troubleshooting -->
			<div class="p-3 rounded-lg" style="background: var(--bg-tertiary);">
				<p class="text-sm font-medium mb-2" style="color: var(--text-primary);">{t('adminOidc.troubleshooting')}</p>
				<ul class="text-xs space-y-1" style="color: var(--text-muted);">
					<li>• <strong>{t('adminOidc.troubleRedirectTitle')}</strong> {t('adminOidc.troubleRedirectText')}</li>
					<li>• <strong>{t('adminOidc.troubleIssuerTitle')}</strong> {t('adminOidc.troubleIssuerBefore')} <code>.well-known/openid-configuration</code></li>
					<li>• <strong>{t('adminOidc.troubleConnectionTitle')}</strong> {t('adminOidc.troubleConnectionText')}</li>
					<li>• <strong>{t('adminOidc.troubleClaimsTitle')}</strong> {t('adminOidc.troubleClaimsBefore')} <code>email</code>{t('adminOidc.troubleClaimsMiddle')} <code>name</code>{t('adminOidc.troubleClaimsAfter')}</li>
				</ul>
			</div>
		</div>
	</details>

	<!-- Providers List -->
	{#if providers.length === 0}
		<div class="text-center py-12 rounded-lg" style="background: var(--bg-secondary);">
			<Shield class="w-12 h-12 mx-auto mb-4" style="color: var(--text-muted);" />
			<h3 class="text-lg font-medium mb-2" style="color: var(--text-primary);">{t('adminOidc.noProviders')}</h3>
			<p class="text-sm mb-4" style="color: var(--text-muted);">{t('adminOidc.noProvidersHint')}</p>
			<button
				type="button"
				class="inline-flex items-center gap-2 px-4 py-2 rounded-lg font-medium"
				style="background: var(--accent); color: white;"
				onclick={openNewModal}
			>
				<Plus class="w-4 h-4" />
				{t('adminOidc.addProvider')}
			</button>
		</div>
	{:else}
		<div class="space-y-4">
			{#each providers as provider}
				<div class="rounded-lg p-4" style="background: var(--bg-secondary); border: 1px solid var(--border-color);">
					<div class="flex items-center justify-between">
						<div class="flex items-center gap-4">
							{#if provider.iconUrl}
								<img src={provider.iconUrl} alt="" class="w-10 h-10 rounded" />
							{:else}
								<div
									class="w-10 h-10 rounded flex items-center justify-center text-white font-bold"
									style="background: {provider.buttonColor || 'var(--accent)'};"
								>
									{provider.name.charAt(0)}
								</div>
							{/if}

							<div>
								<div class="flex items-center gap-2">
									<h3 class="font-medium" style="color: var(--text-primary);">{provider.name}</h3>
									{#if provider.enabled}
										<span class="text-xs px-2 py-0.5 rounded-full bg-green-500/10 text-green-400">
											{t('adminOidc.enabled')}
										</span>
									{:else}
										<span class="text-xs px-2 py-0.5 rounded-full bg-gray-500/10 text-gray-400">
											{t('adminOidc.disabled')}
										</span>
									{/if}
									{#if provider.requiredGroup?.trim()}
										<span class="group-pill text-xs px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400">
											{t('adminOidc.groupPill', { group: provider.requiredGroup })}
										</span>
									{/if}
								</div>
								<p class="text-sm" style="color: var(--text-muted);">{provider.issuerUrl}</p>
							</div>
						</div>

						<div class="flex items-center gap-2">
							<button
								type="button"
								class="p-2 rounded-lg hover:bg-black/10"
								title={provider.enabled ? t('adminOidc.disable') : t('adminOidc.enable')}
								onclick={() => toggleEnabled(provider)}
							>
								{#if provider.enabled}
									<Check class="w-4 h-4 text-green-400" />
								{:else}
									<X class="w-4 h-4" style="color: var(--text-muted);" />
								{/if}
							</button>

							<button
								type="button"
								class="p-2 rounded-lg hover:bg-black/10"
								title={t('common.edit')}
								onclick={() => openEditModal(provider)}
							>
								<Edit class="w-4 h-4" style="color: var(--text-muted);" />
							</button>

							<button
								type="button"
								class="p-2 rounded-lg hover:bg-red-500/10"
								title={t('common.delete')}
								onclick={() => deleteProvider(provider.id)}
								disabled={deleting === provider.id}
							>
								{#if deleting === provider.id}
									<Loader2 class="w-4 h-4 animate-spin" style="color: var(--text-muted);" />
								{:else}
									<Trash2 class="w-4 h-4 text-red-400" />
								{/if}
							</button>
						</div>
					</div>
				</div>
			{/each}
		</div>
	{/if}
</div>

<!-- Modal -->
{#if showModal}
	<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
		<!-- Backdrop -->
		<div
			class="absolute inset-0 bg-black/50"
			onclick={closeModal}
			onkeydown={(e) => e.key === 'Escape' && closeModal()}
			role="button"
			tabindex="-1"
		></div>

		<!-- Modal Content -->
		<div class="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl shadow-xl" style="background: var(--bg-secondary);">
			<div class="sticky top-0 flex items-center justify-between p-4 border-b" style="background: var(--bg-secondary); border-color: var(--border-color);">
				<h2 class="text-lg font-semibold" style="color: var(--text-primary);">
					{isNew ? t('adminOidc.addOidcProvider') : t('adminOidc.editProvider')}
				</h2>
				<button type="button" class="p-2 rounded-lg hover:bg-black/10" onclick={closeModal}>
					<X class="w-5 h-5" style="color: var(--text-muted);" />
				</button>
			</div>

			<form onsubmit={(e) => { e.preventDefault(); requestSave(); }} class="p-6 space-y-6">
				<!-- Presets -->
				{#if isNew}
					<div>
						<span class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">
							{t('adminOidc.quickSetup')}
						</span>
						<div class="flex flex-wrap gap-2">
							{#each Object.entries(presets) as [key, preset]}
								<button
									type="button"
									class="px-3 py-1.5 text-sm rounded-lg border transition-colors"
									style="background: var(--bg-tertiary); border-color: var(--border-color); color: var(--text-secondary);"
									onclick={() => applyPreset(key)}
								>
									{preset.name}
								</button>
							{/each}
						</div>
					</div>
				{/if}

				<!-- Name -->
				<div>
					<label for="name" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">
						{t('adminOidc.displayName')}
					</label>
					<input
						id="name"
						type="text"
						bind:value={formData.name}
						required
						placeholder={t('adminOidc.displayNamePlaceholder')}
						class="w-full px-3 py-2 rounded-lg"
						style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: var(--text-primary);"
					/>
				</div>

				<!-- Issuer URL -->
				<div>
					<label for="issuerUrl" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">
						Issuer URL *
					</label>
					<input
						id="issuerUrl"
						type="url"
						bind:value={formData.issuerUrl}
						required
						placeholder="https://accounts.google.com"
						class="w-full px-3 py-2 rounded-lg"
						style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: var(--text-primary);"
					/>
					<p class="text-xs mt-1" style="color: var(--text-muted);">
						{t('adminOidc.issuerUrlHelp')}
					</p>
				</div>

				<!-- Client ID & Secret -->
				<div class="grid grid-cols-2 gap-4">
					<div>
						<label for="clientId" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">
							Client ID *
						</label>
						<input
							id="clientId"
							type="text"
							bind:value={formData.clientId}
							required
							class="w-full px-3 py-2 rounded-lg"
							style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: var(--text-primary);"
						/>
					</div>

					<div>
						<label for="clientSecret" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">
							Client Secret *
						</label>
						<div class="relative">
							<input
								id="clientSecret"
								type={showSecret ? 'text' : 'password'}
								bind:value={formData.clientSecret}
								required
								class="w-full px-3 py-2 pr-10 rounded-lg"
								style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: var(--text-primary);"
							/>
							<button
								type="button"
								class="absolute right-2 top-1/2 -translate-y-1/2"
								onclick={() => showSecret = !showSecret}
							>
								{#if showSecret}
									<EyeOff class="w-4 h-4" style="color: var(--text-muted);" />
								{:else}
									<Eye class="w-4 h-4" style="color: var(--text-muted);" />
								{/if}
							</button>
						</div>
					</div>
				</div>

				<!-- Test Connection -->
				<div class="flex items-center gap-4">
					<button
						type="button"
						class="flex items-center gap-2 px-4 py-2 rounded-lg"
						style="background: var(--bg-tertiary); color: var(--text-secondary);"
						onclick={testConnection}
						disabled={testing}
					>
						{#if testing}
							<Loader2 class="w-4 h-4 animate-spin" />
						{:else}
							<TestTube class="w-4 h-4" />
						{/if}
						{t('adminOidc.testConnection')}
					</button>

					{#if testResult}
						<span class="text-sm" style="color: {testResult.success ? '#22c55e' : '#ef4444'};">
							{testResult.success ? t('adminOidc.connectionSuccessful') : testResult.error}
						</span>
					{/if}
				</div>

				<!-- Advanced Settings -->
				<details class="group">
					<summary class="cursor-pointer text-sm font-medium" style="color: var(--text-secondary);">
						{t('adminOidc.advancedSettings')}
					</summary>

					<div class="mt-4 space-y-4 pl-4 border-l-2" style="border-color: var(--border-color);">
						<!-- Scopes -->
						<div>
							<label for="scopes" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">
								{t('adminOidc.scopes')}
							</label>
							<input
								id="scopes"
								type="text"
								bind:value={formData.scopes}
								placeholder='["openid", "profile", "email"]'
								class="w-full px-3 py-2 rounded-lg font-mono text-sm"
								style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: var(--text-primary);"
							/>
						</div>

						<!-- Default Role -->
						<div>
							<label for="defaultRole" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">
								{t('adminOidc.defaultRole')}
							</label>
							<select
								id="defaultRole"
								bind:value={formData.defaultRole}
								class="w-full px-3 py-2 rounded-lg"
								style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: var(--text-primary);"
							>
								<option value="member">{t('adminOidc.roleMember')}</option>
								<option value="viewer">{t('adminOidc.roleViewer')}</option>
								<option value="librarian">{t('adminOidc.roleLibrarian')}</option>
								<option value="admin">{t('adminOidc.roleAdmin')}</option>
							</select>
							<p class="text-xs mt-1" style="color: var(--text-muted);">{t('adminOidc.defaultRoleHelp')}</p>
						</div>

						<!-- Button Color -->
						<div class="grid grid-cols-2 gap-4">
							<div>
								<label for="buttonColor" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">
									{t('adminOidc.buttonColor')}
								</label>
								<div class="flex gap-2">
									<input
										id="buttonColor"
										type="text"
										bind:value={formData.buttonColor}
										placeholder="#4285f4"
										class="flex-1 px-3 py-2 rounded-lg"
										style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: var(--text-primary);"
									/>
									<input
										type="color"
										bind:value={formData.buttonColor}
										class="w-10 h-10 rounded cursor-pointer"
									/>
								</div>
							</div>

							<div>
								<label for="iconUrl" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">
									{t('adminOidc.iconUrl')}
								</label>
								<input
									id="iconUrl"
									type="url"
									bind:value={formData.iconUrl}
									placeholder="/icons/provider.svg"
									class="w-full px-3 py-2 rounded-lg"
									style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: var(--text-primary);"
								/>
							</div>
						</div>

						<!-- Auto Create Users -->
						<label class="flex items-center gap-3 p-3 rounded-lg cursor-pointer" style="background: var(--bg-tertiary);">
							<input
								type="checkbox"
								bind:checked={formData.autoCreateUsers}
								class="w-4 h-4 rounded"
							/>
							<div>
								<p class="font-medium" style="color: var(--text-primary);">{t('adminOidc.autoCreate')}</p>
								<p class="text-xs" style="color: var(--text-muted);">
									{t('adminOidc.autoCreateHelp')}
								</p>
							</div>
						</label>

						<!-- Access (group gate) -->
						<div class="space-y-4">
							<p class="text-sm font-medium" style="color: var(--text-secondary);">{t('adminOidc.access')}</p>
							<div>
								<label for="requiredGroup" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">
									{t('adminOidc.requiredGroup')}
								</label>
								<input
									id="requiredGroup"
									type="text"
									bind:value={formData.requiredGroup}
									placeholder="bookshelf-users"
									maxlength="200"
									class="w-full px-3 py-2 rounded-lg"
									style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: var(--text-primary);"
								/>
								<p class="text-xs mt-1" style="color: var(--text-muted);">
									{t('adminOidc.requiredGroupHelp')}
								</p>
								<p class="text-xs mt-1" style="color: var(--text-muted);">
									{t('adminOidc.requiredGroupRemoval')}
								</p>
								{#if formData.requiredGroup.trim()}
									<p class="group-lockout-note text-xs mt-2 p-2 rounded" style="background: rgba(245, 158, 11, 0.1); color: #f59e0b;">
										{t('adminOidc.requiredGroupLockout')}
									</p>
								{/if}
							</div>
							<div>
								<label for="groupsClaim" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">
									{t('adminOidc.groupsClaim')}
								</label>
								<input
									id="groupsClaim"
									type="text"
									bind:value={formData.groupsClaim}
									placeholder="groups"
									maxlength="200"
									class="w-full px-3 py-2 rounded-lg font-mono text-sm"
									style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: var(--text-primary);"
								/>
								<p class="text-xs mt-1" style="color: var(--text-muted);">
									{t('adminOidc.groupsClaimHelpBefore')} <code>realm_access.roles</code>).
								</p>
							</div>
						</div>
					</div>
				</details>

				<!-- Actions -->
				<div class="flex justify-end gap-3 pt-4 border-t" style="border-color: var(--border-color);">
					<button
						type="button"
						class="px-4 py-2 rounded-lg"
						style="background: var(--bg-tertiary); color: var(--text-secondary);"
						onclick={closeModal}
					>
						{t('common.cancel')}
					</button>
					<button
						type="submit"
						class="flex items-center gap-2 px-4 py-2 rounded-lg font-medium"
						style="background: var(--accent); color: white;"
						disabled={saving}
					>
						{#if saving}
							<Loader2 class="w-4 h-4 animate-spin" />
							{t('common.saving')}
						{:else}
							<Save class="w-4 h-4" />
							{isNew ? t('adminOidc.createProvider') : t('adminOidc.saveChanges')}
						{/if}
					</button>
				</div>
			</form>
		</div>
	</div>
{/if}

{#if confirmGroup}
	<ConfirmDialog
		title={t('adminOidc.confirmGroupTitle')}
		confirmLabel={t('adminOidc.confirmGroupSave')}
		onConfirm={saveProvider}
		onCancel={() => (confirmGroup = false)}
	>
		<p class="group-confirm-text">
			{t('adminOidc.confirmGroupBefore')} <strong>{formData.requiredGroup.trim()}</strong>{t('adminOidc.confirmGroupAfter', { provider: formData.name || t('adminOidc.thisProvider') })}
		</p>
	</ConfirmDialog>
{/if}
