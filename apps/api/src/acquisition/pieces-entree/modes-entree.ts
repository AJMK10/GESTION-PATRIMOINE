import { ErreurMetier } from '@sigp/shared-kernel';

/** Correspondance type de pièce ↔ mode d'entrée (US-021 / US-022). */
export const TYPE_VERS_MODE: Record<string, string> = {
  PV_RECEPTION: 'ACHAT',
  PV_ACCEPTATION_DON: 'DON',
  ACTE_APPORT: 'APPORT',
  FICHE_PRODUCTION: 'PRODUCTION_IMMOBILISEE',
  BORDEREAU_TRANSFERT_ENTRANT: 'TRANSFERT_ENTRANT',
  CONTRAT_CREDIT_BAIL: 'CREDIT_BAIL',
  CONVENTION_MISE_A_DISPOSITION: 'MISE_A_DISPOSITION',
  PV_REGULARISATION: 'REGULARISATION_INVENTAIRE',
};

const MODES_VALEUR_ESTIMEE = new Set([
  'DON',
  'LEGS',
  'APPORT',
  'PRODUCTION_IMMOBILISEE',
  'TRANSFERT_ENTRANT',
  'REGULARISATION_INVENTAIRE',
]);

const MODES_TIERS_OBLIGATOIRE = new Set([
  'DON',
  'LEGS',
  'APPORT',
  'TRANSFERT_ENTRANT',
  'CREDIT_BAIL',
  'MISE_A_DISPOSITION',
]);

const EVENEMENT_PAR_MODE: Record<string, string | null> = {
  ACHAT: 'ACQUISITION',
  DON: 'ENTREE_DON',
  LEGS: 'ENTREE_DON',
  APPORT: 'ENTREE_APPORT',
  PRODUCTION_IMMOBILISEE: 'PRODUCTION_IMMOBILISEE',
  TRANSFERT_ENTRANT: 'ENTREE_TRANSFERT',
  REGULARISATION_INVENTAIRE: 'ENTREE_REGULARISATION',
  MISE_A_DISPOSITION: null,
  CREDIT_BAIL: 'ACQUISITION',
};

export function resoudreMode(typePiece: string, modeDemande?: string | null): string {
  if (typePiece === 'PV_ACCEPTATION_DON') {
    if (modeDemande && modeDemande !== 'DON' && modeDemande !== 'LEGS') {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Pour un PV d’acceptation, le mode doit être DON ou LEGS.');
    }
    return modeDemande ?? 'DON';
  }
  const mode = TYPE_VERS_MODE[typePiece];
  if (!mode) {
    throw new ErreurMetier('REQUETE_INVALIDE', `Type de pièce non pris en charge : ${typePiece}.`);
  }
  if (modeDemande && modeDemande !== mode) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Le mode d’entrée ne correspond pas au type de pièce.');
  }
  if (mode === 'REPRISE_INITIALE' || typePiece === 'PV_MISE_EN_SERVICE_IEC') {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Ce mode d’entrée n’est pas proposé sur ce formulaire.');
  }
  return mode;
}

export function valeurEstimee(mode: string): boolean {
  return MODES_VALEUR_ESTIMEE.has(mode);
}

export function tiersObligatoire(mode: string): boolean {
  return MODES_TIERS_OBLIGATOIRE.has(mode);
}

export function doubleValidation(mode: string): boolean {
  return mode !== 'ACHAT' && mode !== 'MISE_A_DISPOSITION';
}

export function inscritALactif(mode: string): boolean {
  return mode !== 'MISE_A_DISPOSITION';
}

export function evenementComptable(mode: string): string | null {
  return EVENEMENT_PAR_MODE[mode] ?? null;
}

export function prefixeNumero(typePiece: string): 'PVR' | 'PEN' {
  return typePiece === 'PV_RECEPTION' ? 'PVR' : 'PEN';
}
