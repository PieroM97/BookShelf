/** Admin: single sign-on (OIDC) and local login */
export const en = {
	// OIDC page: header and messages
	'adminOidc.pageTitle': 'OIDC Settings - Admin - BookShelf',
	'adminOidc.backToSettings': 'Back to Settings',
	'adminOidc.title': 'OIDC Authentication',
	'adminOidc.subtitle': 'Configure external identity providers (SSO)',
	'adminOidc.addProvider': 'Add Provider',
	'adminOidc.fillRequiredFirst': 'Fill in issuer URL, client ID, and client secret first',
	'adminOidc.testFailed': 'Connection test failed',
	'adminOidc.saveFailed': 'Failed to save provider',
	'adminOidc.created': 'Provider created',
	'adminOidc.updated': 'Provider updated',
	'adminOidc.errorOccurred': 'An error occurred',
	'adminOidc.deleteConfirm':
		'Are you sure you want to delete this provider? Users linked to it will need to re-link their accounts.',
	'adminOidc.deleteFailed': 'Failed to delete provider',
	'adminOidc.deleted': 'Provider deleted',
	'adminOidc.updateFailed': 'Failed to update provider',

	// OIDC page: intro
	'adminOidc.intro':
		'OIDC (OpenID Connect) allows users to sign in with external identity providers like Authentik, Keycloak, or Google.',
	'adminOidc.introLocalOff': 'Password sign-in is turned off, so single sign-on is the only way in.',
	'adminOidc.introLocalOn': 'Local email/password login stays available unless you turn it off below.',

	// OIDC page: setup instructions
	'adminOidc.setupInstructions': 'Setup Instructions & Provider Documentation',
	'adminOidc.redirectUri': 'Redirect URI (Callback URL)',
	'adminOidc.redirectUriHelp': 'Configure this in your identity provider:',
	'adminOidc.setupGuides': 'Provider Setup Guides',
	'adminOidc.documentation': 'Documentation',
	'adminOidc.goTo': 'Go to',
	'adminOidc.issuerFormat': 'Issuer URL format:',
	'adminOidc.addRedirectUriTo': 'Add the Redirect URI to',
	'adminOidc.authentikStep1Middle': ', create an',
	'adminOidc.authentikStep2': 'Set the Redirect URI to the callback URL above',
	'adminOidc.authentikStep3After': ', create a new application and link the provider',
	'adminOidc.authentikStep4Before': 'Copy the',
	'adminOidc.authentikStep4Middle': ' and',
	'adminOidc.authentikStep4After': ' from the provider settings',
	'adminOidc.keycloakStep1Middle': ' and click',
	'adminOidc.keycloakStep2Before': 'Set Client type to',
	'adminOidc.keycloakStep3Before': 'Enable',
	'adminOidc.keycloakStep3After': ' for confidential access',
	'adminOidc.googleStep2Before': 'Create a new',
	'adminOidc.googleStep2After': ' (Web application type)',
	'adminOidc.githubStep2Before': 'Click',
	'adminOidc.githubStep3': 'Set Authorization callback URL to the Redirect URI above',
	'adminOidc.githubStep4Before': 'Note: GitHub uses OAuth2, not full OIDC. Use issuer:',
	'adminOidc.troubleshooting': 'Troubleshooting',
	'adminOidc.troubleRedirectTitle': 'Redirect URI mismatch:',
	'adminOidc.troubleRedirectText': 'Ensure the callback URL in your provider exactly matches (including trailing slashes)',
	'adminOidc.troubleIssuerTitle': 'Invalid issuer:',
	'adminOidc.troubleIssuerBefore': 'The issuer URL should NOT include',
	'adminOidc.troubleConnectionTitle': 'Connection failed:',
	'adminOidc.troubleConnectionText': 'Verify your server can reach the identity provider (check firewall/DNS)',
	'adminOidc.troubleClaimsTitle': 'Missing claims:',
	'adminOidc.troubleClaimsBefore': 'Ensure your provider is configured to include',
	'adminOidc.troubleClaimsMiddle': ' and',
	'adminOidc.troubleClaimsAfter': ' claims',

	// OIDC page: provider list
	'adminOidc.noProviders': 'No providers configured',
	'adminOidc.noProvidersHint': 'Add an OIDC provider to enable single sign-on.',
	'adminOidc.enabled': 'Enabled',
	'adminOidc.disabled': 'Disabled',
	'adminOidc.groupPill': 'Group: {group}',
	'adminOidc.enable': 'Enable',
	'adminOidc.disable': 'Disable',

	// OIDC page: provider form
	'adminOidc.addOidcProvider': 'Add OIDC Provider',
	'adminOidc.editProvider': 'Edit Provider',
	'adminOidc.quickSetup': 'Quick Setup (Optional)',
	'adminOidc.displayName': 'Display Name *',
	'adminOidc.displayNamePlaceholder': 'e.g., Google, Authentik',
	'adminOidc.issuerUrlHelp': 'The OIDC issuer URL (usually ends with /.well-known/openid-configuration)',
	'adminOidc.testConnection': 'Test Connection',
	'adminOidc.connectionSuccessful': 'Connection successful!',
	'adminOidc.advancedSettings': 'Advanced Settings',
	'adminOidc.scopes': 'Scopes (JSON array)',
	'adminOidc.defaultRole': 'Default Role for New Users',
	'adminOidc.roleMember': 'Member',
	'adminOidc.roleViewer': 'Viewer',
	'adminOidc.roleLibrarian': 'Librarian',
	'adminOidc.roleAdmin': 'Admin',
	'adminOidc.defaultRoleHelp': 'Applies to auto-created accounts.',
	'adminOidc.buttonColor': 'Button Color',
	'adminOidc.iconUrl': 'Icon URL',
	'adminOidc.autoCreate': 'Auto-create users',
	'adminOidc.autoCreateHelp':
		"Create an account the first time someone signs in. Uses the default role above. Admin approval still applies; the public sign-up switch doesn't.",
	'adminOidc.access': 'Access',
	'adminOidc.requiredGroup': 'Required group',
	'adminOidc.requiredGroupHelp':
		"Only members of this group can sign in with this provider, admins included. Leave empty to allow everyone the provider lets through. Local email sign-in isn't affected.",
	'adminOidc.requiredGroupRemoval':
		'Removing a user from the group blocks new SSO sign-ins only; existing sessions and any local password keep working.',
	'adminOidc.requiredGroupLockout':
		"Make sure your own account is in this group before saving, or you'll need to sign in with your email and password.",
	'adminOidc.groupsClaim': 'Groups claim',
	'adminOidc.groupsClaimHelpBefore': "Token claim that lists the user's groups. Dotted paths work (e.g.",
	'adminOidc.createProvider': 'Create Provider',
	'adminOidc.saveChanges': 'Save Changes',

	// OIDC page: required group confirm
	'adminOidc.confirmGroupTitle': 'Change the required group?',
	'adminOidc.confirmGroupSave': 'Save with this group',
	'adminOidc.confirmGroupBefore': 'Password sign-in is off, so anyone outside',
	'adminOidc.confirmGroupAfter':
		" won't be able to sign in with {provider}, admins included. Make sure your own account is in this group, and keep the emergency sign-in URL handy.",
	'adminOidc.thisProvider': 'this provider',

	// Local login panel
	'localLogin.loadFailed': "Couldn't load the emergency sign-in URL",
	'localLogin.copied': 'Emergency sign-in URL copied',
	'localLogin.copyFailed': "Couldn't copy. The URL is shown so you can copy it by hand.",
	'localLogin.changeFailed': 'Failed to change password sign-in',
	'localLogin.turnedOff': 'Password sign-in is off. Save the emergency sign-in URL somewhere outside BookShelf.',
	'localLogin.turnedOn': 'Password sign-in is on again. The emergency URL is kept for next time.',
	'localLogin.errorOccurred': 'An error occurred',
	'localLogin.rotateFailed': 'Failed to rotate the URL',
	'localLogin.rotated': 'New emergency sign-in URL created. Copy it before you leave this page.',
	'localLogin.never': 'never',
	'localLogin.title': 'Password sign-in',
	'localLogin.stateOff': 'Off. Everyone signs in through single sign-on.',
	'localLogin.stateOn': 'On. People can sign in with their email and password as well as single sign-on.',
	'localLogin.turnBackOn': 'Turn password sign-in back on',
	'localLogin.turnOff': 'Turn off password sign-in',
	'localLogin.precheckNoProvider': 'To turn it off, first add and enable a single sign-on provider.',
	'localLogin.precheckNotLinked':
		'To turn it off, first link your own account to a single sign-on provider from your account settings.',
	'localLogin.keptSecret':
		'The emergency sign-in URL from last time is kept and works again if you turn password sign-in off.',
	'localLogin.rotateIt': 'Rotate it',
	'localLogin.needsRepair':
		'Password sign-in is off but there is no emergency sign-in URL. Create one now with Rotate URL.',
	'localLogin.offStrong': 'Password sign-in is off.',
	'localLogin.offWarning':
		'If your single sign-on provider goes down or is misconfigured, the only way back in is this emergency sign-in URL:',
	'localLogin.hide': 'Hide',
	'localLogin.show': 'Show',
	'localLogin.copy': 'Copy',
	'localLogin.saveOutside':
		'Save it somewhere outside BookShelf. Each use opens password sign-in for 15 minutes on that browser and is recorded in the logs.',
	'localLogin.lastUsed': 'Last used: {when}',
	'localLogin.rotateUrl': 'Rotate URL',
	'localLogin.helpTitle': 'About password sign-in and the emergency URL',
	'localLogin.helpSessions': "Turning password sign-in off doesn't end anyone's current session.",
	'localLogin.helpOpds': "OPDS catalogs for e-readers still sign in with an email and password. They can't use single sign-on.",
	'localLogin.helpUnlinked':
		'Accounts with no single sign-on link can still link one from the sign-in page with their password, after signing in with their provider.',
	'localLogin.helpProxyLogs':
		"The secret never appears in BookShelf's own logs. Your reverse proxy probably logs full URLs, query string included, so rotate the URL after each use.",
	'localLogin.helpBrowserHistory':
		'Opening the URL takes the secret out of the address bar, but your browser may still remember the URL you pasted or typed.',
	'localLogin.helpRateLimit':
		"Repeated wrong URLs are rate limited by the address in the X-Forwarded-For header, which a client can set. The real protection is the secret's length.",
	'localLogin.turningOff': 'Turning off...',
	'localLogin.confirmOffIntro': 'Everyone will have to sign in through single sign-on.',
	'localLogin.confirmOffUnlinked':
		"These accounts have no single sign-on link and won't be able to sign in until they link one or you turn password sign-in back on:",
	'localLogin.confirmOffSignup':
		'Public signup is on. New accounts it creates will only be able to sign in through single sign-on or after linking.',
	'localLogin.confirmOffSessions': 'Existing signed-in sessions are not ended.',
	'localLogin.confirmOffUrl': "You'll get an emergency sign-in URL to save somewhere outside BookShelf.",
	'localLogin.rotateTitle': 'Rotate emergency sign-in URL',
	'localLogin.rotating': 'Rotating...',
	'localLogin.rotateBody':
		'The current emergency URL stops working immediately, including any emergency sign-in windows already open. Copy the new one before closing this page.',

	// Confirm dialog
	'confirmDialog.working': 'Working...',
	'confirmDialog.closeDialog': 'Close dialog'
} as const;

