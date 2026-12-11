import { Inject, Injectable } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { MoteurEcritures } from '../socle/comptabilite/moteur-ecritures.service.js';
import { genererEcheancier, nombreEcheances, type Periodicite } from './dette-locative-calcul.js';

export type EcheanceLocative = {
  id: string;
  rang: number;
  dateEcheance: string;
  loyer: string;
  interet: string;
  principal: string;
  soldeApres: string;
  statut: string;
  version: number;
};

export type DetteLocative = {
  id: string;
  bienId: string;
  codeBien: string;
  libelleBien: string;
  dateDebut: string;
  dureeMois: number;
  periodicite: Periodicite;
  tauxActualisation: string;
  loyerPeriodique: string;
  montantInitial: string;
  soldeRestant: string;
  statut: string;
  version: number;
  echeances: EcheanceLocative[];
};

export type DeclarationDetteLocative = {
  dateDebut: string;
  dureeMois: number;
  periodicite: Periodicite;
  tauxActualisation: string;
  loyerPeriodique: string;
  bailId?: string | null;
};

function ajouterPeriode(date: string, rang: number, periodicite: Periodicite): string {
  const d = new Date(`${date}T00:00:00Z`);
  const mois = periodicite === 'MENSUELLE' ? 1 : periodicite === 'TRIMESTRIELLE' ? 3 : 12;
  d.setUTCMonth(d.getUTCMonth() + mois * rang);
  return d.toISOString().slice(0, 10);
}

const SELECTION_DETTE = `SELECT d.id, d.bien_id, b.code_bien, b.libelle AS libelle_bien, d.date_debut::text,
         d.duree_mois, d.periodicite, d.taux_actualisation::text, d.loyer_periodique::text,
         d.montant_initial::text, d.solde_restant::text, d.statut, d.version
  FROM comptabilite.dette_locative d JOIN patrimoine.bien b ON b.id = d.bien_id`;

/**
 * Dette locative IFRS 16 (ENT-03) : une fois le droit d'utilisation capitalisé (crédit-bail),
 * le comptable déclare la dette correspondante (reclassement 4011 → 17x) et son échéancier ;
 * chaque échéance comptabilisée répartit le loyer entre charge financière (6762) et capital.
 */
