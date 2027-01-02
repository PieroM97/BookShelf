<script lang="ts">
	import { Save, Loader2, Link, Unlink, Trash2, Edit, Tablet, Copy, Clock, Info, BookOpen as BookIcon } from '@lucide/svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import { t, tp } from '#lib/i18n/index.ts';
	import { formatRelativeTime, copyToClipboard } from '#lib/components/account/deviceSync.ts';

	// KOReader sync state
	let koreaderLoading = $state(true);
	let koreaderSaving = $state(false);
	let koreaderSettings = $state<{
		configured: boolean;
		username: string | null;
		syncEnabled: boolean;
		progressEntries: number;
		recentActivity: Array<{
			id: number;
			documentHash: string;
			percentage: number | null;
			device: string | null;
			timestamp: number | null;
			updatedAt: string | null;
			bookId: number | null;
			bookTitle: string | null;
		}>;
	} | null>(null);
	let koreaderUsername = $state('');
	let koreaderPassword = $state('');
	let linkingProgressId = $state<number | null>(null);
	let showLinkModal = $state(false);
	let linkSearchQuery = $state('');
	let linkSearchResults = $state<Array<{ id: number; title: string; author?: string }>>([]);
	let linkSearching = $state(false);
	let deletingProgressId = $state<number | null>(null);

	// Load KOReader settings
	async function loadKoreaderSettings() {
		try {
			const res = await fetch('/api/koreader/settings');
			if (res.ok) {
				koreaderSettings = await res.json();
				if (koreaderSettings?.username) {
					koreaderUsername = koreaderSettings.username;
				}
				koreaderPassword = '';
			}
		} catch {
			// Failed to load
		} finally {
			koreaderLoading = false;
		}
	}

	// Save KOReader credentials
	async function saveKoreaderCredentials() {
		if (!koreaderUsername || koreaderUsername.length < 3) {
			toasts.error(t('accountSettings.usernameTooShort'));
			return;
		}
		if (!koreaderPassword || koreaderPassword.length < 6) {
			toasts.error(t('accountSettings.passwordTooShort'));
			return;
		}

		koreaderSaving = true;
		try {
			const res = await fetch('/api/koreader/settings', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ username: koreaderUsername, password: koreaderPassword })
			});

			if (res.ok) {
				toasts.success(t('accountSettings.koreaderSaved'));
				await loadKoreaderSettings();
			} else {
				const result = await res.json();
				toasts.error(result.message || t('accountSettings.credentialsSaveFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		} finally {
			koreaderSaving = false;
		}
	}

	// Toggle KOReader sync
	async function toggleKoreaderSync() {
		if (!koreaderSettings) return;

		try {
			const res = await fetch('/api/koreader/settings', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ syncEnabled: !koreaderSettings.syncEnabled })
			});

			if (res.ok) {
				koreaderSettings.syncEnabled = !koreaderSettings.syncEnabled;
				toasts.success(koreaderSettings.syncEnabled ? t('accountSettings.syncEnabledToast') : t('accountSettings.syncDisabledToast'));
			} else {
				toasts.error(t('accountSettings.syncUpdateFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		}
	}

	// Delete KOReader credentials
	async function deleteKoreaderCredentials() {
		if (!confirm(t('accountSettings.confirmRemoveKoreader'))) {
			return;
		}

		try {
			const res = await fetch('/api/koreader/settings', { method: 'DELETE' });

			if (res.ok) {
				koreaderSettings = { configured: false, username: null, syncEnabled: false, progressEntries: 0, recentActivity: [] };
				koreaderUsername = '';
				koreaderPassword = '';
				toasts.success(t('accountSettings.koreaderRemoved'));
			} else {
				toasts.error(t('accountSettings.credentialsRemoveFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		}
	}

	// Open link modal for an unlinked progress entry
	function openLinkModal(progressId: number) {
		linkingProgressId = progressId;
		linkSearchQuery = '';
		linkSearchResults = [];
		showLinkModal = true;
	}

	// Search for books to link to
	async function searchBooksForLink() {
		if (!linkSearchQuery.trim()) {
			linkSearchResults = [];
			return;
		}

		linkSearching = true;
		try {
			const res = await fetch(`/api/books?q=${encodeURIComponent(linkSearchQuery)}&limit=10`);
			if (res.ok) {
				const result = await res.json();
				linkSearchResults = result.books.map((b: { id: number; title: string; author?: string }) => ({
					id: b.id,
					title: b.title,
					author: b.author
				}));
			}
		} catch {
			toasts.error(t('accountSettings.searchFailed'));
		} finally {
			linkSearching = false;
		}
	}

	// Link progress entry to a book
	async function linkProgressToBook(bookId: number) {
		if (!linkingProgressId) return;

		try {
			const res = await fetch(`/api/koreader/progress/${linkingProgressId}/link`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ bookId })
			});

			if (res.ok) {
				const result = await res.json();
				toasts.success(t('accountSettings.linkedTo', { title: result.bookTitle }));
				showLinkModal = false;
				linkingProgressId = null;
				// Refresh settings to show updated activity
				await loadKoreaderSettings();
			} else {
				const err = await res.json();
				toasts.error(err.message || t('accountSettings.linkFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		}
	}

	// Delete a progress entry
	async function deleteProgressEntry(progressId: number) {
		if (!confirm(t('accountSettings.confirmDeleteEntry'))) {
			return;
		}

		deletingProgressId = progressId;
		try {
			const res = await fetch(`/api/koreader/progress/${progressId}`, {
				method: 'DELETE'
			});

			if (res.ok) {
				toasts.success(t('accountSettings.entryDeleted'));
				// Refresh settings to show updated activity
				await loadKoreaderSettings();
			} else {
				const err = await res.json();
				toasts.error(err.message || t('accountSettings.deleteFailed'));
			}
		} catch {
			toasts.error(t('account.errorOccurred'));
		} finally {
			deletingProgressId = null;
		}
	}

	// Load KOReader settings on mount
	$effect(() => {
		loadKoreaderSettings();
	});
</script>

<section class="card p-6" id="koreader">
	<div class="flex items-center justify-between mb-4">
		<div class="flex items-center gap-2">
			<Tablet class="w-5 h-5" style="color: var(--accent);" />
			<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('accountSettings.koreaderTitle')}</h2>
		</div>
		{#if koreaderSettings?.configured}
			<button
				type="button"
				class="text-sm px-3 py-1.5 rounded-lg transition-colors"
				style="background-color: {koreaderSettings.syncEnabled ? 'var(--accent)' : 'var(--bg-tertiary)'}; color: {koreaderSettings.syncEnabled ? 'white' : 'var(--text-muted)'};"
				onclick={toggleKoreaderSync}
			>
				{koreaderSettings.syncEnabled ? t('accountSettings.syncEnabled') : t('accountSettings.syncDisabled')}
			</button>
		{/if}
	</div>

	<p class="text-sm mb-4" style="color: var(--text-muted);">
		{t('accountSettings.koreaderIntro')}
	</p>

	<!-- Sync limitations info -->
	<div class="p-3 rounded-lg mb-4 flex gap-3" style="background-color: var(--bg-tertiary); border-left: 3px solid var(--accent);">
		<Info class="w-4 h-4 flex-shrink-0 mt-0.5" style="color: var(--accent);" />
		<div class="text-xs space-y-1" style="color: var(--text-muted);">
			<p><strong style="color: var(--text-secondary);">{t('accountSettings.syncDirectionLabel')}</strong> {t('accountSettings.syncDirectionText')}</p>
			<p><strong style="color: var(--text-secondary);">{t('accountSettings.bestPracticeLabel')}</strong> {t('accountSettings.bestPracticeText')}</p>
		</div>
	</div>

	{#if koreaderLoading}
		<div class="flex items-center justify-center py-8">
			<Loader2 class="w-6 h-6 animate-spin" style="color: var(--text-muted);" />
		</div>
	{:else if koreaderSettings?.configured}
		<!-- Configured - show credentials and sync URL -->
		<div class="space-y-4">
			<!-- Sync Server URL -->
			<div class="p-4 rounded-lg" style="background-color: var(--bg-tertiary);">
				<div class="flex items-center justify-between mb-2">
					<span class="text-sm font-medium" style="color: var(--text-secondary);">{t('accountSettings.syncServerUrl')}</span>
					<button
						type="button"
						class="p-1.5 rounded transition-colors hover:bg-black/10"
						onclick={() => copyToClipboard(`${window.location.origin}/api/koreader`, 'URL')}
						title={t('account.copyUrl')}
					>
						<Copy class="w-4 h-4" style="color: var(--text-muted);" />
					</button>
				</div>
				<code class="text-sm break-all" style="color: var(--text-primary);">
					{typeof window !== 'undefined' ? `${window.location.origin}/api/koreader` : '/api/koreader'}
				</code>
			</div>

			<!-- Credentials -->
			<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
				<div class="p-4 rounded-lg" style="background-color: var(--bg-tertiary);">
					<div class="flex items-center justify-between mb-2">
						<span class="text-sm font-medium" style="color: var(--text-secondary);">{t('account.username')}</span>
						<button
							type="button"
							class="p-1.5 rounded transition-colors hover:bg-black/10"
							onclick={() => copyToClipboard(koreaderSettings?.username || '', t('account.username'))}
							title={t('accountSettings.copyUsername')}
						>
							<Copy class="w-4 h-4" style="color: var(--text-muted);" />
						</button>
					</div>
					<code class="text-sm" style="color: var(--text-primary);">{koreaderSettings.username}</code>
				</div>

				<div class="p-4 rounded-lg" style="background-color: var(--bg-tertiary);">
					<div class="flex items-center justify-between mb-2">
						<span class="text-sm font-medium" style="color: var(--text-secondary);">{t('account.password')}</span>
					</div>
					<p class="text-sm" style="color: var(--text-muted);">
						{t('accountSettings.passwordKept')}
					</p>
				</div>
			</div>

			<!-- Recent Activity -->
			{#if koreaderSettings.recentActivity && koreaderSettings.recentActivity.length > 0}
				<div class="mt-4">
					<div class="flex items-center gap-2 mb-3">
						<Clock class="w-4 h-4" style="color: var(--text-muted);" />
						<span class="text-sm font-medium" style="color: var(--text-secondary);">{t('accountSettings.recentActivity')}</span>
						<span class="text-xs px-2 py-0.5 rounded-full" style="background-color: var(--bg-tertiary); color: var(--text-muted);">
							{t('accountSettings.total', { count: koreaderSettings.progressEntries })}
						</span>
					</div>
					<div class="space-y-2">
						{#each koreaderSettings.recentActivity as activity}
							<div class="flex items-center gap-3 p-2 rounded-lg text-sm" style="background-color: var(--bg-tertiary);">
								<div class="flex-shrink-0">
									{#if activity.bookId}
										<BookIcon class="w-4 h-4" style="color: var(--accent);" />
									{:else}
										<Unlink class="w-4 h-4" style="color: var(--text-muted);" />
									{/if}
								</div>
								<div class="flex-1 min-w-0">
									<div class="truncate" style="color: var(--text-primary);">
										{activity.bookTitle || t('accountSettings.document', { id: activity.documentHash.substring(0, 8) })}
									</div>
									<div class="flex items-center gap-2 text-xs" style="color: var(--text-muted);">
										{#if activity.percentage !== null}
											<span>{Math.round(activity.percentage * 100)}%</span>
											<span>•</span>
										{/if}
										{#if activity.device}
											<span>{activity.device}</span>
											<span>•</span>
										{/if}
										<span>{formatRelativeTime(activity.updatedAt, activity.timestamp)}</span>
									</div>
								</div>
								{#if activity.percentage !== null}
									<div class="flex-shrink-0 w-16 h-1.5 rounded-full overflow-hidden" style="background-color: var(--bg-secondary);">
										<div
											class="h-full rounded-full"
											style="width: {Math.round(activity.percentage * 100)}%; background-color: var(--accent);"
										></div>
									</div>
								{/if}
								{#if !activity.bookId}
									<button
										type="button"
										class="flex-shrink-0 text-xs px-2 py-1 rounded transition-colors flex items-center gap-1"
										style="background-color: var(--bg-secondary); color: var(--accent);"
										onclick={() => openLinkModal(activity.id)}
										title={t('accountSettings.linkToBookTitle')}
									>
										<Link class="w-3 h-3" />
										{t('accountSettings.link')}
									</button>
								{/if}
								<button
									type="button"
									class="flex-shrink-0 p-1 rounded transition-colors hover:bg-red-500/10"
									onclick={() => deleteProgressEntry(activity.id)}
									disabled={deletingProgressId === activity.id}
									title={t('accountSettings.deleteEntry')}
								>
									{#if deletingProgressId === activity.id}
										<Loader2 class="w-3.5 h-3.5 animate-spin" style="color: var(--text-muted);" />
									{:else}
										<Trash2 class="w-3.5 h-3.5 text-red-400" />
									{/if}
								</button>
							</div>
						{/each}
					</div>
				</div>
			{:else if koreaderSettings.progressEntries > 0}
				<p class="text-sm" style="color: var(--text-muted);">
					{tp('accountSettings.progressSynced', koreaderSettings.progressEntries)}
				</p>
			{:else}
				<p class="text-sm" style="color: var(--text-muted);">
					{t('accountSettings.noActivity')}
				</p>
			{/if}

			<!-- Actions -->
			<div class="flex items-center gap-3 pt-2">
				<button
					type="button"
					class="btn-ghost text-sm flex items-center gap-2"
					onclick={() => { koreaderSettings = null; koreaderLoading = false; }}
				>
					<Edit class="w-4 h-4" />
					{t('accountSettings.editCredentials')}
				</button>
				<button
					type="button"
					class="text-sm flex items-center gap-2 px-3 py-1.5 rounded-lg transition-colors hover:bg-red-500/10"
					style="color: #ef4444;"
					onclick={deleteKoreaderCredentials}
				>
					<Trash2 class="w-4 h-4" />
					{t('common.remove')}
				</button>
			</div>
		</div>
	{:else}
		<!-- Not configured - show setup form -->
		<div class="space-y-4">
			<div class="p-4 rounded-lg" style="background-color: var(--bg-tertiary);">
				<p class="text-sm mb-4" style="color: var(--text-secondary);">
					{t('accountSettings.createCredentialsIntro')}
				</p>

				<div class="space-y-3">
					<div>
						<label for="us-koreader-username" class="block text-sm font-medium mb-1" style="color: var(--text-secondary);">
							{t('account.username')}
						</label>
						<input id="us-koreader-username"
							type="text"
							class="input w-full"
							placeholder={t('accountSettings.usernamePlaceholder')}
							bind:value={koreaderUsername}
							minlength="3"
						/>
					</div>

					<div>
						<label for="us-koreader-password" class="block text-sm font-medium mb-1" style="color: var(--text-secondary);">
							{t('account.password')}
						</label>
						<input id="us-koreader-password"
							type="password"
							class="input w-full"
							placeholder={t('accountSettings.passwordPlaceholder')}
							bind:value={koreaderPassword}
							minlength="6"
						/>
					</div>

					<button
						type="button"
						class="btn-primary w-full flex items-center justify-center gap-2"
						onclick={saveKoreaderCredentials}
						disabled={koreaderSaving}
					>
						{#if koreaderSaving}
							<Loader2 class="w-4 h-4 animate-spin" />
							{t('common.saving')}
						{:else}
							<Save class="w-4 h-4" />
							{t('accountSettings.saveCredentials')}
						{/if}
					</button>
				</div>
			</div>

			<div class="text-sm" style="color: var(--text-muted);">
				<p class="font-medium mb-2">{t('accountSettings.howToKoreader')}</p>
				<ol class="list-decimal list-inside space-y-1">
					<li>{t('accountSettings.koreaderStep1')}</li>
					<li>{t('accountSettings.koreaderStep2')}</li>
					<li>{t('accountSettings.koreaderStep3')}</li>
					<li>{t('accountSettings.koreaderStep4')}</li>
				</ol>
			</div>
		</div>
	{/if}
</section>

<!-- Link to Book Modal -->
{#if showLinkModal}
	<div class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
		<div class="rounded-xl shadow-2xl w-full max-w-md" style="background-color: var(--bg-secondary);">
			<div class="flex items-center justify-between px-6 py-4 border-b" style="border-color: var(--border-color);">
				<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('accountSettings.linkToBook')}</h2>
				<button aria-label={t('common.close')}
					type="button"
					class="p-2 rounded-lg transition-colors hover:bg-gray-100 dark:hover:bg-gray-700"
					onclick={() => { showLinkModal = false; linkingProgressId = null; }}
				>
					<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" style="color: var(--text-muted);">
						<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
					</svg>
				</button>
			</div>

			<div class="p-6 space-y-4">
				<p class="text-sm" style="color: var(--text-muted);">
					{t('accountSettings.linkSearchIntro')}
				</p>

				<!-- Search Input -->
				<div class="flex gap-2">
					<input
						type="text"
						class="form-input flex-1"
						placeholder={t('accountSettings.linkSearchPlaceholder')}
						bind:value={linkSearchQuery}
						onkeydown={(e) => e.key === 'Enter' && searchBooksForLink()}
					/>
					<button
						type="button"
						class="btn-primary px-4"
						onclick={searchBooksForLink}
						disabled={linkSearching}
					>
						{#if linkSearching}
							<Loader2 class="w-4 h-4 animate-spin" />
						{:else}
							{t('common.search')}
						{/if}
					</button>
				</div>

				<!-- Search Results -->
				{#if linkSearchResults.length > 0}
					<div class="max-h-60 overflow-y-auto space-y-2">
						{#each linkSearchResults as book}
							<button
								type="button"
								class="w-full text-left p-3 rounded-lg transition-colors flex items-center gap-3 hover:bg-gray-100 dark:hover:bg-gray-700"
								style="background-color: var(--bg-tertiary);"
								onclick={() => linkProgressToBook(book.id)}
							>
								<BookIcon class="w-5 h-5 flex-shrink-0" style="color: var(--accent);" />
								<div class="flex-1 min-w-0">
									<div class="font-medium truncate" style="color: var(--text-primary);">{book.title}</div>
									{#if book.author}
										<div class="text-xs truncate" style="color: var(--text-muted);">{book.author}</div>
									{/if}
								</div>
								<Link class="w-4 h-4 flex-shrink-0" style="color: var(--text-muted);" />
							</button>
						{/each}
					</div>
				{:else if linkSearchQuery && !linkSearching}
					<p class="text-sm text-center py-4" style="color: var(--text-muted);">
						{t('accountSettings.noBooksFound')}
					</p>
				{/if}
			</div>

			<div class="flex justify-end px-6 py-4 border-t" style="border-color: var(--border-color);">
				<button
					type="button"
					class="btn-ghost"
					onclick={() => { showLinkModal = false; linkingProgressId = null; }}
				>
					{t('common.cancel')}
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
