/**
 * Passation de service entre comptables-matières (EF-PUB-02). Types échangés avec le site,
 * repris tels quels dans apps/web/src/passations.tsx (précédent : données personnelles, dette locative).
 */

export interface PersonnePassation {
  agentId: string;
  nomComplet: string;
  matricule: string;
  fonction: string | null;
}

export interface MandatComptable {
  id: string;
  agent: PersonnePassation;
  datePriseFonction: string;
  dateCessation: string | null;
  acteNomination: string | null;
  origine: 'INSTALLATION' | 'PASSATION';
  passationId: string | null;
  motifCessation: string | null;
  enPoste: boolean;
}

export interface BilanPassation {
  theoriques: number;
  valeurTheorique: number;
  conformes: number;
  deplaces: number;
  changementsEtat: number;
  manquants: number;
  valeurManquants: number;
  excedentaires: number;
  doublons: number;
  /** Biens actifs de l'entité absents de l'inventaire (zones qui ne couvrent pas tout). */
  nonInventories: number;
  listeManquants: {
    bienId: string;
    code: string;
    libelle: string;
    valeur: number;
    decision: string | null;
  }[];
}

export type NatureReserve = 'MANQUANT' | 'DETERIORE' | 'NON_INSCRIT' | 'DOCUMENT_MANQUANT' | 'AUTRE';

export interface ReservePassation {
  id: string;
  formuleePar: 'ENTRANT' | 'SORTANT';
  nature: NatureReserve;
  bienId: string | null;
  codeBien: string | null;
  description: string;
  creeLe: string;
}

export interface SignaturePassation {
  le: string;
  mode: 'COMPTE' | 'PAPIER';
  enregistreePar: string;
}

export type StatutPassation = 'INVENTAIRE' | 'A_SIGNER' | 'APPROUVEE' | 'ANNULEE';

export interface Passation {
  id: string;
  numero: string;
  statut: StatutPassation;
  datePassation: string;
  sortant: PersonnePassation & { mandatId: string; depuis: string; acteNomination: string | null };
  entrant: PersonnePassation & { acteNomination: string | null };
  campagne: { id: string; code: string; libelle: string; statut: string };
  observations: string | null;
  bilan: BilanPassation | null;
  bilanEtabliLe: string | null;
  reserves: ReservePassation[];
  signatureSortant: SignaturePassation | null;
  signatureEntrant: SignaturePassation | null;
  referencePapier: string | null;
  approuveLe: string | null;
  approuvePar: string | null;
  pvEmpreinte: string | null;
  motifAnnulation: string | null;
  creeLe: string;
  creePar: string;
  version: number;
  /** Ce que la personne connectée peut faire maintenant (calculé par le serveur). */
  actions: {
    signerComme: 'SORTANT' | 'ENTRANT' | null;
    approuver: boolean;
    raisonApprobationImpossible: string | null;
  };
}

export interface CreationPassation {
  entrantAgentId: string;
  datePassation: string;
  acteNominationEntrant?: string | null;
  presidentAgentId?: string | null;
  observations?: string | null;
}

export interface PvPassation {
  titre: string;
  html: string;
  empreinte: string;
  definitif: boolean;
}
