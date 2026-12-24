/**
 * Modules des offres SaaS : rattachement des droits (permission objet:action) et des états
 * standards à un module commercial. Un droit dont le module n'est pas inclus dans l'offre du
 * client est retiré à la résolution de l'acteur : l'API le refuse et l'interface masque les
 * menus correspondants. Les droits non listés relèvent du socle (inclus dans toutes les offres).
 *
 * Codes de modules : voir saas.offre.modules (migration V044).
 */
export const MODULE_PAR_OBJET: Readonly<Record<string, string>> = {
  // Comptabilité et fiscalité
  'cloture-exercice': 'COMPTABILITE',
  ecriture: 'COMPTABILITE',
  exercice: 'COMPTABILITE',
  'export-comptable': 'COMPTABILITE',
  'operation-valorisation': 'COMPTABILITE',
  'parametre-comptable': 'COMPTABILITE',
  periode: 'COMPTABILITE',
  'plan-amortissement': 'COMPTABILITE',
  'rapprochement-comptable': 'COMPTABILITE',
  reouverture: 'COMPTABILITE',
  'schema-comptable': 'COMPTABILITE',
  'traitement-dotation': 'COMPTABILITE',
  // Réforme et sorties
  'avis-reforme': 'SORTIE',
  'dossier-sortie': 'SORTIE',
  'perte-vol': 'SORTIE',
  'pv-reforme': 'SORTIE',
  sortie: 'SORTIE',
  // Maintenance (GMAO)
  incident: 'MAINTENANCE',
  'ordre-travail': 'MAINTENANCE',
  'plan-maintenance': 'MAINTENANCE',
  // Flotte, immobilier, assurances, consolidation
  'exploitation-vehicule': 'FLOTTE',
  immobilier: 'IMMOBILIER',
  assurance: 'ASSURANCE',
  consolidation: 'CONSOLIDATION',
  // Clés d'accès à l'API pour les logiciels tiers
  'cle-api': 'API_BI',
  // Passation de service entre comptables-matières (EF-PUB-02)
  passation: 'COMPTABILITE_MATIERES',
};

/** Droits précis rattachés à un module (l'objet restant au socle pour ses autres actions). */
export const MODULE_PAR_PERMISSION: Readonly<Record<string, string>> = {
  'bien:lire-valorisation': 'COMPTABILITE',
};

/** États standards (E01–E21) réservés à un module ; les autres relèvent du socle. */
export const MODULE_PAR_ETAT: Readonly<Record<string, string>> = {
  E02: 'COMPTABILITE',
  E03: 'COMPTABILITE',
  E04: 'COMPTABILITE',
  E19: 'COMPTABILITE',
  E20: 'COMPTABILITE',
  E21: 'COMPTABILITE',
  E06: 'SORTIE',
  E11: 'MAINTENANCE',
  E12: 'MAINTENANCE',
  E17: 'MAINTENANCE',
  E13: 'FLOTTE',
  E14: 'COMPTABILITE_MATIERES',
  E15: 'COMPTABILITE_MATIERES',
};

/** Libellés commerciaux (écran Abonnement, messages d'erreur). */
export const LIBELLES_MODULES: Readonly<Record<string, string>> = {
  COMPTABILITE: 'Comptabilité, amortissements et liasse fiscale',
  SORTIE: 'Réforme, cessions et pertes',
  MAINTENANCE: 'Maintenance (GMAO)',
  FLOTTE: 'Flotte automobile',
  IMMOBILIER: 'Immobilier et baux',
  ASSURANCE: 'Assurances et sinistres',
  CONSOLIDATION: 'Consolidation de groupe',
  API_BI: 'API et connecteur BI',
  COMPTABILITE_MATIERES: 'Comptabilité-matières (UEMOA)',
};

/** Module dont relève une permission, ou null si elle relève du socle. */
export function moduleDePermission(permission: string): string | null {
  const precis = MODULE_PAR_PERMISSION[permission];
  if (precis) return precis;
  const objet = permission.split(':')[0] ?? '';
  return MODULE_PAR_OBJET[objet] ?? null;
}

/**
 * Modules autorisés par entité : null = pas d'abonnement SaaS (pilote, instance dédiée) →
 * aucune restriction.
 */
export type ModulesParEntite = ReadonlyMap<string, ReadonlySet<string> | null>;

export function permissionAutorisee(
  permission: string,
  entiteId: string,
  modules: ModulesParEntite,
): boolean {
  const module = moduleDePermission(permission);
  if (!module) return true;
  const inclus = modules.get(entiteId);
  return inclus === null || inclus === undefined || inclus.has(module);
}

export function filtrerParOffre<T extends { permission: string; entiteId: string }>(
  permissions: readonly T[],
  modules: ModulesParEntite,
): T[] {
  return permissions.filter((p) => permissionAutorisee(p.permission, p.entiteId, modules));
}

export function etatAutorise(codeEtat: string, modules: ReadonlySet<string> | null | undefined): boolean {
  const module = MODULE_PAR_ETAT[codeEtat];
  return !module || modules === null || modules === undefined || modules.has(module);
}
