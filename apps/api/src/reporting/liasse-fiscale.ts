/**
 * États préparatoires à la liasse fiscale SYSCOHADA révisé (DSF) — notes annexes :
 *  - Note 3A : immobilisations brutes (E19)
 *  - Note 3C : amortissements (E20)
 *  - Note 3D : plus-values et moins-values de cession (E21)
 *
 * Le calcul est fait ici, en fonctions pures, à partir d'une ligne par bien remontée par SQL
 * (RapportsService.lignesLiasse). Montants traités en centimes entiers pour éviter les erreurs
 * d'arrondi des flottants.
 *
 * Limites connues (à valider avec l'expert-comptable) :
 *  - la correspondance compte → poste DSF suit la classe 2 SYSCOHADA révisé (voir POSTES) ;
 *  - virements de poste à poste et réévaluations ne sont pas isolés : ils restent dans
 *    « acquisitions » / valeur d'origine courante ;
 *  - les dépréciations (comptes 29) ne figurent pas dans la note 3C.
 */

/** Ligne par bien, telle que remontée par la requête SQL (montants en texte numeric). */
export interface LigneBienLiasse {
  compte: string | null;
  code_bien: string;
  libelle: string;
  mode_entree: string;
  date_entree: string; // YYYY-MM-DD
  valeur_origine: string;
  /** Sortie validée dans l'exercice ou après (null si le bien est toujours présent). */
  date_sortie: string | null;
  mode_sortie: string | null;
  sortie_valeur_brute: string | null;
  sortie_cumul_amortissements: string | null;
  sortie_vnc: string | null;
  sortie_prix_cession: string | null;
  sortie_calcul_resultat: boolean | null;
  /** cumul_initial de la 1ʳᵉ version du plan (reprise initiale, transfert entrant). */
  cumul_initial: string;
  /** Dotations comptabilisées dont la période finit avant l'ouverture de l'exercice. */
  dotations_avant: string;
  /** Dotations comptabilisées dont la période finit dans l'exercice. */
  dotations_exercice: string;
}

export interface LigneNote3A {
  poste: string;
  compte: string;
  ouverture: number;
  augmentations: number;
  diminutions: number;
  cloture: number;
}

export interface LigneNote3C {
  poste: string;
  compte: string;
  ouverture: number;
  cumulRepris: number;
  dotations: number;
  diminutions: number;
  cloture: number;
}

export interface LigneNote3D {
  poste: string;
  compte: string;
  code_bien: string;
  libelle: string;
  date_entree: string;
  date_sortie: string;
  mode_sortie: string;
  valeurBrute: number;
  amortissements: number;
  vnc: number;
  prixCession: number;
  plusValue: number;
  moinsValue: number;
}

export const COMPTE_NON_PARAMETRE = 'NON_PARAMETRE';

/**
 * Postes de la note 3A, du plus spécifique au plus général (premier préfixe qui correspond).
 * Classe 2 SYSCOHADA révisé.
 */
const POSTES: ReadonlyArray<{ prefixes: readonly string[]; libelle: string }> = [
  { prefixes: ['211'], libelle: 'Frais de développement et de prospection' },
  { prefixes: ['212', '213', '214'], libelle: 'Brevets, licences, logiciels et droits similaires' },
  { prefixes: ['215', '216'], libelle: 'Fonds commercial et droit au bail' },
  { prefixes: ['219'], libelle: 'Avances et acomptes sur immobilisations incorporelles' },
  { prefixes: ['21'], libelle: 'Autres immobilisations incorporelles' },
  { prefixes: ['22'], libelle: 'Terrains' },
  { prefixes: ['234', '235', '238'], libelle: 'Aménagements, agencements et installations' },
  { prefixes: ['239'], libelle: 'Avances et acomptes sur immobilisations corporelles' },
  { prefixes: ['23'], libelle: 'Bâtiments' },
  { prefixes: ['245'], libelle: 'Matériel de transport' },
  { prefixes: ['24'], libelle: 'Matériel, mobilier et actifs biologiques' },
  { prefixes: ['25'], libelle: 'Avances et acomptes versés sur immobilisations' },
  { prefixes: ['26', '27'], libelle: 'Immobilisations financières' },
];

export function posteSyscohada(compte: string | null): string {
  if (!compte || compte === COMPTE_NON_PARAMETRE) return 'Compte non paramétré';
  for (const poste of POSTES) {
    if (poste.prefixes.some((p) => compte.startsWith(p))) return poste.libelle;
  }
  return 'Autres (hors postes DSF)';
}