export const it: Record<keyof typeof en, string> = {
	'adminOidc.pageTitle': 'Impostazioni OIDC - Amministrazione - BookShelf',
	'adminOidc.backToSettings': 'Torna alle impostazioni',
	'adminOidc.title': 'Autenticazione OIDC',
	'adminOidc.subtitle': 'Configura provider di identità esterni (SSO)',
	'adminOidc.addProvider': 'Aggiungi un provider',
	'adminOidc.fillRequiredFirst': 'Compila prima Issuer URL, Client ID e Client secret',
	'adminOidc.testFailed': 'Test di connessione non riuscito',
	'adminOidc.saveFailed': 'Impossibile salvare il provider',
	'adminOidc.created': 'Provider creato',
	'adminOidc.updated': 'Provider aggiornato',
	'adminOidc.errorOccurred': 'Si è verificato un errore',
	'adminOidc.deleteConfirm':
		'Vuoi davvero eliminare questo provider? Gli account collegati dovranno essere collegati di nuovo.',
	'adminOidc.deleteFailed': 'Impossibile eliminare il provider',
	'adminOidc.deleted': 'Provider eliminato',
	'adminOidc.updateFailed': 'Impossibile aggiornare il provider',

	'adminOidc.intro':
		'OIDC (OpenID Connect) permette di accedere con provider di identità esterni come Authentik, Keycloak o Google.',
	'adminOidc.introLocalOff': "L'accesso con password è disattivato: il single sign-on è l'unico modo per entrare.",
	'adminOidc.introLocalOn': "L'accesso locale con email e password resta disponibile, a meno che tu non lo disattivi qui sotto.",

	'adminOidc.setupInstructions': 'Istruzioni di configurazione e documentazione dei provider',
	'adminOidc.redirectUri': 'Redirect URI (URL di callback)',
	'adminOidc.redirectUriHelp': 'Impostalo nel tuo provider di identità:',
	'adminOidc.setupGuides': 'Guide di configurazione dei provider',
	'adminOidc.documentation': 'Documentazione',
	'adminOidc.goTo': 'Apri',
	'adminOidc.issuerFormat': "Formato dell'Issuer URL:",
	'adminOidc.addRedirectUriTo': 'Aggiungi il Redirect URI in',
	'adminOidc.authentikStep1Middle': ' e crea un',
	'adminOidc.authentikStep2': "Imposta come Redirect URI l'URL di callback indicato sopra",
	'adminOidc.authentikStep3After': ', crea una nuova applicazione e collegala al provider',
	'adminOidc.authentikStep4Before': 'Copia',
	'adminOidc.authentikStep4Middle': ' e',
	'adminOidc.authentikStep4After': ' dalle impostazioni del provider',
	'adminOidc.keycloakStep1Middle': ' e fai clic su',
	'adminOidc.keycloakStep2Before': 'Imposta Client type su',
	'adminOidc.keycloakStep3Before': 'Attiva',
	'adminOidc.keycloakStep3After': " per l'accesso confidenziale",
	'adminOidc.googleStep2Before': 'Crea un nuovo',
	'adminOidc.googleStep2After': ' (tipo Web application)',
	'adminOidc.githubStep2Before': 'Fai clic su',
	'adminOidc.githubStep3': 'Imposta come Authorization callback URL il Redirect URI indicato sopra',
	'adminOidc.githubStep4Before': 'Nota: GitHub usa OAuth2, non un OIDC completo. Usa come issuer:',
	'adminOidc.troubleshooting': 'Risoluzione dei problemi',
	'adminOidc.troubleRedirectTitle': 'Redirect URI non corrispondente:',
	'adminOidc.troubleRedirectText':
		"Controlla che l'URL di callback nel provider corrisponda esattamente (barre finali comprese)",
	'adminOidc.troubleIssuerTitle': 'Issuer non valido:',
	'adminOidc.troubleIssuerBefore': "L'Issuer URL NON deve includere",
	'adminOidc.troubleConnectionTitle': 'Connessione non riuscita:',
	'adminOidc.troubleConnectionText':
		'Verifica che il server possa raggiungere il provider di identità (controlla firewall e DNS)',
	'adminOidc.troubleClaimsTitle': 'Claim mancanti:',
	'adminOidc.troubleClaimsBefore': 'Assicurati che il provider sia configurato per inviare',
	'adminOidc.troubleClaimsMiddle': ' e',
	'adminOidc.troubleClaimsAfter': ' tra i claim',

	'adminOidc.noProviders': 'Nessun provider configurato',
	'adminOidc.noProvidersHint': 'Aggiungi un provider OIDC per attivare il single sign-on.',
	'adminOidc.enabled': 'Attivo',
	'adminOidc.disabled': 'Disattivato',
	'adminOidc.groupPill': 'Gruppo: {group}',
	'adminOidc.enable': 'Attiva',
	'adminOidc.disable': 'Disattiva',

	'adminOidc.addOidcProvider': 'Aggiungi un provider OIDC',
	'adminOidc.editProvider': 'Modifica il provider',
	'adminOidc.quickSetup': 'Configurazione rapida (facoltativa)',
	'adminOidc.displayName': 'Nome visualizzato *',
	'adminOidc.displayNamePlaceholder': 'es. Google, Authentik',
	'adminOidc.issuerUrlHelp': "L'Issuer URL OIDC (di solito termina con /.well-known/openid-configuration)",
	'adminOidc.testConnection': 'Prova la connessione',
	'adminOidc.connectionSuccessful': 'Connessione riuscita!',
	'adminOidc.advancedSettings': 'Impostazioni avanzate',
	'adminOidc.scopes': 'Scope (array JSON)',
	'adminOidc.defaultRole': 'Ruolo predefinito per i nuovi account',
	'adminOidc.roleMember': 'Membro',
	'adminOidc.roleViewer': 'Sola lettura',
	'adminOidc.roleLibrarian': 'Gestione libreria',
	'adminOidc.roleAdmin': 'Amministrazione',
	'adminOidc.defaultRoleHelp': 'Vale per gli account creati automaticamente.',
	'adminOidc.buttonColor': 'Colore del pulsante',
	'adminOidc.iconUrl': "URL dell'icona",
	'adminOidc.autoCreate': 'Crea gli account automaticamente',
	'adminOidc.autoCreateHelp':
		"Crea un account al primo accesso di una persona, con il ruolo predefinito indicato sopra. L'approvazione di chi amministra il server resta necessaria; l'opzione di registrazione pubblica non conta.",
	'adminOidc.access': 'Accesso',
	'adminOidc.requiredGroup': 'Gruppo richiesto',
	'adminOidc.requiredGroupHelp':
		"Solo chi fa parte di questo gruppo può accedere con questo provider, anche chi amministra. Lascia vuoto per accettare chiunque il provider lasci passare. L'accesso locale con email non cambia.",
	'adminOidc.requiredGroupRemoval':
		"Togliere un account dal gruppo blocca solo i nuovi accessi SSO: le sessioni aperte e l'eventuale password locale continuano a funzionare.",
	'adminOidc.requiredGroupLockout':
		'Prima di salvare, controlla che il tuo account sia in questo gruppo, altrimenti dovrai accedere con email e password.',
	'adminOidc.groupsClaim': 'Claim dei gruppi',
	'adminOidc.groupsClaimHelpBefore':
		"Claim del token che elenca i gruppi dell'account. Puoi usare percorsi con il punto (es.",
	'adminOidc.createProvider': 'Crea il provider',
	'adminOidc.saveChanges': 'Salva le modifiche',

	'adminOidc.confirmGroupTitle': 'Cambiare il gruppo richiesto?',
	'adminOidc.confirmGroupSave': 'Salva con questo gruppo',
	'adminOidc.confirmGroupBefore': "L'accesso con password è disattivato: chi non fa parte di",
	'adminOidc.confirmGroupAfter':
		" non potrà accedere con {provider}, nemmeno chi amministra. Controlla che il tuo account sia in questo gruppo e tieni a portata di mano l'URL di accesso di emergenza.",
	'adminOidc.thisProvider': 'questo provider',

	'localLogin.loadFailed': "Impossibile caricare l'URL di accesso di emergenza",
	'localLogin.copied': 'URL di accesso di emergenza copiato',
	'localLogin.copyFailed': "Copia non riuscita. L'URL è visibile, così puoi copiarlo a mano.",
	'localLogin.changeFailed': "Impossibile modificare l'accesso con password",
	'localLogin.turnedOff':
		"Accesso con password disattivato. Salva l'URL di accesso di emergenza in un posto fuori da BookShelf.",
	'localLogin.turnedOn': "Accesso con password di nuovo attivo. L'URL di emergenza resta salvato per la prossima volta.",
	'localLogin.errorOccurred': 'Si è verificato un errore',
	'localLogin.rotateFailed': "Impossibile rigenerare l'URL",
	'localLogin.rotated': 'Nuovo URL di accesso di emergenza creato. Copialo prima di lasciare questa pagina.',
	'localLogin.never': 'mai',
	'localLogin.title': 'Accesso con password',
	'localLogin.stateOff': 'Disattivato. Tutti accedono tramite single sign-on.',
	'localLogin.stateOn': 'Attivo. Si può accedere con email e password oltre che con il single sign-on.',
	'localLogin.turnBackOn': "Riattiva l'accesso con password",
	'localLogin.turnOff': "Disattiva l'accesso con password",
	'localLogin.precheckNoProvider': 'Per disattivarlo, prima aggiungi e attiva un provider di single sign-on.',
	'localLogin.precheckNotLinked':
		"Per disattivarlo, prima collega il tuo account a un provider di single sign-on dalle impostazioni dell'account.",
	'localLogin.keptSecret':
		"L'URL di accesso di emergenza dell'ultima volta resta salvato e torna a funzionare se disattivi l'accesso con password.",
	'localLogin.rotateIt': 'Rigeneralo',
	'localLogin.needsRepair':
		"L'accesso con password è disattivato ma non c'è un URL di accesso di emergenza. Creane uno ora con Rigenera URL.",
	'localLogin.offStrong': "L'accesso con password è disattivato.",
	'localLogin.offWarning':
		"Se il provider di single sign-on smette di funzionare o è configurato male, l'unico modo per rientrare è questo URL di accesso di emergenza:",
	'localLogin.hide': 'Nascondi',
	'localLogin.show': 'Mostra',
	'localLogin.copy': 'Copia',
	'localLogin.saveOutside':
		"Salvalo in un posto fuori da BookShelf. Ogni uso apre l'accesso con password per 15 minuti su quel browser e viene registrato nei log.",
	'localLogin.lastUsed': 'Ultimo uso: {when}',
	'localLogin.rotateUrl': 'Rigenera URL',
	'localLogin.helpTitle': "Informazioni sull'accesso con password e sull'URL di emergenza",
	'localLogin.helpSessions': "Disattivare l'accesso con password non chiude le sessioni in corso.",
	'localLogin.helpOpds':
		'I cataloghi OPDS per e-reader accedono comunque con email e password: non possono usare il single sign-on.',
	'localLogin.helpUnlinked':
		"Gli account senza collegamento single sign-on possono ancora collegarne uno dalla pagina di accesso con la loro password, dopo l'accesso con il provider.",
	'localLogin.helpProxyLogs':
		"Il segreto non compare mai nei log di BookShelf. Il reverse proxy probabilmente registra gli URL completi, query string compresa, quindi rigenera l'URL dopo ogni uso.",
	'localLogin.helpBrowserHistory':
		"Aprendo l'URL il segreto sparisce dalla barra degli indirizzi, ma il browser potrebbe ricordare l'URL che hai incollato o digitato.",
	'localLogin.helpRateLimit':
		"I tentativi ripetuti con URL sbagliati vengono limitati in base all'indirizzo nell'header X-Forwarded-For, che un client può impostare. La vera protezione è la lunghezza del segreto.",
	'localLogin.turningOff': 'Disattivazione...',
	'localLogin.confirmOffIntro': 'Tutti dovranno accedere tramite single sign-on.',
	'localLogin.confirmOffUnlinked':
		"Questi account non hanno un collegamento single sign-on e non potranno accedere finché non ne collegano uno o non riattivi l'accesso con password:",
	'localLogin.confirmOffSignup':
		'La registrazione pubblica è attiva. I nuovi account creati così potranno accedere solo tramite single sign-on o dopo il collegamento.',
	'localLogin.confirmOffSessions': 'Le sessioni già aperte non vengono chiuse.',
	'localLogin.confirmOffUrl': 'Riceverai un URL di accesso di emergenza da salvare in un posto fuori da BookShelf.',
	'localLogin.rotateTitle': "Rigenera l'URL di accesso di emergenza",
	'localLogin.rotating': 'Rigenerazione...',
	'localLogin.rotateBody':
		"L'URL di emergenza attuale smette subito di funzionare, comprese le finestre di accesso di emergenza già aperte. Copia quello nuovo prima di chiudere questa pagina.",

	'confirmDialog.working': 'In corso...',
	'confirmDialog.closeDialog': 'Chiudi la finestra'
};
