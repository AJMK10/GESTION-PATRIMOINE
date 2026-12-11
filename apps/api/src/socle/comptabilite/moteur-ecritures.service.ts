import { Inject, Injectable } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { NumerotationService } from '../numerotation/numerotation.service.js';

/** Sources de montant d'une ligne de règle (comptabilite.ligne_regle_schema.montant_source). */
export type SourceMontant =
  | 'VALEUR_ORIGINE'
  | 'ECART_CORRECTION'
  | 'CUMUL_REPRIS'
  | 'DOTATION'
  | 'MONTANT_OPERATION'
  | 'ECART_REEVALUATION'
  | 'VALEUR_RETENUE'
  | 'MOUVEMENT_DEROGATOIRE'
  | 'CUMUL_AMORTISSEMENTS'
  | 'DEPRECIATIONS_CUMULEES'
  | 'VNC'
  | 'PRIX_CESSION'
  | 'INDEMNITE'
  | 'TVA_DEDUCTIBLE'
  | 'MONTANT_TTC'
  | 'TVA_COLLECTEE'
  | 'PRIX_CESSION_TTC'
  | 'INTERET_LOCATIF'
  | 'PRINCIPAL_LOCATIF';

export type DemandeEcriture = {
  entiteId: string;
  evenement: string;
  /** Catégorie du bien : règle propre à la catégorie, sinon règle de toute l'entité. */
  categorieId: string | null;
  bienId: string | null;
  dateComptable: string;
  sourceType: string;
  sourceId: string;
  libelle: string;
  montants: Partial<Record<SourceMontant, number | string>>;
  utilisateurId: string;
  /** Comptes résolus par l'appelant (ex. COMPTE_SUBVENTION de la subvention concernée). */
  comptes?: Partial<Record<'COMPTE_SUBVENTION', string>>;
  tiers?: Partial<Record<'FOURNISSEUR' | 'ACQUEREUR', string | null>>;
  /** false : aucune erreur si le schéma n'a pas de règle (retourne null). */
  exigerRegle?: boolean;
  /** false : ne pas rechercher d'écriture déjà générée pour (source, bien, événement). */
  idempotent?: boolean;
};

export type EcritureGeneree = { id: string; numero: string };

type LigneRegle = {
  sens: 'DEBIT' | 'CREDIT';
  variable_compte: string | null;
  compte_fixe: string | null;
  montant_source: SourceMontant;
  analytique: string;
  centre_cout_fixe_id: string | null;
  code_tiers: string;
  gabarit_libelle: string;
};

/** Montants fictifs respectant les identités comptables (VO = cumul + VNC) : contrôle structurel d'une règle. */
const MONTANTS_TEST: Record<SourceMontant, number> = {
  VALEUR_ORIGINE: 1000,
  CUMUL_AMORTISSEMENTS: 300,
  DEPRECIATIONS_CUMULEES: 0,
  VNC: 700,
  ECART_CORRECTION: 17,
  CUMUL_REPRIS: 19,
  DOTATION: 23,
  MONTANT_OPERATION: 29,
  ECART_REEVALUATION: 31,
  VALEUR_RETENUE: 37,
  MOUVEMENT_DEROGATOIRE: 41,
  PRIX_CESSION: 43,
  INDEMNITE: 47,
  TVA_DEDUCTIBLE: 53,
  MONTANT_TTC: 1000 + 53,
  TVA_COLLECTEE: 59,
  PRIX_CESSION_TTC: 43 + 59,
  // ECHEANCE_LOCATIVE : la somme intérêt + principal doit égaler le loyer total (MONTANT_OPERATION).
  INTERET_LOCATIF: 11,
  PRINCIPAL_LOCATIF: 29 - 11,
};

/** Vérifie qu'une règle est équilibrée pour tout montant cohérent (contrôle à la soumission du schéma). */
export function regleEquilibree(lignes: Array<{ sens: string; montantSource: SourceMontant }>): boolean {
  let solde = 0;
  for (const l of lignes) solde += (l.sens === 'DEBIT' ? 1 : -1) * MONTANTS_TEST[l.montantSource];
  return (
    Math.abs(solde) < 0.001 &&
    lignes.some((l) => l.sens === 'DEBIT') &&
    lignes.some((l) => l.sens === 'CREDIT')
  );
}

function centimes(v: number | string | undefined): number {
  if (v == null || v === '') return 0;
  return Math.round(Number(v) * 100);
}

/**
 * Moteur commun de génération des écritures (F-CPT-05, RG-CPT-09).
 * Résout la règle du schéma VALIDE en vigueur à la date comptable, ses comptes variables
 * (paramètres comptables de la catégorie ou comptes fournis), l'analytique et le tiers ;
 * ignore les lignes de montant nul, inverse le sens d'un montant négatif, contrôle l'équilibre.
 * Idempotent par (source, bien, événement).
 */
