/** Logique pure de la navigation latérale SIGP (TDD). */

export const NAV_GROUPES_DEFAUT: Record<string, boolean> = {
  acquisition: false,
  actifs: true,
  selfservice: false,
  inventaire: false,
  finances: true,
  maintenance: false,
  assurances: false,
  flotte: false,
  immobilier: false,
  services: false,
  referentiel: false,
  administration: false,
};

/** Groupes mutuellement exclusifs par section métier. */
export const NAV_SECTIONS_EXCLUSIVES = {
  patrimoine: ['acquisition', 'actifs', 'selfservice', 'inventaire'],
  finances: ['finances'],
  operations: ['maintenance', 'assurances', 'flotte', 'immobilier', 'services'],
  parametrage: ['referentiel', 'administration'],
} as const satisfies Record<string, readonly string[]>;

export const NAV_GROUPES_PAR_VUE = {
  acquisition: ['commandes', 'pieces-entree'],
  /** Biens est raccourci Principal — absent ici pour éviter le doublon. */
  actifs: ['etiquetage', 'iec'],
  selfservice: ['panier', 'portail'],
  inventaire: ['campagnes', 'dossiers-sortie', 'declarations-perte', 'sorties'],
  finances: ['exercices', 'ecritures', 'valorisation', 'dotations', 'rapprochements', 'schema-comptable'],
  maintenance: ['gmao', 'mro'],
  assurances: ['assurances', 'sinistres'],
  flotte: ['flotte', 'reservations', 'infractions'],
  immobilier: ['immeubles', 'occupations', 'baux', 'loyers', 'contentieux'],
  services: ['demandes-equipement', 'prets', 'consolidation'],
  referentiel: [
    'organisation',
    'axes-analytiques',
    'localisations',
    'nomenclature',
    'listes',
    'codification',
    'cycle-de-vie',
    'fournisseurs',
    'contrats',
    'agents',
  ],
  administration: [
    'imports',
    'utilisateurs',
    'circuits',
    'modeles-documents',
    'donnees-personnelles',
    'pipeline',
    'reprises',
    'connecteurs-bi',
  ],
} as const satisfies Record<string, readonly string[]>;

export function formaterBadgeCompteur(n: number): string | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n > 99) return '99+';
  return String(Math.floor(n));
}

export function vuesEnfantsActifs(): string[] {
  return [...NAV_GROUPES_PAR_VUE.actifs];
}

export function attributTitleNav(libelle: string, _sidebarReduite: boolean): string | undefined {
  const t = libelle.trim();
  return t.length > 0 ? t : undefined;
}

export function basculerGroupeExclusif(
  ouverts: Record<string, boolean>,
  id: string,
  freres: readonly string[],
): Record<string, boolean> {
  const etaitOuvert = Boolean(ouverts[id]);
  const suivant: Record<string, boolean> = { ...ouverts };
  for (const g of freres) {
    suivant[g] = false;
  }
  suivant[id] = !etaitOuvert;
  return suivant;
}

export function sectionPourGroupe(id: string): readonly string[] | null {
  for (const freres of Object.values(NAV_SECTIONS_EXCLUSIVES)) {
    if ((freres as readonly string[]).includes(id)) return freres;
  }
  return null;
}

export function groupePourVue(vue: string): string | null {
  for (const [groupe, vues] of Object.entries(NAV_GROUPES_PAR_VUE)) {
    if ((vues as readonly string[]).includes(vue)) return groupe;
  }
  return null;
}

export function aDuContenuVisible(items: readonly unknown[]): boolean {
  return items.some(Boolean);
}

export function cheminActifGroupe(vue: string, groupeId: string): boolean {
  return groupePourVue(vue) === groupeId;
}

export const NAV_SCROLL_KEY = 'sigp.nav.scroll.v1';

export function clampScroll(n: number): number {
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

export function doitAfficherFlyout(
  sidebarReduite: boolean,
  flyoutActif: string | null,
  groupeId: string,
): boolean {
  return sidebarReduite && flyoutActif === groupeId;
}

export function choisirFlyout(actuel: string | null, groupeId: string): string | null {
  return actuel === groupeId ? null : groupeId;
}
