/** Journal des mises en ligne (/version.json), la plus récente en premier. */
export type VersionPubliee = {
  version: string;
  obligatoire?: boolean;
  titre?: string;
  points?: string[];
};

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

/** Délai laissé avant une mise à jour obligatoire. */
export const DELAI_OBLIGATOIRE_MS = 10 * 60 * 1000;

export function compteARebours(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}
