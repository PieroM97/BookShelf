<script lang="ts">
	import LibrarySharingCard from '#lib/components/account/LibrarySharingCard.svelte';
	import WidgetsPanel from '#lib/components/account/WidgetsPanel.svelte';
	import { t } from '#lib/i18n/index.ts';

	let { data } = $props();
</script>

<svelte:head>
	<title>{t('account.navSharing')} | {t('account.title')}</title>
</svelte:head>

<div>
	<h1 class="text-2xl font-bold mb-6" style="color: var(--text-primary);">{t('account.navSharing')}</h1>

	<div class="space-y-8">
		<LibrarySharingCard librarySharing={data.librarySharing} />

		<WidgetsPanel
			widgets={data.widgets}
			widgetsEnabled={data.widgetsEnabled}
			canCreate={data.canCreate}
			maxWidgets={data.maxWidgets}
		/>
	</div>
</div>
