/**
 * Droits qu'une clé d'accès peut recevoir (moindre privilège).
 *
 * Un logiciel tiers lit et alimente les données ; il ne prend pas de décision à la place d'une
 * personne. Restent donc toujours humains :
 *   - les validations, approbations, signatures, clôtures et arbitrages ;
 *   - l'administration des comptes, des droits, des circuits et de la sécurité ;
 *   - les données personnelles, la piste d'audit et l'export intégral de l'espace ;
 *   - la gestion des clés elles-mêmes (une clé ne peut pas créer d'autre clé).
 */
const OBJETS_INTERDITS: ReadonlySet<string> = new Set([
  'agent-sigp',
  'attestation',
  'attribution',
  'audit',
  'auto-declaration',
  'circuit',
  'cle-api',
  'cloture-exercice',
  'delegation',
  'donnees-personnelles',
  'export-reversibilite',
  'habilitation',
  'masque-code',
  'parametre-comptable',
  'parametre-entite',
  'parametre-technique',
  'passation',
  'portail',
  'profil',
  'reouverture',
  'synchronisation',
  'utilisateur',
]);

const ACTIONS_INTERDITES: ReadonlySet<string> = new Set([
  'administrer',
  'annuler',
  'approuver',
  'arbitrer',
  'autoriser-chargement',
  'cloturer',
  'creer-pour-tiers',
  'declasser',
  'deverrouiller',
  'emettre',
  'ouvrir',
  'qualifier',
  'recueillir-signature',
  'signer',
  'suspendre',
  'valider',
  'valider-sans-impact',
  'valider-totaux',
  'valider-valeur',
  'verifier-integrite',
]);

/** Actions qui consultent sans rien modifier (choix « Consulter seulement » à la création). */
const ACTIONS_LECTURE: ReadonlySet<string> = new Set([
  'consulter',
  'exporter',
  'lire',
  'lire-valorisation',
  'produire',
  'simuler',
  'telecharger',
]);

function decouper(permission: string): [objet: string, action: string] {
  const separateur = permission.indexOf(':');
  return separateur < 0
    ? [permission, '']
    : [permission.slice(0, separateur), permission.slice(separateur + 1)];
}

/** Ce droit peut-il être confié à une clé d'accès ? */
export function droitOuvertAuxCles(permission: string): boolean {
  const [objet, action] = decouper(permission);
  return objet !== '' && action !== '' && !OBJETS_INTERDITS.has(objet) && !ACTIONS_INTERDITES.has(action);
}

export function droitDeLecture(permission: string): boolean {
  return ACTIONS_LECTURE.has(decouper(permission)[1]);
}
