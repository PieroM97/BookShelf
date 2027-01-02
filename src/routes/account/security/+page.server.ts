import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { getUserOidcLinks, getEnabledProviders, getProviderBySlug } from '#lib/server/services/oidcService.ts';
import { listTokens } from '#lib/server/services/apiTokenService.ts';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	// Get user's OIDC linked accounts
	const oidcLinks = await getUserOidcLinks(locals.user.id);

	// Get available providers for linking
	const allProviders = await getEnabledProviders();

	// Filter out already-linked providers
	const linkedProviderIds = new Set(oidcLinks.map((l) => l.providerId));
	const availableProviders = allProviders.filter((p) => !linkedProviderIds.has(p.id));

	// Check for linking status from callback
	const linkedParam = url.searchParams.get('linked');
	const errorParam = url.searchParams.get('error');

	// Linking refusals are codes mapped to fixed copy; the provider name comes from the DB
	let linkingError: string | null = null;
	if (errorParam === 'already_linked') {
		linkingError = 'This identity is already linked to another account';
	} else if (errorParam === 'oidc_group_denied' || errorParam === 'oidc_group_unverified') {
		const slug = url.searchParams.get('provider');
		const provider = slug ? await getProviderBySlug(slug) : null;
		linkingError =
			errorParam === 'oidc_group_denied'
				? `That ${provider?.name ?? 'sign-in'} account doesn't have access to BookShelf.`
				: `Couldn't confirm your access with ${provider?.name ?? 'your sign-in provider'}. Try again or contact your administrator.`;
	} else if (errorParam === 'link_session_mismatch') {
		linkingError = "That sign-in didn't match your current session. Try linking again.";
	}

	const tokens = await listTokens(locals.user.id);

	return {
		oidcLinks: oidcLinks.map((link) => ({
			id: link.id,
			providerId: link.providerId,
			providerName: link.provider.name,
			providerSlug: link.provider.slug,
			providerColor: link.provider.buttonColor,
			providerIcon: link.provider.iconUrl,
			linkedAt: link.linkedAt,
			lastLoginAt: link.lastLoginAt,
			oidcEmail: link.oidcEmail
		})),
		availableProviders: availableProviders.map((p) => ({
			id: p.id,
			slug: p.slug,
			name: p.name,
			buttonColor: p.buttonColor,
			iconUrl: p.iconUrl
		})),
		justLinked: linkedParam === 'true',
		alreadyLinked: linkedParam === 'already',
		linkingError,
		tokens
	};
};
