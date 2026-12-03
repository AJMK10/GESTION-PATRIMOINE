/**
 * Aide au paramétrage — plan SYSCOHADA révisé (OHADA), comptes usuels
 * immobilisations. À adapter au plan de comptes de la société (RG-CPT-09 / F-CPT-05) :
 * ces valeurs sont un catalogue d’aide, pas un schéma figé en base.
 */

export type RoleCompteSyscohada = 'immobilisation' | 'amortissement' | 'dotation' | 'depreciation';

export type CompteSyscohada = {
  code: string;
  libelle: string;
  role: RoleCompteSyscohada;
};

/** Comptes d’immobilisation (classe 2) les plus utilisés en gestion de patrimoine. */
export const COMPTES_IMMOBILISATION: CompteSyscohada[] = [
  { code: '211', libelle: 'Frais d’établissement', role: 'immobilisation' },
  { code: '213', libelle: 'Brevets, licences, concessions', role: 'immobilisation' },
  { code: '214', libelle: 'Logiciels', role: 'immobilisation' },
  { code: '215', libelle: 'Fonds commercial', role: 'immobilisation' },
  { code: '218', libelle: 'Autres immobilisations incorporelles', role: 'immobilisation' },
  { code: '221', libelle: 'Terrains', role: 'immobilisation' },
  { code: '222', libelle: 'Terrains de gisement', role: 'immobilisation' },
  { code: '231', libelle: 'Bâtiments industriels, agricoles et administratifs', role: 'immobilisation' },
  { code: '232', libelle: 'Installations techniques', role: 'immobilisation' },
  { code: '233', libelle: 'Agencements et aménagements de bâtiments', role: 'immobilisation' },
  {
    code: '234',
    libelle: 'Installations générales, agencements, aménagements divers',
    role: 'immobilisation',
  },
  { code: '235', libelle: 'Agencements de bureaux', role: 'immobilisation' },
  { code: '237', libelle: 'Installations à caractère social', role: 'immobilisation' },
  { code: '241', libelle: 'Matériel et outillage industriel et commercial', role: 'immobilisation' },
  { code: '242', libelle: 'Matériel et outillage agricole', role: 'immobilisation' },
  { code: '2441', libelle: 'Matériel informatique', role: 'immobilisation' },
  { code: '2442', libelle: 'Matériel de bureau', role: 'immobilisation' },
  { code: '2443', libelle: 'Mobilier de bureau', role: 'immobilisation' },
  { code: '2451', libelle: 'Matériel automobile', role: 'immobilisation' },
  { code: '2452', libelle: 'Matériel aéronautique', role: 'immobilisation' },
  { code: '2453', libelle: 'Matériel fluvial ou maritime', role: 'immobilisation' },
  { code: '2454', libelle: 'Matériel ferroviaire', role: 'immobilisation' },
  { code: '2458', libelle: 'Autres matériels de transport', role: 'immobilisation' },
  { code: '246', libelle: 'Matériel et mobilier social / hospitalier', role: 'immobilisation' },
  { code: '248', libelle: 'Autres immobilisations corporelles', role: 'immobilisation' },
  { code: '251', libelle: 'Avances et acomptes versés sur immobilisations', role: 'immobilisation' },
];

/** Dotations aux amortissements (classe 68). */
export const COMPTES_DOTATION: CompteSyscohada[] = [
  { code: '6811', libelle: 'Dotations — immobilisations incorporelles', role: 'dotation' },
  { code: '6812', libelle: 'Dotations — immobilisations corporelles', role: 'dotation' },
  { code: '6813', libelle: 'Dotations — immobilisations mises en concession', role: 'dotation' },
];

export type SuggestionCategorie = {
  compteImmobilisation: string;
  compteAmortissement: string;
  compteDotation: string;
  compteDepreciation: string;
  methode: 'LINEAIRE' | 'DEGRESSIF' | 'UNITES_OEUVRE' | 'NON_AMORTISSABLE';
  dureeMois: number | null;
};