@Injectable()
export class MoteurEcritures {
  constructor(@Inject(NumerotationService) private readonly numeros: NumerotationService) {}

  /** Règle applicable, ou null si aucune ; { sansEcriture: true } si déclarée sans écriture. */
  async regle(
    client: PoolClient,
    entiteId: string,
    evenement: string,
    categorieId: string | null,
    date: string,
  ): Promise<{ schemaId: string; regleId: string; sansEcriture: boolean } | null> {
    const r = await client.query<{ schema_id: string; regle_id: string; sans_ecriture: boolean }>(
      `SELECT s.id AS schema_id, r.id AS regle_id, r.sans_ecriture
       FROM comptabilite.schema_comptable s
       JOIN comptabilite.regle_schema_comptable r ON r.schema_id = s.id
       LEFT JOIN referentiel.categorie c ON c.id = $3::uuid
       WHERE s.entite_id = $1 AND s.statut = 'VALIDE' AND s.date_effet <= $4::date
         AND r.evenement_comptable = $2
         AND (r.categorie_id IS NULL OR r.categorie_id = $3::uuid OR r.categorie_id = c.parent_id)
       ORDER BY s.date_effet DESC,
                CASE WHEN r.categorie_id = $3::uuid THEN 0 WHEN r.categorie_id IS NOT NULL THEN 1 ELSE 2 END
       LIMIT 1`,
      [entiteId, evenement, categorieId, date],
    );
    const l = r.rows[0];
    return l ? { schemaId: l.schema_id, regleId: l.regle_id, sansEcriture: l.sans_ecriture } : null;
  }

  /** Lève SCHEMA_COMPTABLE_INCOMPLET si l'événement n'a ni règle ni déclaration « sans écriture ». */
  async assurerRegle(
    client: PoolClient,
    entiteId: string,
    evenement: string,
    categorieId: string | null,
    date: string,
  ): Promise<void> {
    const regle = await this.regle(client, entiteId, evenement, categorieId, date);
    if (!regle) {
      throw new ErreurMetier(
        'SCHEMA_COMPTABLE_INCOMPLET',
        `Schéma comptable incomplet : aucune règle pour l’événement ${evenement}. Complétez-le dans Comptabilité › Schéma comptable.`,
        { regle: 'RG-CPT-09' },
      );
    }
  }

