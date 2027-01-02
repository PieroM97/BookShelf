<script lang="ts">
	import AbsAccountCard from '#lib/components/audiobook/AbsAccountCard.svelte';
	import HardcoverAccountCard from '#lib/components/account/HardcoverAccountCard.svelte';
	import { t } from '#lib/i18n/index.ts';

	let { data } = $props();
</script>

<svelte:head>
	<title>{t('account.navServices')} | {t('account.title')}</title>
</svelte:head>

<div>
	<h1 class="text-2xl font-bold mb-6" style="color: var(--text-primary);">{t('account.navServices')}</h1>

	<div class="space-y-6">
		{#if data.absCard}
			<AbsAccountCard initial={data.absCard} />
		{/if}

		{#if data.hardcoverCard}
			<HardcoverAccountCard initial={data.hardcoverCard.connection} secretAvailable={data.hardcoverCard.secretAvailable} />
		{/if}

		{#if !data.absCard && !data.hardcoverCard}
			<div class="card p-6 text-sm" style="color: var(--text-muted);">{t('account.servicesEmpty')}</div>
		{/if}
	</div>
</div>