const SUGGESTIONS_PAR_TYPE: Record<string, SuggestionCategorie> = {
  INFORMATIQUE: {
    compteImmobilisation: '2441',
    compteAmortissement: '28441',
    compteDotation: '6812',
    compteDepreciation: '29441',
    methode: 'LINEAIRE',
    dureeMois: 36,
  },
  MOBILIER: {
    compteImmobilisation: '2443',
    compteAmortissement: '28443',
    compteDotation: '6812',
    compteDepreciation: '29443',
    methode: 'LINEAIRE',
    dureeMois: 60,
  },
  VEHICULE: {
    compteImmobilisation: '2451',
    compteAmortissement: '28451',
    compteDotation: '6812',
    compteDepreciation: '29451',
    methode: 'LINEAIRE',
    dureeMois: 60,
  },
  IMMOBILIER: {
    compteImmobilisation: '231',
    compteAmortissement: '2831',
    compteDotation: '6812',
    compteDepreciation: '2931',
    methode: 'LINEAIRE',
    dureeMois: 240,
  },
  TECHNIQUE: {
    compteImmobilisation: '241',
    compteAmortissement: '2841',
    compteDotation: '6812',
    compteDepreciation: '2941',
    methode: 'LINEAIRE',
    dureeMois: 60,
  },
  INCORPOREL: {
    compteImmobilisation: '214',
    compteAmortissement: '2814',
    compteDotation: '6811',
    compteDepreciation: '2914',
    methode: 'LINEAIRE',
    dureeMois: 36,
  },
};

/** Terrains : non amortissables (sauf cas particuliers). */
export const SUGGESTION_TERRAIN: SuggestionCategorie = {
  compteImmobilisation: '221',
  compteAmortissement: '',
  compteDotation: '',
  compteDepreciation: '2921',
  methode: 'NON_AMORTISSABLE',
  dureeMois: null,
};

/** Dérive 28xx / 29xx à partir du compte d’immobilisation (ex. 2441 → 28441 / 29441). */
export function comptesLies(compteImmobilisation: string): {
  amortissement: string;
  depreciation: string;
  dotation: string;
} {
  const code = compteImmobilisation.trim();
  if (!code) return { amortissement: '', depreciation: '', dotation: '' };
  if (code.startsWith('21')) {
    return {
      amortissement: `281${code.slice(2)}`,
      depreciation: `291${code.slice(2)}`,
      dotation: '6811',
    };
  }
  if (code.startsWith('22')) {
    return {
      amortissement: '',
      depreciation: `292${code.slice(2)}`,
      dotation: '',
    };
  }
  if (code.startsWith('23')) {
    return {
      amortissement: `283${code.slice(2)}`,
      depreciation: `293${code.slice(2)}`,
      dotation: '6812',
    };
  }
  if (code.startsWith('24') || code.startsWith('25')) {
    return {
      amortissement: `28${code}`,
      depreciation: `29${code}`,
      dotation: '6812',
    };
  }
  return {
    amortissement: `28${code}`,
    depreciation: `29${code}`,
    dotation: '6812',
  };
}

export function suggestionPourTypeBien(typeBien?: string | null): SuggestionCategorie {
  if (!typeBien) return SUGGESTIONS_PAR_TYPE.INFORMATIQUE!;
  return SUGGESTIONS_PAR_TYPE[typeBien] ?? SUGGESTIONS_PAR_TYPE.INFORMATIQUE!;
}

export function libelleCompte(code: string, role: RoleCompteSyscohada): string {
  const liste =
    role === 'immobilisation' ? COMPTES_IMMOBILISATION : role === 'dotation' ? COMPTES_DOTATION : [];
  const trouve = liste.find((c) => c.code === code);
  if (trouve) return `${trouve.code} — ${trouve.libelle}`;
  if (role === 'amortissement' && code) return `${code} — Amortissements cumulés`;
  if (role === 'depreciation' && code) return `${code} — Dépréciations`;
  return code;
}
