import type { InventairePoste } from './inventaire-poste.js';
import type { SanteMachine } from './regles-sante.js';

/** Début du bloc écrit par SIGP dans la description d'un bien : ce qui suit est remplacé à chaque mise à jour. */
export const MARQUE_FICHE_TECHNIQUE = 'Relevé par l’agent SIGP';

/** Taille maximale de la description d'un bien gardée par SIGP. */
const LONGUEUR_MAX = 4000;

const TYPES_MACHINE: Record<string, string> = {
  PORTABLE: 'Ordinateur portable',
  FIXE: 'Ordinateur de bureau',
  TOUT_EN_UN: 'Ordinateur tout-en-un',
  SERVEUR: 'Serveur',
  TABLETTE: 'Tablette',
};

const SANTE_DISQUE: Record<string, string> = {
  healthy: 'bon état',
  warning: 'fatigué',
  unhealthy: 'défaillant',
};

export interface SourceFicheTechnique {
  fabricant: string | null;
  modele: string | null;
  numeroSerie: string | null;
  systeme: string | null;
  dernierReleveLe: string | null;
  sante: SanteMachine | null;
  inventaire: (InventairePoste & { recuLe: string }) | null;
}

const nombre = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
const go = (n: number | null | undefined) => (n == null ? null : `${nombre(n)} Go`);
const jour = (iso: string) =>
  new Date(iso).toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  });
const net = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const joindre = (morceaux: (string | null | undefined | false)[], separateur = ', ') =>
  morceaux.filter((m): m is string => !!m && m.trim() !== '').join(separateur);

/**
 * Fiche technique d'un ordinateur, en clair, à reprendre dans la description du bien : ce que
 * l'agent SIGP a relevé (identité, système, processeur, mémoire, disques, lecteurs, batterie…).
 */
export function ficheTechnique(s: SourceFicheTechnique): string | null {
  const m = s.inventaire?.materiel ?? null;
  const sys = s.inventaire?.systeme ?? null;
  const lignes: string[] = [];

  const machine = joindre([m?.type ? TYPES_MACHINE[m.type] : null, net(s.fabricant), net(s.modele)], ' ');
  if (machine) lignes.push(machine);
  if (s.numeroSerie) lignes.push(`N° de série : ${net(s.numeroSerie)}`);

  const systeme = sys?.nom
    ? joindre([net(sys.nom), sys.version ? `version ${net(sys.version)}` : null, sys.architecture], ', ')
    : net(s.systeme);
  if (systeme) lignes.push(`Système : ${systeme}`);

  for (const p of m?.processeurs ?? []) {
    const detail = joindre([p.coeurs ? `${p.coeurs} cœurs` : null, p.threads ? `${p.threads} fils` : null]);
    lignes.push(`Processeur : ${net(p.nom)}${detail ? ` (${detail})` : ''}`);
  }

  const memoire = go(m?.memoire.totaleGo ?? s.sante?.memoireGo ?? null);
  if (memoire) lignes.push(`Mémoire : ${memoire}`);

  // Disques : l'état de santé quand il est connu, sinon ce que dit l'inventaire.
  const disquesSante = s.sante?.disques ?? [];
  if (disquesSante.length > 0) {
    for (const d of disquesSante) {
      const etat = d.sante ? (SANTE_DISQUE[d.sante.toLowerCase()] ?? d.sante) : null;
      lignes.push(
        `Disque ${net(d.nom)} : ${joindre([
          d.type,
          go(d.tailleGo),
          etat,
          d.usurePourcent != null ? `usure ${nombre(d.usurePourcent)} %` : null,
          d.predictionPanne ? 'panne annoncée' : null,
        ])}`,
      );
    }
  } else {
    for (const d of m?.disques ?? []) {
      lignes.push(`Disque ${net(d.nom)} : ${joindre([d.type, go(d.tailleGo)])}`);
    }
  }

  for (const v of s.sante?.volumes ?? []) {
    lignes.push(`Lecteur ${v.lettre} : ${go(v.libreGo)} libres sur ${go(v.tailleGo)}`);
  }

  const batterie = s.sante?.batterie;
  if (batterie && batterie.capaciteConcueMwh > 0) {
    const pourcent = Math.round((batterie.capacitePleineMwh / batterie.capaciteConcueMwh) * 100);
    lignes.push(`Batterie : ${pourcent} % de sa charge d’origine`);
  }

  for (const c of m?.cartesGraphiques ?? []) {
    lignes.push(`Carte graphique : ${net(c.nom)}`);
  }
  for (const e of m?.ecrans ?? []) {
    const nom = joindre([net(e.fabricant), net(e.modele)], ' ');
    if (nom) lignes.push(`Écran : ${nom}${e.numeroSerie ? ` (n° de série ${net(e.numeroSerie)})` : ''}`);
  }

  if (lignes.length === 0) return null;
  const date = s.inventaire?.recuLe ?? s.dernierReleveLe;
  return `${MARQUE_FICHE_TECHNIQUE}${date ? ` le ${jour(date)}` : ''} :\n${lignes.map((l) => `- ${l}`).join('\n')}`;
}

/**
 * Met la fiche technique dans la description : le texte écrit par une personne est gardé, l'ancien
 * relevé de l'agent (toujours à la fin) est remplacé par le nouveau.
 */
export function fusionnerDescription(ancienne: string | null, fiche: string): string {
  const garde = (ancienne ?? '').split(MARQUE_FICHE_TECHNIQUE)[0]!.trimEnd();
  const texte = garde ? `${garde}\n\n${fiche}` : fiche;
  return texte.slice(0, LONGUEUR_MAX);
}
