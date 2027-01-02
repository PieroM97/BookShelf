<script lang="ts">
	import { Key, Loader2 } from '@lucide/svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import { t } from '#lib/i18n/index.ts';

	// Password form
	let passwordData = $state({
		currentPassword: '',
		newPassword: '',
		confirmPassword: ''
	});
	let passwordLoading = $state(false);
	let passwordError = $state('');

	async function changePassword() {
		passwordError = '';

		if (passwordData.newPassword !== passwordData.confirmPassword) {
			passwordError = t('account.passwordsMismatch');
			return;
		}

		if (passwordData.newPassword.length < 8) {
			passwordError = t('account.passwordTooShort');
			return;
		}

		passwordLoading = true;

		try {
			const res = await fetch('/api/account/password', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					currentPassword: passwordData.currentPassword,
					newPassword: passwordData.newPassword
				})
			});

			if (res.ok) {
				const result = await res.json();
				toasts.success(result.message || t('account.passwordChanged'));
				passwordData = { currentPassword: '', newPassword: '', confirmPassword: '' };
			} else {
				const result = await res.json();
				passwordError = result.message || t('account.passwordChangeFailed');
			}
		} catch {
			passwordError = t('account.errorOccurred');
		} finally {
			passwordLoading = false;
		}
	}
</script>

<section class="card p-6" id="password">
	<div class="flex items-center gap-2 mb-4">
		<Key class="w-5 h-5" style="color: var(--accent);" />
		<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('account.changePassword')}</h2>
	</div>

	{#if passwordError}
		<div class="mb-4 p-3 rounded" style="background-color: rgba(239, 68, 68, 0.1); color: #ef4444;">
			{passwordError}
		</div>
	{/if}

	<form onsubmit={(e) => { e.preventDefault(); changePassword(); }}>
		<div class="mb-4">
			<label for="acct-current-password" class="block text-sm font-medium mb-1" style="color: var(--text-secondary);">{t('account.currentPassword')}</label>
			<input id="acct-current-password" type="password" class="form-input w-full" bind:value={passwordData.currentPassword} required />
		</div>

		<div class="grid grid-cols-2 gap-4 mb-6">
			<div>
				<label for="acct-new-password" class="block text-sm font-medium mb-1" style="color: var(--text-secondary);">{t('account.newPassword')}</label>
				<input id="acct-new-password" type="password" class="form-input w-full" bind:value={passwordData.newPassword} required minlength="8" />
			</div>
			<div>
				<label for="acct-confirm-new-password" class="block text-sm font-medium mb-1" style="color: var(--text-secondary);">{t('account.confirmNewPassword')}</label>
				<input id="acct-confirm-new-password" type="password" class="form-input w-full" bind:value={passwordData.confirmPassword} required />
			</div>
		</div>

		<button type="submit" class="btn-primary flex items-center gap-2" disabled={passwordLoading}>
			{#if passwordLoading}
				<Loader2 class="w-4 h-4 animate-spin" />
			{:else}
				<Key class="w-4 h-4" />
			{/if}
			{t('account.changePassword')}
		</button>
	</form>
</section>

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
