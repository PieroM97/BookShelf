<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { User, Shield, Palette, Bell, Tablet, Link, Users } from '@lucide/svelte';
	import { ACCOUNT_SECTIONS, sectionForPath, goToPickedSection, type AccountSectionId } from '#lib/utils/accountSections.ts';
	import { t } from '#lib/i18n/index.ts';

	let { children } = $props();

	const icons: Record<AccountSectionId, typeof User> = {
		profile: User,
		security: Shield,
		appearance: Palette,
		notifications: Bell,
		devices: Tablet,
		services: Link,
		sharing: Users
	};

	let active = $derived(sectionForPath(page.url.pathname));

	let activePath = $derived(ACCOUNT_SECTIONS.find((s) => s.id === active)?.path ?? '');

	function pickSection(e: Event) {
		goToPickedSection(e.currentTarget as HTMLSelectElement, (path) => goto(path), () => activePath);
	}
</script>

<div class="container mx-auto px-4 py-6 max-w-6xl">
	<div class="flex flex-col xl:flex-row gap-6">
		<aside class="xl:w-56 shrink-0">
			<div class="flex items-center gap-2 mb-4 xl:px-3">
				<User class="w-5 h-5" style="color: var(--accent);" />
				<span class="text-lg font-bold" style="color: var(--text-primary);">{t('account.title')}</span>
			</div>

			<!-- Wide screens: the list of sections -->
			<nav class="hidden xl:block space-y-1 xl:sticky xl:top-4" aria-label={t('account.title')}>
				{#each ACCOUNT_SECTIONS as section (section.id)}
					{@const Icon = icons[section.id]}
					<a
						href={section.path}
						class="account-nav-item flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors"
						class:active={active === section.id}
						aria-current={active === section.id ? 'page' : undefined}
					>
						<Icon class="w-4 h-4 shrink-0" />
						<span>{t(section.labelKey)}</span>
					</a>
				{/each}
			</nav>

			<!-- Narrow screens: a picker -->
			<div class="xl:hidden">
				<label for="account-section-picker" class="sr-only">{t('account.sectionPicker')}</label>
				<select id="account-section-picker" class="section-picker w-full" value={activePath} onchange={pickSection}>
					{#if !active}
						<option value="" disabled>{t('account.sectionPicker')}</option>
					{/if}
					{#each ACCOUNT_SECTIONS as section (section.id)}
						<option value={section.path}>{t(section.labelKey)}</option>
					{/each}
				</select>
			</div>
		</aside>

		<div class="flex-1 min-w-0">
			{@render children()}
		</div>
	</div>
</div>

<style>
	.account-nav-item {
		color: var(--text-secondary);
	}

	.account-nav-item:hover {
		background-color: var(--bg-tertiary);
		color: var(--text-primary);
	}

	.account-nav-item.active {
		background-color: var(--bg-tertiary);
		color: var(--accent);
		font-weight: 600;
	}

	.section-picker {
		padding: 0.5rem 0.75rem;
		border-radius: 0.5rem;
		background-color: var(--bg-tertiary);
		border: 1px solid var(--border-color);
		color: var(--text-primary);
		font-size: 0.875rem;
	}
</style>
