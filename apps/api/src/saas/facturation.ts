import { createHmac, timingSafeEqual } from 'node:crypto';

/** Moyens de paiement Jèko Checkout ouverts (« pi » / PI-SPI pas encore ouvert aux partenaires). */
export const MOYENS_PAIEMENT = ['wave', 'orange', 'mtn', 'moov', 'djamo'] as const;
export type MoyenPaiement = (typeof MOYENS_PAIEMENT)[number];

export function estMoyenPaiement(v: unknown): v is MoyenPaiement {
  return typeof v === 'string' && (MOYENS_PAIEMENT as readonly string[]).includes(v);
}

export interface Montants {
  ht: number;
  tva: number;
  ttc: number;
}

/** Montants entiers en FCFA (pas de décimales). TVA arrondie à l'unité la plus proche. */
export function calculerMontants(prixHt: number, tauxTva: number): Montants {
  if (!Number.isInteger(prixHt) || prixHt < 0) throw new Error('Prix HT invalide.');
  const tva = Math.round((prixHt * tauxTva) / 100);
  return { ht: prixHt, tva, ttc: prixHt + tva };
}

function isoJour(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function ajouterMois(debut: Date, mois: number): Date {
  const d = new Date(Date.UTC(debut.getUTCFullYear(), debut.getUTCMonth() + mois, debut.getUTCDate()));
  // 31 janvier + 1 mois → 28/29 février (pas de débordement sur mars)
  if (d.getUTCDate() !== debut.getUTCDate()) d.setUTCDate(0);
  return d;
}

/**
 * Période couverte par une nouvelle facture : elle commence à la fin de la couverture en cours
 * (fin d'essai ou échéance payée), ou aujourd'hui si celle-ci est déjà passée — le client ne perd
 * ni ses jours d'essai ni une période déjà payée.
 */
export function periodeFacturee(
  couvertJusquAu: Date | null,
  periodicite: 'MENSUELLE' | 'ANNUELLE',
  maintenant: Date = new Date(),
): { debut: string; fin: string } {
  const aujourdhui = new Date(
    Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate()),
  );
  const debut = couvertJusquAu && couvertJusquAu > aujourdhui ? couvertJusquAu : aujourdhui;
  const finExclue = ajouterMois(debut, periodicite === 'ANNUELLE' ? 12 : 1);
  const fin = new Date(finExclue.getTime() - 24 * 3600 * 1000);
  return { debut: isoJour(debut), fin: isoJour(fin) };
}

/**
 * Montée en gamme en cours de période : valeur HT des jours payés non consommés, à déduire.
 * Jours restants = du jour (inclus) à la fin de la période payée (incluse).
 */
export function calculerRemiseProrata(
  montantHtPaye: number,
  periodeDebut: string,
  periodeFin: string,
  maintenant: Date = new Date(),
): number {
  const jour = 24 * 3600 * 1000;
  const debut = Date.parse(`${periodeDebut}T00:00:00Z`);
  const finExclue = Date.parse(`${periodeFin}T00:00:00Z`) + jour;
  const aujourdhui = Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate());
  const total = Math.round((finExclue - debut) / jour);
  const restants = Math.max(0, Math.min(total, Math.round((finExclue - Math.max(aujourdhui, debut)) / jour)));
  if (total <= 0) return 0;
  return Math.round((montantHtPaye * restants) / total);
}

/**
 * Paquets de biens achetés en cours de période : prix des paquets pour les jours restants jusqu'à
 * l'échéance (exclue), au prorata de la période en cours. Arrondi au franc, au moins 1 F par paquet.
 */
export function prixPaquetsJusquAEcheance(
  nombre: number,
  prixPaquetPeriode: number,
  periodicite: 'MENSUELLE' | 'ANNUELLE',
  echeance: string,
  maintenant: Date = new Date(),
): number {
  if (nombre <= 0 || prixPaquetPeriode <= 0) return 0;
  const jour = 24 * 3600 * 1000;
  const mois = periodicite === 'ANNUELLE' ? 12 : 1;
  const aujourdhui = Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate());
  // L'échéance peut être à plusieurs périodes (périodes payées d'avance) : chaque période entière
  // restante est due en entier, puis la période en cours au prorata de ses jours restants.
  let fin = new Date(`${echeance}T00:00:00Z`);
  if (fin.getTime() <= aujourdhui) return 0;
  let periodes = 0;
  for (let i = 0; i < 1200; i++) {
    const debut = ajouterMois(fin, -mois);
    if (debut.getTime() >= aujourdhui) {
      periodes += 1;
      fin = debut;
      continue;
    }
    const total = Math.round((fin.getTime() - debut.getTime()) / jour);
    const restants = Math.round((fin.getTime() - aujourdhui) / jour);
    if (total > 0) periodes += restants / total;
    break;
  }
  return Math.max(nombre, Math.round(nombre * prixPaquetPeriode * periodes));
}