/** "1234.5" → 123450 centimes. */
export function centimes(valeur: string | null | undefined): number {
  if (valeur === null || valeur === undefined || valeur === '') return 0;
  return Math.round(Number(valeur) * 100);
}

export function montant(cts: number): string {
  const signe = cts < 0 ? '-' : '';
  const abs = Math.abs(cts);
  return `${signe}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

interface SituationBien {
  compte: string;
  presentOuverture: boolean;
  sortiDansExercice: boolean;
  brut: number;
}

function situation(l: LigneBienLiasse, debut: string, fin: string): SituationBien {
  const sortiDansExercice = l.date_sortie !== null && l.date_sortie >= debut && l.date_sortie <= fin;
  const brut =
    sortiDansExercice && l.sortie_valeur_brute !== null
      ? centimes(l.sortie_valeur_brute)
      : centimes(l.valeur_origine);
  return {
    compte: l.compte ?? COMPTE_NON_PARAMETRE,
    presentOuverture: l.date_entree < debut,
    sortiDansExercice,
    brut,
  };
}

function trierParCompte<T extends { compte: string }>(lignes: Iterable<T>): T[] {
  return [...lignes].sort((a, b) => a.compte.localeCompare(b.compte));
}

/** Biens pertinents : entrés au plus tard à la clôture, non sortis avant l'ouverture. */
function pertinent(l: LigneBienLiasse, debut: string, fin: string): boolean {
  if (l.date_entree > fin) return false;
  if (l.date_sortie !== null && l.date_sortie < debut) return false;
  return true;
}

export function calculerNote3A(lignes: LigneBienLiasse[], debut: string, fin: string): LigneNote3A[] {
  const parCompte = new Map<string, LigneNote3A>();
  for (const l of lignes) {
    if (!pertinent(l, debut, fin)) continue;
    const s = situation(l, debut, fin);
    let ligne = parCompte.get(s.compte);
    if (!ligne) {
      ligne = {
        poste: posteSyscohada(s.compte),
        compte: s.compte,
        ouverture: 0,
        augmentations: 0,
        diminutions: 0,
        cloture: 0,
      };
      parCompte.set(s.compte, ligne);
    }
    if (s.presentOuverture) ligne.ouverture += s.brut;
    else ligne.augmentations += s.brut;
    if (s.sortiDansExercice) ligne.diminutions += s.brut;
  }
  for (const ligne of parCompte.values()) {
    ligne.cloture = ligne.ouverture + ligne.augmentations - ligne.diminutions;
  }
  return trierParCompte(parCompte.values());
}

export function calculerNote3C(lignes: LigneBienLiasse[], debut: string, fin: string): LigneNote3C[] {
  const parCompte = new Map<string, LigneNote3C>();
  for (const l of lignes) {
    if (!pertinent(l, debut, fin)) continue;
    const s = situation(l, debut, fin);
    let ligne = parCompte.get(s.compte);
    if (!ligne) {
      ligne = {
        poste: posteSyscohada(s.compte),
        compte: s.compte,
        ouverture: 0,
        cumulRepris: 0,
        dotations: 0,
        diminutions: 0,
        cloture: 0,
      };
      parCompte.set(s.compte, ligne);
    }
    const anterieur = centimes(l.cumul_initial) + centimes(l.dotations_avant);
    const ouverture = s.presentOuverture ? anterieur : 0;
    // Bien entré dans l'exercice : son cumul antérieur (reprise, transfert) est une augmentation.
    const repris = s.presentOuverture ? 0 : anterieur;
    const dotations = centimes(l.dotations_exercice);
    // Sortie : tout le cumul du bien quitte le tableau (la note 3D en donne le détail).
    const diminutions = s.sortiDansExercice ? ouverture + repris + dotations : 0;
    ligne.ouverture += ouverture;
    ligne.cumulRepris += repris;
    ligne.dotations += dotations;
    ligne.diminutions += diminutions;
  }
  for (const ligne of parCompte.values()) {
    ligne.cloture = ligne.ouverture + ligne.cumulRepris + ligne.dotations - ligne.diminutions;
  }
  return trierParCompte(parCompte.values());
}

/** Modes de sortie sans résultat (transfert sortant, restitution) : hors note 3D. */
export function calculerNote3D(lignes: LigneBienLiasse[], debut: string, fin: string): LigneNote3D[] {
  const resultat: LigneNote3D[] = [];
  for (const l of lignes) {
    if (!l.date_sortie || l.date_sortie < debut || l.date_sortie > fin) continue;
    if (l.sortie_calcul_resultat === false) continue;
    const compte = l.compte ?? COMPTE_NON_PARAMETRE;
    const valeurBrute = centimes(l.sortie_valeur_brute ?? l.valeur_origine);
    const amortissements = centimes(l.sortie_cumul_amortissements);
    const vnc = l.sortie_vnc !== null ? centimes(l.sortie_vnc) : valeurBrute - amortissements;
    const prixCession = centimes(l.sortie_prix_cession);
    const ecart = prixCession - vnc;
    resultat.push({
      poste: posteSyscohada(compte),
      compte,
      code_bien: l.code_bien,
      libelle: l.libelle,
      date_entree: l.date_entree,
      date_sortie: l.date_sortie,
      mode_sortie: l.mode_sortie ?? '',
      valeurBrute,
      amortissements,
      vnc,
      prixCession,
      plusValue: ecart > 0 ? ecart : 0,
      moinsValue: ecart < 0 ? -ecart : 0,
    });
  }
  return resultat.sort(
    (a, b) => a.compte.localeCompare(b.compte) || a.date_sortie.localeCompare(b.date_sortie),
  );
}

function total<T>(lignes: T[], champ: (l: T) => number): number {
  return lignes.reduce((s, l) => s + champ(l), 0);
}

type Cellule = string;
const csv = (v: Cellule): string => (/[;"\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
const ligneCsv = (cellules: Cellule[]): string => cellules.map(csv).join(';');

export function note3ACsv(lignes: LigneNote3A[], exercice: number): string {
  const corps = [
    ligneCsv([
      'poste',
      'compte',
      'brut_ouverture',
      'augmentations',
      'diminutions',
      'brut_cloture',
      'exercice',
    ]),
    ...lignes.map((l) =>
      ligneCsv([
        l.poste,
        l.compte,
        montant(l.ouverture),
        montant(l.augmentations),
        montant(l.diminutions),
        montant(l.cloture),
        String(exercice),
      ]),
    ),
    ligneCsv([
      'TOTAL',
      '',
      montant(total(lignes, (l) => l.ouverture)),
      montant(total(lignes, (l) => l.augmentations)),
      montant(total(lignes, (l) => l.diminutions)),
      montant(total(lignes, (l) => l.cloture)),
      String(exercice),
    ]),
  ];
  return `${corps.join('\n')}\n`;
}

export function note3CCsv(lignes: LigneNote3C[], exercice: number): string {
  const corps = [
    ligneCsv([
      'poste',
      'compte_immobilisation',
      'amortissements_ouverture',
      'cumul_repris_entrees',
      'dotations_exercice',
      'diminutions_sorties',
      'amortissements_cloture',
      'exercice',
    ]),
    ...lignes.map((l) =>
      ligneCsv([
        l.poste,
        l.compte,
        montant(l.ouverture),
        montant(l.cumulRepris),
        montant(l.dotations),
        montant(l.diminutions),
        montant(l.cloture),
        String(exercice),
      ]),
    ),
    ligneCsv([
      'TOTAL',
      '',
      montant(total(lignes, (l) => l.ouverture)),
      montant(total(lignes, (l) => l.cumulRepris)),
      montant(total(lignes, (l) => l.dotations)),
      montant(total(lignes, (l) => l.diminutions)),
      montant(total(lignes, (l) => l.cloture)),
      String(exercice),
    ]),
  ];
  return `${corps.join('\n')}\n`;
}

export function note3DCsv(lignes: LigneNote3D[], exercice: number): string {
  const corps = [
    ligneCsv([
      'poste',
      'compte',
      'code_bien',
      'libelle',
      'date_entree',
      'date_sortie',
      'mode_sortie',
      'valeur_brute',
      'amortissements',
      'vnc',
      'prix_cession',
      'plus_value',
      'moins_value',
      'exercice',
    ]),
    ...lignes.map((l) =>
      ligneCsv([
        l.poste,
        l.compte,
        l.code_bien,
        l.libelle,
        l.date_entree,
        l.date_sortie,
        l.mode_sortie,
        montant(l.valeurBrute),
        montant(l.amortissements),
        montant(l.vnc),
        montant(l.prixCession),
        montant(l.plusValue),
        montant(l.moinsValue),
        String(exercice),
      ]),
    ),
    ligneCsv([
      'TOTAL',
      '',
      '',
      '',
      '',
      '',
      '',
      montant(total(lignes, (l) => l.valeurBrute)),
      montant(total(lignes, (l) => l.amortissements)),
      montant(total(lignes, (l) => l.vnc)),
      montant(total(lignes, (l) => l.prixCession)),
      montant(total(lignes, (l) => l.plusValue)),
      montant(total(lignes, (l) => l.moinsValue)),
      String(exercice),
    ]),
  ];
  return `${corps.join('\n')}\n`;
}
