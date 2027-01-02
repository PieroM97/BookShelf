<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { Loader2, Users, UserPlus, Trash2, Eye, Edit, KeyRound } from '@lucide/svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import { t } from '#lib/i18n/index.ts';
	import type { getLibraryShares, getSharedLibraries, getShareableUsers } from '#lib/server/services/libraryShareService.ts';

	let {
		librarySharing
	}: {
		librarySharing: {
			myShares: Awaited<ReturnType<typeof getLibraryShares>>;
			sharedWithMe: Awaited<ReturnType<typeof getSharedLibraries>>;
			shareableUsers: Awaited<ReturnType<typeof getShareableUsers>>;
		};
	} = $props();

	// Library sharing state
	let showShareModal = $state(false);
	let selectedUserId = $state<number | null>(null);
	let selectedPermission = $state<'read' | 'read_write' | 'full'>('read');
	let sharingInProgress = $state(false);
	let removingShareId = $state<number | null>(null);

	const permissionLabels: Record<string, { label: string; description: string; icon: typeof Eye }> = $derived({
		read: { label: t('accountSettings.permRead'), description: t('accountSettings.permReadDesc'), icon: Eye },
		read_write: { label: t('accountSettings.permReadWrite'), description: t('accountSettings.permReadWriteDesc'), icon: Edit },
		full: { label: t('accountSettings.permFull'), description: t('accountSettings.permFullDesc'), icon: KeyRound }
	});

	async function shareLibrary() {
		if (!selectedUserId) {
			toasts.error(t('accountSettings.selectUserError'));
			return;
		}

		sharingInProgress = true;
		try {
			const res = await fetch('/api/library/shares', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ userId: selectedUserId, permission: selectedPermission })
			});

			if (res.ok) {
				toasts.success(t('accountSettings.libraryShared'));
				showShareModal = false;
				selectedUserId = null;
				selectedPermission = 'read';
				invalidateAll();
			} else {
				const result = await res.json();
				toasts.error(result.message || t('accountSettings.shareFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		} finally {
			sharingInProgress = false;
		}
	}

	async function removeLibraryShare(userId: number) {
		if (!confirm(t('accountSettings.confirmStopSharing'))) {
			return;
		}

		removingShareId = userId;
		try {
			const res = await fetch(`/api/library/shares?userId=${userId}`, {
				method: 'DELETE'
			});

			if (res.ok) {
				toasts.success(t('accountSettings.shareRemoved'));
				invalidateAll();
			} else {
				toasts.error(t('accountSettings.shareRemoveFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		} finally {
			removingShareId = null;
		}
	}

	async function updateSharePermission(userId: number, permission: string) {
		try {
			const res = await fetch('/api/library/shares', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ userId, permission })
			});

			if (res.ok) {
				toasts.success(t('accountSettings.permissionUpdated'));
				invalidateAll();
			} else {
				toasts.error(t('accountSettings.permissionUpdateFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		}
	}
</script>

<section class="card p-6" id="library">
	<div class="flex items-center justify-between mb-4">
		<div class="flex items-center gap-2">
			<Users class="w-5 h-5" style="color: var(--accent);" />
			<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('accountSettings.librarySharing')}</h2>
		</div>
		{#if librarySharing?.shareableUsers?.length > 0}
			<button
				type="button"
				class="btn-primary flex items-center gap-2 text-sm"
				onclick={() => showShareModal = true}
			>
				<UserPlus class="w-4 h-4" />
				{t('accountSettings.shareLibrary')}
			</button>
		{/if}
	</div>

	<p class="text-sm mb-4" style="color: var(--text-muted);">
		{t('accountSettings.sharingIntro')}
	</p>

	<!-- My Shares (Who I'm sharing with) -->
	{#if librarySharing?.myShares?.length > 0}
		<div class="mb-6">
			<h3 class="text-sm font-medium mb-3" style="color: var(--text-secondary);">
				{t('accountSettings.peopleWithAccess')}
			</h3>
			<div class="space-y-2">
				{#each librarySharing.myShares as share}
					<div class="flex items-center justify-between p-3 rounded-lg" style="background-color: var(--bg-tertiary);">
						<div class="flex items-center gap-3">
							<div
								class="w-10 h-10 rounded-full flex items-center justify-center text-white font-bold"
								style="background: var(--accent);"
							>
								{(share.sharedWithName || share.sharedWithEmail || '?').charAt(0).toUpperCase()}
							</div>
							<div>
								<p class="font-medium" style="color: var(--text-primary);">
									{share.sharedWithName || share.sharedWithEmail}
								</p>
								{#if share.sharedWithName && share.sharedWithEmail}
									<p class="text-xs" style="color: var(--text-muted);">{share.sharedWithEmail}</p>
								{/if}
							</div>
						</div>
						<div class="flex items-center gap-3">
							<select
								class="form-input text-sm"
								value={share.permission}
								onchange={(e) => updateSharePermission(share.sharedWithId, (e.target as HTMLSelectElement).value)}
							>
								<option value="read">{t('accountSettings.permRead')}</option>
								<option value="read_write">{t('accountSettings.permReadWrite')}</option>
								<option value="full">{t('accountSettings.permFull')}</option>
							</select>
							<button
								type="button"
								class="p-2 rounded-lg hover:bg-red-500/10 transition-colors"
								title={t('accountSettings.removeAccess')}
								onclick={() => removeLibraryShare(share.sharedWithId)}
								disabled={removingShareId === share.sharedWithId}
							>
								{#if removingShareId === share.sharedWithId}
									<Loader2 class="w-4 h-4 animate-spin" style="color: var(--text-muted);" />
								{:else}
									<Trash2 class="w-4 h-4 text-red-400" />
								{/if}
							</button>
						</div>
					</div>
				{/each}
			</div>
		</div>
	{/if}

	<!-- Libraries Shared With Me -->
	{#if librarySharing?.sharedWithMe?.length > 0}
		<div>
			<h3 class="text-sm font-medium mb-3" style="color: var(--text-secondary);">
				{t('accountSettings.sharedWithYou')}
			</h3>
			<div class="space-y-2">
				{#each librarySharing.sharedWithMe as share}
					{@const perm = permissionLabels[share.permission] || permissionLabels.read}
					{@const PermIcon = perm.icon}
					<div class="flex items-center justify-between p-3 rounded-lg" style="background-color: var(--bg-tertiary);">
						<div class="flex items-center gap-3">
							<div
								class="w-10 h-10 rounded-full flex items-center justify-center text-white font-bold"
								style="background: #6366f1;"
							>
								{(share.ownerName || share.ownerEmail || '?').charAt(0).toUpperCase()}
							</div>
							<div>
								<p class="font-medium" style="color: var(--text-primary);">
									{t('accountSettings.ownerLibrary', { name: share.ownerName || share.ownerEmail || '' })}
								</p>
								{#if share.ownerName && share.ownerEmail}
									<p class="text-xs" style="color: var(--text-muted);">{share.ownerEmail}</p>
								{/if}
							</div>
						</div>
						<div class="flex items-center gap-2">
							<span class="flex items-center gap-1 text-xs px-2 py-1 rounded-full" style="background: var(--bg-secondary); color: var(--text-secondary);">
								<PermIcon class="w-3 h-3" />
								{perm.label}
							</span>
						</div>
					</div>
				{/each}
			</div>
		</div>
	{/if}

	<!-- Empty State -->
	{#if (!librarySharing?.myShares || librarySharing.myShares.length === 0) && (!librarySharing?.sharedWithMe || librarySharing.sharedWithMe.length === 0)}
		<div class="text-center py-8" style="color: var(--text-muted);">
			<Users class="w-12 h-12 mx-auto mb-3 opacity-30" />
			<p class="font-medium">{t('accountSettings.noShared')}</p>
			<p class="text-sm mt-1">{t('accountSettings.noSharedText')}</p>
		</div>
	{/if}
</section>

<!-- Share Library Modal -->
{#if showShareModal}
	<div class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
		<div class="bg-white dark:bg-gray-800 rounded-xl shadow-2xl w-full max-w-md" style="background-color: var(--bg-secondary);">
			<div class="flex items-center justify-between px-6 py-4 border-b" style="border-color: var(--border-color);">
				<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('accountSettings.shareYourLibrary')}</h2>
				<button aria-label={t('common.close')}
					type="button"
					class="p-2 rounded-lg transition-colors hover:bg-gray-100 dark:hover:bg-gray-700"
					onclick={() => showShareModal = false}
				>
					<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
					</svg>
				</button>
			</div>

			<div class="p-6 space-y-4">
				<!-- User Selection -->
				<div>
					<label for="us-share-user" class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">
						{t('accountSettings.shareWith')}
					</label>
					<select id="us-share-user" class="form-input w-full" bind:value={selectedUserId}>
						<option value={null}>{t('accountSettings.selectUser')}</option>
						{#each librarySharing?.shareableUsers || [] as user}
							<option value={user.id}>{user.username} ({user.email})</option>
						{/each}
					</select>
				</div>

				<!-- Permission Level -->
				<div>
					<span class="block text-sm font-medium mb-2" style="color: var(--text-secondary);">
						{t('accountSettings.permissionLevel')}
					</span>
					<div class="space-y-2">
						{#each Object.entries(permissionLabels) as [value, { label, description, icon: PermIcon }]}
							<label
								class="flex items-center gap-3 p-3 rounded-lg cursor-pointer border transition-all"
								style="background-color: {selectedPermission === value ? 'var(--accent)' : 'var(--bg-tertiary)'};
								       border-color: {selectedPermission === value ? 'var(--accent)' : 'var(--border-color)'};
								       color: {selectedPermission === value ? 'white' : 'var(--text-primary)'};"
							>
								<input
									type="radio"
									name="permission"
									{value}
									bind:group={selectedPermission}
									class="sr-only"
								/>
								<PermIcon class="w-5 h-5" />
								<div>
									<p class="font-medium">{label}</p>
									<p class="text-xs opacity-75">{description}</p>
								</div>
							</label>
						{/each}
					</div>
				</div>
			</div>

			<div class="flex justify-end gap-3 px-6 py-4 border-t" style="border-color: var(--border-color);">
				<button
					type="button"
					class="btn-ghost"
					onclick={() => showShareModal = false}
				>
					{t('common.cancel')}
				</button>
				<button
					type="button"
					class="btn-primary flex items-center gap-2"
					onclick={shareLibrary}
					disabled={sharingInProgress || !selectedUserId}
				>
					{#if sharingInProgress}
						<Loader2 class="w-4 h-4 animate-spin" />
					{:else}
						<UserPlus class="w-4 h-4" />
					{/if}
					{t('accountSettings.shareLibrary')}
				</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.form-input {
		padding: 0.5rem 0.75rem;
		border-radius: 0.5rem;
		background-color: var(--bg-tertiary);
		border: 1px solid var(--border-color);
		color: var(--text-primary);
		font-size: 0.875rem;
	}

	.form-input:focus {
		outline: none;
		border-color: var(--accent);
	}
</style>
