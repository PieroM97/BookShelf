<script lang="ts">
	import PasswordCard from '#lib/components/account/PasswordCard.svelte';
	import SignInsCard from '#lib/components/account/SignInsCard.svelte';
	import ApiTokensCard from '#lib/components/account/ApiTokensCard.svelte';
	import { t } from '#lib/i18n/index.ts';

	let { data } = $props();
</script>

<svelte:head>
	<title>{t('account.navSecurity')} | {t('account.title')}</title>
</svelte:head>

<div>
	<h1 class="text-2xl font-bold mb-6" style="color: var(--text-primary);">{t('account.navSecurity')}</h1>

	<div class="space-y-6">
		<PasswordCard />

		{#if data.oidcLinks.length > 0 || data.availableProviders.length > 0}
			<SignInsCard
				oidcLinks={data.oidcLinks}
				availableProviders={data.availableProviders}
				justLinked={data.justLinked}
				alreadyLinked={data.alreadyLinked}
				linkingError={data.linkingError}
			/>
		{/if}

		<ApiTokensCard tokens={data.tokens} />
	</div>
</div>
