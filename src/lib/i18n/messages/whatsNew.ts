/** The "What's New" dialog shown after an update */
export const en = {
	'whatsNew.title': "What's New",
	'whatsNew.dontShowAgain': "Don't show again for this version",
	'whatsNew.viewChangelog': 'View full changelog',
	'whatsNew.gotIt': 'Got it!',
	// Standard changelog section headings; any other heading is shown as written
	'whatsNew.section.added': 'Added',
	'whatsNew.section.changed': 'Changed',
	'whatsNew.section.fixed': 'Fixed',
	'whatsNew.section.removed': 'Removed',
	'whatsNew.section.deprecated': 'Deprecated',
	'whatsNew.section.security': 'Security'
} as const;

export const it: Record<keyof typeof en, string> = {
	'whatsNew.title': 'Novità',
	'whatsNew.dontShowAgain': 'Non mostrare più per questa versione',
	'whatsNew.viewChangelog': 'Vedi tutte le modifiche',
	'whatsNew.gotIt': 'Ho capito',
	'whatsNew.section.added': 'Aggiunte',
	'whatsNew.section.changed': 'Modifiche',
	'whatsNew.section.fixed': 'Correzioni',
	'whatsNew.section.removed': 'Rimozioni',
	'whatsNew.section.deprecated': 'Deprecazioni',
	'whatsNew.section.security': 'Sicurezza'
};

export const fr: Record<keyof typeof en, string> = {
	'whatsNew.title': 'Nouveautés',
	'whatsNew.dontShowAgain': 'Ne plus afficher pour cette version',
	'whatsNew.viewChangelog': 'Voir le journal des modifications complet',
	'whatsNew.gotIt': "J'ai compris !",
	'whatsNew.section.added': 'Ajouts',
	'whatsNew.section.changed': 'Modifications',
	'whatsNew.section.fixed': 'Corrections',
	'whatsNew.section.removed': 'Suppressions',
	'whatsNew.section.deprecated': 'Obsolescences',
	'whatsNew.section.security': 'Sécurité'
};

export const de: Record<keyof typeof en, string> = {
	'whatsNew.title': 'Neuigkeiten',
	'whatsNew.dontShowAgain': 'Für diese Version nicht mehr anzeigen',
	'whatsNew.viewChangelog': 'Vollständiges Änderungsprotokoll anzeigen',
	'whatsNew.gotIt': 'Verstanden!',
	'whatsNew.section.added': 'Hinzugefügt',
	'whatsNew.section.changed': 'Geändert',
	'whatsNew.section.fixed': 'Behoben',
	'whatsNew.section.removed': 'Entfernt',
	'whatsNew.section.deprecated': 'Veraltet',
	'whatsNew.section.security': 'Sicherheit'
};
