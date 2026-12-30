import type { CSSProperties } from 'react';

type Teinte = 'bleu' | 'sarcelle' | 'vert' | 'ambre' | 'rouge' | 'violet' | 'indigo';

/** Une couleur par famille de pages : on reconnaît d'un coup d'œil de quoi parle une carte. */
const FAMILLES: Record<Exclude<Teinte, 'bleu'>, string[]> = {
  // Inventaire, lieux et étiquettes.
  sarcelle: [
    'campagnes',
    'etats',
    'etiquetage',
    'mobile',
    'codification',
    'localisations',
    'carte',
    'photos',
    'taches',
  ],
  // Argent et comptabilité.
  vert: [
    'comptabilite',
    'argent',
    'dotations',
    'ecritures',
    'rapprochements',
    'exercices',
    'schema-comptable',
    'valorisation',
    'axes-analytiques',
    'consolidation',
    'loyers',
    'hausse',
    'abonnement',
    'iec',
    'commandes',
    'pieces-entree',
    'fournisseurs',
    'offres',
  ],
  // Entretien, véhicules, demandes et alertes.
  ambre: [
    'gmao',
    'mro',
    'agent-sigp',
    'flotte',
    'reservations',
    'signalements-agents',
    'declarer',
    'demandes',
    'demandes-equipement',
    'temps',
    'cycle-de-vie',
    'pipeline',
    'notifications',
  ],
  // Sorties, pertes et risques.
  rouge: [
    'sorties',
    'dossiers-sortie',
    'declarations-perte',
    'vol',
    'sinistres',
    'infractions',
    'contentieux',
    'echec',
    'deconnexion',
  ],
  // Personnes, accès et réglages.
  violet: [
    'agents',
    'utilisateurs',
    'administrateur',
    'gestionnaire',
    'personne',
    'profil',
    'organisation',
    'service',
    'clients',
    'circuits',
    'cles-api',
    'donnees-personnelles',
    'parametres',
    'passations',
    'occupations',
  ],
  // Documents, rapports, données et aide.
  indigo: [
    'rapports',
    'modeles-documents',
    'imports',
    'reprises',
    'telecharger',
    'listes',
    'nomenclature',
    'historique',
    'connecteurs-bi',
    'contrats',
    'baux',
    'immeubles',
    'assurances',
    'tutoriel',
    'assistance',
    'rapide',
    'prets',
    'vide',
  ],
};

const TEINTES = new Map<string, Teinte>(
  Object.entries(FAMILLES).flatMap(([teinte, vues]) => vues.map((v) => [v, teinte as Teinte] as const)),
);

/** Couleur d'une page (bleu par défaut : les biens). */
export function teintePicto(vue: string): Teinte {
  return TEINTES.get(vue) ?? 'bleu';
}

/**
 * Icône d'une page : un dessin au trait par page, au nom de la page, dans public/pictos (Lucide).
 * Le dessin sert de masque : l'icône prend la couleur de sa famille (data-teinte), ou celle du
 * texte autour dans les boutons et les pastilles déjà colorées.
 */
export function Picto({ vue }: { vue: string }) {
  const image = `url(/pictos/${vue}.svg)`;
  const style: CSSProperties = { WebkitMaskImage: image, maskImage: image };
  return (
    <span className="picto" data-teinte={teintePicto(vue)} aria-hidden="true">
      <span className="picto-trait" style={style} />
    </span>
  );
}