  async generer(client: PoolClient, d: DemandeEcriture): Promise<EcritureGeneree | null> {
    const regle = await this.regle(client, d.entiteId, d.evenement, d.categorieId, d.dateComptable);
    if (!regle) {
      if (d.exigerRegle === false) return null;
      await this.assurerRegle(client, d.entiteId, d.evenement, d.categorieId, d.dateComptable);
      return null;
    }
    if (regle.sansEcriture) return null;

    if (d.idempotent !== false) {
      const deja = await client.query<{ id: string; numero: string }>(
        `SELECT id, numero FROM comptabilite.ecriture
         WHERE entite_id = $1 AND source_type = $2 AND source_id = $3 AND evenement_comptable = $4
           AND bien_id IS NOT DISTINCT FROM $5::uuid AND statut = 'VALIDEE'
         LIMIT 1`,
        [d.entiteId, d.sourceType, d.sourceId, d.evenement, d.bienId],
      );
      if (deja.rows[0]) return deja.rows[0];
    }

    const lignesRegle = await client.query<LigneRegle>(
      `SELECT sens, variable_compte, compte_fixe, montant_source, analytique, centre_cout_fixe_id::text,
              code_tiers, gabarit_libelle
       FROM comptabilite.ligne_regle_schema WHERE regle_id = $1 ORDER BY rang`,
      [regle.regleId],
    );

    const parametres = d.categorieId
      ? (
          await client.query<Record<string, string | null>>(
            `SELECT compte_immobilisation, compte_amortissement, compte_dotation, compte_depreciation
             FROM referentiel.parametre_comptable_categorie
             WHERE categorie_id = $1 AND statut = 'VALIDE' AND date_effet <= $2::date
             ORDER BY date_effet DESC LIMIT 1`,
            [d.categorieId, d.dateComptable],
          )
        ).rows[0]
      : undefined;
    const bien = d.bienId
      ? (
          await client.query<{ centre_cout_id: string | null; projet_id: string | null; code_bien: string }>(
            `SELECT centre_cout_id::text, projet_id::text, code_bien FROM patrimoine.bien WHERE id = $1`,
            [d.bienId],
          )
        ).rows[0]
      : undefined;
    const parametresEntite = (
      await client.query<{
        compte_tva_deductible: string | null;
        compte_tva_collectee: string | null;
        compte_dette_locative: string | null;
      }>(
        `SELECT compte_tva_deductible, compte_tva_collectee, compte_dette_locative
         FROM referentiel.parametre_entite
         WHERE entite_id = $1 AND statut = 'VALIDE' AND date_effet <= $2::date
         ORDER BY date_effet DESC LIMIT 1`,
        [d.entiteId, d.dateComptable],
      )
    ).rows[0];

    const lignes: Array<{
      compte: string;
      debit: number;
      credit: number;
      centreCoutId: string | null;
      tiers: string | null;
      libelle: string;
    }> = [];
    for (const l of lignesRegle.rows) {
      const montant = centimes(d.montants[l.montant_source]);
      if (montant === 0) continue;
      let compte: string | null | undefined = l.compte_fixe;
      if (l.variable_compte === 'COMPTE_SUBVENTION') compte = d.comptes?.COMPTE_SUBVENTION;
      else if (l.variable_compte === 'COMPTE_TVA_DEDUCTIBLE')
        compte = parametresEntite?.compte_tva_deductible ?? undefined;
      else if (l.variable_compte === 'COMPTE_TVA_COLLECTEE')
        compte = parametresEntite?.compte_tva_collectee ?? undefined;
      else if (l.variable_compte === 'COMPTE_DETTE_LOCATIVE')
        compte = parametresEntite?.compte_dette_locative ?? undefined;
      else if (l.variable_compte) {
        compte = parametres?.[l.variable_compte.toLowerCase()];
        // Comptes d'amortissement / de dépréciation non renseignés : déduits du compte d'immobilisation
        // (SYSCOHADA : 2441 → 28441 / 29441).
        const immo = parametres?.['compte_immobilisation'];
        if (!compte && immo && l.variable_compte === 'COMPTE_AMORTISSEMENT') compte = `28${immo.slice(1)}`;
        if (!compte && immo && l.variable_compte === 'COMPTE_DEPRECIATION') compte = `29${immo.slice(1)}`;
      }
      if (!compte) {
        const source =
          l.variable_compte === 'COMPTE_TVA_DEDUCTIBLE' ||
          l.variable_compte === 'COMPTE_TVA_COLLECTEE' ||
          l.variable_compte === 'COMPTE_DETTE_LOCATIVE'
            ? 'des paramètres (TVA / dette locative) validés de l’entité'
            : 'des paramètres comptables validés de la catégorie';
        throw new ErreurMetier(
          'SCHEMA_COMPTABLE_INCOMPLET',
          `Compte non résolu (${l.variable_compte ?? 'compte fixe'}) pour l’événement ${d.evenement} : vérifiez ${source}.`,
          { regle: 'RG-CPT-09' },
        );
      }
      const debiteur = (l.sens === 'DEBIT') === montant > 0;
      const abs = Math.abs(montant);
      lignes.push({
        compte,
        debit: debiteur ? abs : 0,
        credit: debiteur ? 0 : abs,
        centreCoutId:
          l.analytique === 'FIXE'
            ? l.centre_cout_fixe_id
            : l.analytique === 'CENTRE_COUT_BIEN'
              ? (bien?.centre_cout_id ?? null)
              : null,
        tiers:
          l.code_tiers === 'FOURNISSEUR' || l.code_tiers === 'ACQUEREUR'
            ? (d.tiers?.[l.code_tiers] ?? null)
            : null,
        libelle: l.gabarit_libelle
          .replaceAll('{{libelle}}', d.libelle)
          .replaceAll('{{code}}', bien?.code_bien ?? '')
          .slice(0, 200),
      });
    }
    if (lignes.length === 0) return null;
    const debit = lignes.reduce((s, l) => s + l.debit, 0);
    const credit = lignes.reduce((s, l) => s + l.credit, 0);
    if (debit !== credit) {
      throw new ErreurMetier(
        'SCHEMA_COMPTABLE_INCOMPLET',
        `Écriture ${d.evenement} déséquilibrée (débit ${debit / 100}, crédit ${credit / 100}) : corrigez la règle du schéma comptable.`,
        { regle: 'RG-CPT-09' },
      );
    }

    const periode = await client.query<{ id: string }>(
      `SELECT id FROM comptabilite.periode
       WHERE entite_id = $1 AND statut = 'OUVERTE' AND $2::date BETWEEN date_debut AND date_fin LIMIT 1`,
      [d.entiteId, d.dateComptable],
    );
    if (!periode.rows[0]) {
      throw new ErreurMetier('PERIODE_CLOTUREE', `Aucune période comptable ouverte au ${d.dateComptable}.`, {
        regle: 'RG-T06',
      });
    }
    const devise = await client.query<{ devise: string }>(
      `SELECT coalesce(devise_tenue, 'XOF') AS devise FROM referentiel.entite WHERE id = $1`,
      [d.entiteId],
    );
    const annee = d.dateComptable.slice(0, 4);
    const seq = await this.numeros.prochain(client, d.entiteId, 'ECRITURE', annee);
    const numero = `ECR-${annee}-${seq.padStart(6, '0')}`;
    const ecriture = await client.query<{ id: string }>(
      `INSERT INTO comptabilite.ecriture
         (entite_id, numero, evenement_comptable, date_comptable, periode_id, journal, libelle,
          devise, source_type, source_id, bien_id, schema_id, cree_par)
       VALUES ($1,$2,$3,$4::date,$5,'OD',$6,$7,$8,$9,$10,$11,$12)
       RETURNING id`,
      [
        d.entiteId,
        numero,
        d.evenement,
        d.dateComptable,
        periode.rows[0].id,
        d.libelle.slice(0, 200),
        devise.rows[0]?.devise ?? 'XOF',
        d.sourceType,
        d.sourceId,
        d.bienId,
        regle.schemaId,
        d.utilisateurId,
      ],
    );
    let rang = 1;
    for (const l of lignes) {
      await client.query(
        `INSERT INTO comptabilite.ligne_ecriture
           (entite_id, ecriture_id, rang, compte, debit, credit, centre_cout_id, projet_id, code_tiers, libelle, cree_par)
         VALUES ($1,$2,$3,$4,$5::numeric,$6::numeric,$7,$8,$9,$10,$11)`,
        [
          d.entiteId,
          ecriture.rows[0]!.id,
          rang,
          l.compte,
          (l.debit / 100).toFixed(2),
          (l.credit / 100).toFixed(2),
          l.centreCoutId,
          bien?.projet_id ?? null,
          l.tiers,
          l.libelle,
          d.utilisateurId,
        ],
      );
      rang += 1;
    }
    return { id: ecriture.rows[0]!.id, numero };
  }

