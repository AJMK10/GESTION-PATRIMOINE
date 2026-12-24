/**
 * Point d'une nouveauté : un texte pour tout le monde, ou un texte réservé aux personnes qui ont au
 * moins une des permissions indiquées (une fonction qui ne les concerne pas ne leur est pas annoncée).
 */
export type PointNouveaute = string | { texte: string; permissions?: string[] };

/** Journal des mises en ligne (/version.json), la plus récente en premier. */
export type VersionPubliee = {
  version: string;
  obligatoire?: boolean;
  titre?: string;
  points?: PointNouveaute[];
};

/** Nouveauté prête à afficher pour une personne donnée. */
export type NouveauteVisible = { version: string; titre?: string; points: string[] };

export type JournalVersions = { versions: VersionPubliee[] };

/** Versions publiées après `courante` (toutes si `courante` n'apparaît pas dans le journal). */
export function versionsApres(journal: JournalVersions, courante: string): VersionPubliee[] {
  const i = journal.versions.findIndex((v) => v.version === courante);
  return i < 0 ? journal.versions : journal.versions.slice(0, i);
}

/** Vrai si une des versions publiées depuis `courante` est un correctif obligatoire. */
export function miseAJourObligatoire(journal: JournalVersions, courante: string): boolean {
  return versionsApres(journal, courante).some((v) => v.obligatoire === true);
}

/**
 * Nouveautés à présenter après une mise à jour : versions publiées après `vue` (la dernière
 * version affichée sur ce navigateur), jusqu'à `courante` incluse.
 */
export function nouveautesDepuis(journal: JournalVersions, vue: string, courante: string): VersionPubliee[] {
  if (vue === courante) return [];
  const iCourante = journal.versions.findIndex((v) => v.version === courante);
  if (iCourante < 0) return [];
  const iVue = journal.versions.findIndex((v) => v.version === vue);
  const fin = iVue < 0 ? iCourante + 1 : iVue;
  return journal.versions.slice(iCourante, Math.max(fin, iCourante));
}

/** Au plus autant de versions décrites avant la mise à jour (une page restée ouverte très longtemps). */
export const NB_MAX_VERSIONS_APERCU = 5;

/**
 * Ce que la mise à jour apportera à la personne, montré AVANT qu'elle clique : versions publiées
 * après la sienne, limitées à ce qui la concerne selon ses droits.
 */
export function apercuAvantMiseAJour(
  journal: JournalVersions,
  courante: string,
  permissions: readonly string[] | null,
): NouveauteVisible[] {
  return nouveautesPour(versionsApres(journal, courante).slice(0, NB_MAX_VERSIONS_APERCU), permissions);
}

/** Délai laissé avant une mise à jour obligatoire. */
export const DELAI_OBLIGATOIRE_MS = 10 * 60 * 1000;

export function compteARebours(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Ne garde que ce qui concerne la personne : `permissions` null = droits inconnus (pas connectée),
 * seuls les points pour tout le monde restent. Une version sans point visible disparaît.
 */
export function nouveautesPour(
  versions: VersionPubliee[],
  permissions: readonly string[] | null,
): NouveauteVisible[] {
  const droits = new Set(permissions ?? []);
  return versions
    .map((v) => ({
      version: v.version,
      ...(v.titre ? { titre: v.titre } : {}),
      points: (v.points ?? []).flatMap((p) => {
        if (typeof p === 'string') return [p];
        if (!p.permissions?.length) return [p.texte];
        return p.permissions.some((d) => droits.has(d)) ? [p.texte] : [];
      }),
    }))
    .filter((v) => v.points.length > 0);
}

/** Étapes affichées pendant la mise à jour, avec le pourcentage atteint à la fin de chacune. */
export const ETAPES_MISE_A_JOUR = [
  { libelle: 'Préparation de la nouvelle version…', jusqua: 35 },
  { libelle: 'Installation…', jusqua: 85 },
  { libelle: 'Redémarrage de SIGP…', jusqua: 100 },
] as const;

/** Avance d'un pas vers la cible : rapide au début, ralentit en approchant (jamais au-delà). */
export function avancer(actuel: number, cible: number): number {
  if (actuel >= cible) return cible;
  return Math.min(cible, actuel + Math.max(0.6, (cible - actuel) * 0.12));
}
