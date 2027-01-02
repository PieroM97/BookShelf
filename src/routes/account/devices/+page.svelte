<script lang="ts">
	import KoboSyncCard from '#lib/components/account/KoboSyncCard.svelte';
	import KoreaderSyncCard from '#lib/components/account/KoreaderSyncCard.svelte';
	import { t } from '#lib/i18n/index.ts';
</script>

<svelte:head>
	<title>{t('account.navDevices')} | {t('account.title')}</title>
</svelte:head>

<div>
	<h1 class="text-2xl font-bold mb-6" style="color: var(--text-primary);">{t('account.navDevices')}</h1>

	<div class="space-y-6">
		<KoboSyncCard />
		<KoreaderSyncCard />
	</div>
</div>