  /**
   * Reprise au résultat des subventions d'un bien (AJ-01) : au prorata d'une dotation,
   * ou du solde restant à la sortie (dotationBase = null). Met à jour le cumul repris.
   */
  async reprendreSubventions(
    client: PoolClient,
    p: {
      entiteId: string;
      bienId: string;
      categorieId: string | null;
      libelle: string;
      dateComptable: string;
      sourceType: string;
      sourceId: string;
      utilisateurId: string;
      /** Dotation de la période et base amortissable ; null = solde intégral (sortie). */
      dotation: { montant: number; base: number } | null;
    },
  ): Promise<number> {
    const subventions = await client.query<{
      id: string;
      compte: string;
      montant: string;
      cumul_repris: string;
    }>(
      `SELECT id, compte, montant::text, cumul_repris::text FROM comptabilite.subvention_investissement
       WHERE bien_id = $1 AND statut = 'ACTIVE' FOR UPDATE`,
      [p.bienId],
    );
    const deja = await client.query(
      `SELECT 1 FROM comptabilite.ecriture
       WHERE entite_id = $1 AND source_type = $2 AND source_id = $3 AND bien_id = $4
         AND evenement_comptable = 'REPRISE_SUBVENTION' AND statut = 'VALIDEE' LIMIT 1`,
      [p.entiteId, p.sourceType, p.sourceId, p.bienId],
    );
    if (deja.rows[0]) return 0;
    let nb = 0;
    for (const s of subventions.rows) {
      const montant = centimes(s.montant);
      const repris = centimes(s.cumul_repris);
      const reste = montant - repris;
      if (reste <= 0) continue;
      const reprise = p.dotation
        ? Math.min(
            reste,
            p.dotation.base > 0
              ? Math.round((montant * centimes(p.dotation.montant)) / centimes(p.dotation.base))
              : 0,
          )
        : reste;
      if (reprise <= 0) continue;
      const ecriture = await this.generer(client, {
        entiteId: p.entiteId,
        evenement: 'REPRISE_SUBVENTION',
        categorieId: p.categorieId,
        bienId: p.bienId,
        dateComptable: p.dateComptable,
        sourceType: p.sourceType,
        sourceId: p.sourceId,
        libelle: p.libelle,
        montants: { MONTANT_OPERATION: (reprise / 100).toFixed(2) },
        comptes: { COMPTE_SUBVENTION: s.compte },
        utilisateurId: p.utilisateurId,
        idempotent: false,
      });
      if (!ecriture) continue;
      const nouveau = repris + reprise;
      await client.query(
        `UPDATE comptabilite.subvention_investissement
         SET cumul_repris = $2::numeric, statut = CASE WHEN $2::numeric >= montant THEN 'SOLDEE' ELSE statut END,
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [s.id, (nouveau / 100).toFixed(2), p.utilisateurId],
      );
      nb += 1;
    }
    return nb;
  }
}