export interface PeriodePayee {
  /** Valeur de la période au prix catalogue : une remise antérieure correspond à de l'argent déjà versé. */
  montantCatalogueHt: number;
  debut: string;
  fin: string;
}

/** Montée en gamme : total des jours payés non consommés, périodes réglées d'avance comprises. */
export function calculerCreditPeriodes(
  periodes: readonly PeriodePayee[],
  maintenant: Date = new Date(),
): number {
  return periodes.reduce(
    (total, p) => total + calculerRemiseProrata(p.montantCatalogueHt, p.debut, p.fin, maintenant),
    0,
  );
}

/**
 * Paiement tardif (page de paiement ouverte avant un autre règlement) : le montant versé prolonge
 * l'offre en cours d'autant de jours qu'il en paie au tarif catalogue, arrondi en faveur du client.
 */
export function periodeReportee(
  montantHt: number,
  prixCatalogue: number,
  periodicite: 'MENSUELLE' | 'ANNUELLE',
  echeance: string | null,
  maintenant: Date = new Date(),
): { debut: string; fin: string } {
  if (montantHt <= 0 || prixCatalogue <= 0) throw new Error('Montant ou prix invalide.');
  const prixAnnuel = periodicite === 'ANNUELLE' ? prixCatalogue : prixCatalogue * 12;
  const jours = Math.ceil((montantHt * 365) / prixAnnuel);
  const aujourdhui = isoJour(maintenant);
  const debut = echeance && echeance > aujourdhui ? echeance : aujourdhui;
  return { debut, fin: isoJour(new Date(Date.parse(`${debut}T00:00:00Z`) + (jours - 1) * 24 * 3600 * 1000)) };
}

export type SensChangement = 'IDENTIQUE' | 'MONTEE' | 'DESCENTE';

/** Sens d'un changement d'offre, d'après le prix mensuel catalogue. */
export function sensChangement(prixActuel: number, prixCible: number, memeOffre: boolean): SensChangement {
  if (memeOffre) return 'IDENTIQUE';
  return prixCible > prixActuel ? 'MONTEE' : 'DESCENTE';
}

/** Webhook Jèko : HMAC-SHA256 du corps brut, en hexadécimal minuscule (en-tête Jeko-Signature). */
export function signerCorps(corpsBrut: Buffer | string, secret: string): string {
  return createHmac('sha256', secret).update(corpsBrut).digest('hex');
}

export function signatureValide(
  corpsBrut: Buffer | string,
  secret: string,
  signature: string | undefined,
): boolean {
  if (!signature || !secret) return false;
  const attendue = Buffer.from(signerCorps(corpsBrut, secret), 'utf8');
  const recue = Buffer.from(signature.trim().toLowerCase(), 'utf8');
  return attendue.length === recue.length && timingSafeEqual(attendue, recue);
}

/** Champs utiles de l'événement TRANSACTION_COMPLETED (le nom d'événement est dans l'en-tête Jeko-Event). */
export interface TransactionJeko {
  transactionId: string | null;
  statut: string | null;
  reference: string | null;
  demandeId: string | null;
  frais: number | null;
}

export function lireTransaction(corps: unknown): TransactionJeko {
  const c = (typeof corps === 'object' && corps !== null ? corps : {}) as Record<string, unknown>;
  const details = (
    typeof c['transactionDetails'] === 'object' && c['transactionDetails'] !== null
      ? c['transactionDetails']
      : {}
  ) as Record<string, unknown>;
  const texte = (v: unknown) => (typeof v === 'string' && v.length > 0 ? v : null);
  const fraisBruts = c['fees'];
  const frais =
    typeof fraisBruts === 'number'
      ? fraisBruts
      : typeof fraisBruts === 'object' &&
          fraisBruts !== null &&
          typeof (fraisBruts as { amount?: unknown }).amount === 'number'
        ? (fraisBruts as { amount: number }).amount
        : null;
  return {
    transactionId: texte(c['id']),
    statut: texte(c['status']),
    reference: texte(details['reference']),
    demandeId: texte(details['id']),
    frais,
  };
}