@Injectable()
export class DetteLocativeService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(MoteurEcritures) private readonly ecritures: MoteurEcritures,
  ) {}

  async lister(entiteId: string, bienId: string | null): Promise<DetteLocative[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<Record<string, unknown>>(
        `${SELECTION_DETTE} WHERE d.entite_id = $1 AND ($2::uuid IS NULL OR d.bien_id = $2::uuid)
         ORDER BY d.date_debut DESC, b.code_bien`,
        [entiteId, bienId],
      );
      const dettes = r.rows.map(mapperDette);
      for (const dette of dettes) {
        dette.echeances = await this.chargerEcheances(client, dette.id);
      }
      return dettes;
    });
  }

  private async chargerEcheances(client: PoolClient, detteId: string): Promise<EcheanceLocative[]> {
    const r = await client.query<Record<string, unknown>>(
      `SELECT id, rang, date_echeance::text, loyer::text, interet::text, principal::text,
              solde_apres::text, statut, version
       FROM comptabilite.echeance_locative WHERE dette_id = $1 ORDER BY rang`,
      [detteId],
    );
    return r.rows.map(mapperEcheance);
  }

  async declarer(
    entiteId: string,
    bienId: string,
    d: DeclarationDetteLocative,
    acteurId: string,
    contexte: ContexteTrace,
  ): Promise<DetteLocative> {
    return this.base.avecEntites([entiteId], async (client) => {
      const bien = await client.query<{
        valeur_origine: string | null;
        statut: string;
        regime_detention: string;
        categorie_id: string;
        code_bien: string;
        libelle: string;
        fournisseur_id: string | null;
      }>(
        `SELECT valeur_origine::text, statut, regime_detention, categorie_id, code_bien, libelle,
                fournisseur_id
         FROM patrimoine.bien WHERE entite_id = $1 AND id = $2`,
        [entiteId, bienId],
      );
      if (!bien.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable.');
      const b = bien.rows[0];
      if (b.statut === 'SORTI') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Le bien est sorti de l’actif.');
      }
      if (b.regime_detention !== 'CREDIT_BAIL') {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Seul un bien détenu en crédit-bail porte une dette locative (ENT-03).',
          { regle: 'IFRS-16' },
        );
      }
      const existante = await client.query(
        `SELECT 1 FROM comptabilite.dette_locative WHERE bien_id = $1 AND statut = 'ACTIVE'`,
        [bienId],
      );
      if (existante.rows[0]) {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Ce bien a déjà une dette locative active.');
      }
      const montantInitial = Number(b.valeur_origine ?? 0);
      if (montantInitial <= 0) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'La valeur d’origine du bien doit être positive.');
      }
      const nb = nombreEcheances(d.dureeMois, d.periodicite);
      const echeances = genererEcheancier({
        montantInitial,
        loyerPeriodique: Number(d.loyerPeriodique),
        tauxActualisationAnnuel: Number(d.tauxActualisation),
        nbEcheances: nb,
        periodicite: d.periodicite,
      });

      const dette = await client.query<{ id: string }>(
        `INSERT INTO comptabilite.dette_locative
           (entite_id, bien_id, bail_id, date_debut, duree_mois, periodicite, taux_actualisation,
            loyer_periodique, montant_initial, solde_restant, source_type, source_id, cree_par)
         VALUES ($1,$2,$3,$4::date,$5,$6,$7::numeric,$8::numeric,$9::numeric,$9::numeric,'BIEN',$2,$10)
         RETURNING id`,
        [
          entiteId,
          bienId,
          d.bailId ?? null,
          d.dateDebut,
          d.dureeMois,
          d.periodicite,
          d.tauxActualisation,
          d.loyerPeriodique,
          montantInitial.toFixed(2),
          acteurId,
        ],
      );
      const detteId = dette.rows[0]!.id;
      let rang = 1;
      for (const e of echeances) {
        await client.query(
          `INSERT INTO comptabilite.echeance_locative
             (entite_id, dette_id, rang, date_echeance, loyer, interet, principal, solde_apres, cree_par)
           VALUES ($1,$2,$3,$4::date,$5::numeric,$6::numeric,$7::numeric,$8::numeric,$9)`,
          [
            entiteId,
            detteId,
            rang,
            ajouterPeriode(d.dateDebut, rang, d.periodicite),
            d.loyerPeriodique,
            e.interet,
            e.principal,
            e.soldeApres,
            acteurId,
          ],
        );
        rang += 1;
      }

      await this.ecritures.generer(client, {
        entiteId,
        evenement: 'CONSTATATION_DETTE_LOCATIVE',
        categorieId: b.categorie_id,
        bienId,
        dateComptable: d.dateDebut,
        sourceType: 'DETTE_LOCATIVE',
        sourceId: detteId,
        libelle: `${b.code_bien} ${b.libelle} — dette locative`.slice(0, 200),
        montants: { VALEUR_ORIGINE: montantInitial.toFixed(2) },
        tiers: { FOURNISSEUR: b.fournisseur_id },
        utilisateurId: acteurId,
      });

      await this.journal.insererCreation(client, entiteId, acteurId, 'dette_locative', detteId, d, contexte);
      return this.charger(client, detteId);
    });
  }

  private async charger(client: PoolClient, detteId: string): Promise<DetteLocative> {
    const r = await client.query<Record<string, unknown>>(`${SELECTION_DETTE} WHERE d.id = $1`, [detteId]);
    const dette = mapperDette(r.rows[0]!);
    dette.echeances = await this.chargerEcheances(client, detteId);
    return dette;
  }

  async comptabiliserEcheance(
    entiteId: string,
    detteId: string,
    echeanceId: string,
    acteurId: string,
    contexte: ContexteTrace,
  ): Promise<DetteLocative> {
    return this.base.avecEntites([entiteId], async (client) => {
      const dette = await client.query<{
        id: string;
        bien_id: string;
        categorie_id: string;
        code_bien: string;
        libelle: string;
        fournisseur_id: string | null;
        statut: string;
        solde_restant: string;
        version: number;
      }>(
        `SELECT d.id, d.bien_id, b.categorie_id, b.code_bien, b.libelle, b.fournisseur_id,
                d.statut, d.solde_restant::text, d.version
         FROM comptabilite.dette_locative d JOIN patrimoine.bien b ON b.id = d.bien_id
         WHERE d.entite_id = $1 AND d.id = $2 FOR UPDATE OF d`,
        [entiteId, detteId],
      );
      if (!dette.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Dette locative introuvable.');
      const dl = dette.rows[0];
      if (dl.statut !== 'ACTIVE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Cette dette locative n’est plus active.');
      }
      const echeance = await client.query<{
        id: string;
        rang: number;
        date_echeance: string;
        loyer: string;
        interet: string;
        principal: string;
        statut: string;
      }>(
        `SELECT id, rang, date_echeance::text, loyer::text, interet::text, principal::text, statut
         FROM comptabilite.echeance_locative WHERE dette_id = $1 AND id = $2`,
        [detteId, echeanceId],
      );
      if (!echeance.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Échéance introuvable.');
      const ech = echeance.rows[0];
      if (ech.statut !== 'A_ECHOIR') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Cette échéance est déjà comptabilisée.');
      }

      const ecriture = await this.ecritures.generer(client, {
        entiteId,
        evenement: 'ECHEANCE_LOCATIVE',
        categorieId: dl.categorie_id,
        bienId: dl.bien_id,
        dateComptable: ech.date_echeance,
        sourceType: 'ECHEANCE_LOCATIVE',
        sourceId: ech.id,
        libelle: `${dl.code_bien} ${dl.libelle} — échéance ${ech.rang}`.slice(0, 200),
        montants: {
          INTERET_LOCATIF: ech.interet,
          PRINCIPAL_LOCATIF: ech.principal,
          MONTANT_OPERATION: ech.loyer,
        },
        tiers: { FOURNISSEUR: dl.fournisseur_id },
        utilisateurId: acteurId,
      });

      await client.query(
        `UPDATE comptabilite.echeance_locative
         SET statut = 'COMPTABILISEE', ecriture_id = $2, modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [ech.id, ecriture?.id ?? null, acteurId],
      );
      const nouveauSolde = Math.max(Number(dl.solde_restant) - Number(ech.principal), 0);
      await client.query(
        `UPDATE comptabilite.dette_locative
         SET solde_restant = $2::numeric, statut = CASE WHEN $2::numeric <= 0.005 THEN 'SOLDEE' ELSE statut END,
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [detteId, nouveauSolde.toFixed(2), acteurId],
      );

      await this.journal.insererModification(
        client,
        entiteId,
        acteurId,
        'echeance_locative',
        ech.id,
        { statut: 'A_ECHOIR' },
        { statut: 'COMPTABILISEE' },
        contexte,
        `Échéance ${ech.rang} comptabilisée`,
      );
      return this.charger(client, detteId);
    });
  }
}

function mapperDette(r: Record<string, unknown>): DetteLocative {
  return {
    id: String(r['id']),
    bienId: String(r['bien_id']),
    codeBien: String(r['code_bien']),
    libelleBien: String(r['libelle_bien']),
    dateDebut: String(r['date_debut']),
    dureeMois: Number(r['duree_mois']),
    periodicite: String(r['periodicite']) as Periodicite,
    tauxActualisation: String(r['taux_actualisation']),
    loyerPeriodique: String(r['loyer_periodique']),
    montantInitial: String(r['montant_initial']),
    soldeRestant: String(r['solde_restant']),
    statut: String(r['statut']),
    version: Number(r['version']),
    echeances: [],
  };
}

function mapperEcheance(r: Record<string, unknown>): EcheanceLocative {
  return {
    id: String(r['id']),
    rang: Number(r['rang']),
    dateEcheance: String(r['date_echeance']),
    loyer: String(r['loyer']),
    interet: String(r['interet']),
    principal: String(r['principal']),
    soldeApres: String(r['solde_apres']),
    statut: String(r['statut']),
    version: Number(r['version']),
  };
}
