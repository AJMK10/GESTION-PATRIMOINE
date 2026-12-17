import { Inject, Injectable } from '@nestjs/common';
import type { SchemaComptable } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { regleEquilibree, type SourceMontant } from '../socle/comptabilite/moteur-ecritures.service.js';
import { jour } from '../socle/jour.js';

/** Événements à couvrir par toute version de schéma (règle ou déclaration « sans écriture »). */
export const EVENEMENTS_COMPTABLES = [
  'ACQUISITION',
  'ENTREE_DON',
  'ENTREE_APPORT',
  'PRODUCTION_IMMOBILISEE',
  'ENTREE_TRANSFERT',
  'ENTREE_REGULARISATION',
  'COUT_IMMOBILISATION_EN_COURS',
  'MISE_EN_SERVICE_IEC',
  'CORRECTION_ACQUISITION',
  'DOTATION',
  'DEPRECIATION',
  'REPRISE_DEPRECIATION',
  'REEVALUATION',
  'DEPENSE_ULTERIEURE',
  'VALORISATION_BIEN_ANCIEN',
  'DOTATION_DEROGATOIRE',
  'REPRISE_DEROGATOIRE',
  'REPRISE_SUBVENTION',
  'CONSTATATION_DETTE_LOCATIVE',
  'ECHEANCE_LOCATIVE',
  'SORTIE',
  'PRODUIT_CESSION',
  'INDEMNITE_ASSURANCE',
  'TRANSFERT_SORTANT',
] as const;

export const SOURCES_MONTANT: readonly SourceMontant[] = [
  'VALEUR_ORIGINE',
  'ECART_CORRECTION',
  'CUMUL_REPRIS',
  'DOTATION',
  'MONTANT_OPERATION',
  'ECART_REEVALUATION',
  'VALEUR_RETENUE',
  'MOUVEMENT_DEROGATOIRE',
  'CUMUL_AMORTISSEMENTS',
  'DEPRECIATIONS_CUMULEES',
  'VNC',
  'PRIX_CESSION',
  'INDEMNITE',
  'TVA_DEDUCTIBLE',
  'MONTANT_TTC',
  'TVA_COLLECTEE',
  'PRIX_CESSION_TTC',
  'INTERET_LOCATIF',
  'PRINCIPAL_LOCATIF',
];

export const VARIABLES_COMPTE = [
  'COMPTE_IMMOBILISATION',
  'COMPTE_AMORTISSEMENT',
  'COMPTE_DOTATION',
  'COMPTE_DEPRECIATION',
  'COMPTE_SUBVENTION',
  'COMPTE_TVA_DEDUCTIBLE',
  'COMPTE_TVA_COLLECTEE',
  'COMPTE_DETTE_LOCATIVE',
] as const;

export type LigneRegleSaisie = {
  sens: 'DEBIT' | 'CREDIT';
  variableCompte: string | null;
  compteFixe: string | null;
  montantSource: SourceMontant;
  codeTiers: 'FOURNISSEUR' | 'ACQUEREUR' | 'AUCUN';
  gabaritLibelle: string;
};

export type RegleSaisie = {
  evenement: string;
  categorieId: string | null;
  sansEcriture: boolean;
  lignes: LigneRegleSaisie[];
};

export type DetailSchema = {
  id: string;
  code: string;
  libelle: string;
  dateEffet: string;
  statut: string;
  initiePar: string;
  validePar: string | null;
  valideLe: string | null;
  version: number;
  enVigueur: boolean;
  regles: Array<RegleSaisie & { id: string; categorieLibelle: string | null; equilibree: boolean }>;
  evenementsManquants: string[];
};

/** Schémas comptables (US-056 T1 lecture). */
@Injectable()
export class SchemasComptablesService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  /** Versions du schéma de l'entité, la plus récente d'abord. */
  async versions(entiteId: string): Promise<
    Array<{
      id: string;
      code: string;
      libelle: string;
      dateEffet: string;
      statut: string;
      enVigueur: boolean;
      nbRegles: number;
      version: number;
    }>
  > {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{
        id: string;
        code: string;
        libelle: string;
        date_effet: string;
        statut: string;
        en_vigueur: boolean;
        nb: number;
        version: number;
      }>(
        `SELECT s.id, s.code, s.libelle, s.date_effet::text, s.statut, s.version,
                (SELECT count(*)::int FROM comptabilite.regle_schema_comptable r WHERE r.schema_id = s.id) AS nb,
                (s.statut = 'VALIDE' AND s.id = (
                   SELECT v.id FROM comptabilite.schema_comptable v
                   WHERE v.entite_id = s.entite_id AND v.statut = 'VALIDE' AND v.date_effet <= current_date
                   ORDER BY v.date_effet DESC LIMIT 1)) AS en_vigueur
         FROM comptabilite.schema_comptable s WHERE s.entite_id = $1
         ORDER BY s.date_effet DESC, s.cree_le DESC`,
        [entiteId],
      );
      return r.rows.map((x) => ({
        id: x.id,
        code: x.code,
        libelle: x.libelle,
        dateEffet: x.date_effet,
        statut: x.statut,
        enVigueur: Boolean(x.en_vigueur),
        nbRegles: x.nb,
        version: x.version,
      }));
    });
  }

  /** Schéma lisible et modifiable par l'écran (règles, lignes, contrôles). */
  async detail(entiteId: string, id: string): Promise<DetailSchema> {
    return this.base.avecEntites([entiteId], async (client) => this.chargerDetail(client, entiteId, id));
  }

  /** Nouvelle version (brouillon) copiée d'une version existante (US-056). */
  async nouvelleVersion(
    entiteId: string,
    sourceId: string,
    dateEffet: string,
    acteurId: string,
    contexte: ContexteTrace,
  ): Promise<DetailSchema> {
    return this.base.avecEntites([entiteId], async (client) => {
      const src = await client.query<{ code: string; libelle: string }>(
        `SELECT code, libelle FROM comptabilite.schema_comptable WHERE entite_id = $1 AND id = $2`,
        [entiteId, sourceId],
      );
      if (!src.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Schéma comptable introuvable.');
      if (dateEffet < new Date().toISOString().slice(0, 10)) {
        throw new ErreurMetier(
          'PARAMETRE_SANS_EFFET_RETROACTIF',
          'La nouvelle version ne peut pas prendre effet dans le passé.',
        );
      }
      const enCours = await client.query(
        `SELECT 1 FROM comptabilite.schema_comptable
         WHERE entite_id = $1 AND statut IN ('BROUILLON', 'SOUMIS', 'REJETE') LIMIT 1`,
        [entiteId],
      );
      if (enCours.rows[0]) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Une version est déjà en préparation : terminez-la ou faites-la rejeter avant d’en créer une autre.',
        );
      }
      const base = src.rows[0].code.replace(/-V\d+$/, '');
      const n = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM comptabilite.schema_comptable WHERE entite_id = $1 AND code LIKE $2`,
        [entiteId, `${base}%`],
      );
      const code = `${base}-V${Number(n.rows[0]!.n) + 1}`.slice(0, 60);
      const nouveau = await client.query<{ id: string }>(
        `INSERT INTO comptabilite.schema_comptable (entite_id, code, libelle, date_effet, statut, initie_par, cree_par)
         VALUES ($1,$2,$3,$4::date,'BROUILLON',$5,$5) RETURNING id`,
        [entiteId, code, src.rows[0].libelle, dateEffet, acteurId],
      );
      const id = nouveau.rows[0]!.id;
      const regles = await client.query<{
        id: string;
        categorie_id: string | null;
        evenement_comptable: string;
        sans_ecriture: boolean;
      }>(
        `SELECT id, categorie_id, evenement_comptable, sans_ecriture
         FROM comptabilite.regle_schema_comptable WHERE schema_id = $1`,
        [sourceId],
      );
      for (const r of regles.rows) {
        const nr = await client.query<{ id: string }>(
          `INSERT INTO comptabilite.regle_schema_comptable
             (entite_id, schema_id, categorie_id, evenement_comptable, sans_ecriture, cree_par)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
          [entiteId, id, r.categorie_id, r.evenement_comptable, r.sans_ecriture, acteurId],
        );
        await client.query(
          `INSERT INTO comptabilite.ligne_regle_schema
             (entite_id, regle_id, rang, sens, variable_compte, compte_fixe, montant_source, analytique,
              centre_cout_fixe_id, code_tiers, gabarit_libelle, cree_par)
           SELECT entite_id, $2, rang, sens, variable_compte, compte_fixe, montant_source, analytique,
                  centre_cout_fixe_id, code_tiers, gabarit_libelle, $3
           FROM comptabilite.ligne_regle_schema WHERE regle_id = $1`,
          [r.id, nr.rows[0]!.id, acteurId],
        );
      }
      await this.journal.insererCreation(
        client,
        entiteId,
        acteurId,
        'schema_comptable',
        id,
        { code, dateEffet, copieDe: sourceId },
        contexte,
      );
      return this.chargerDetail(client, entiteId, id);
    });
  }

  /** Crée ou remplace la règle d'un événement (toutes catégories ou une catégorie) dans un brouillon. */
  async enregistrerRegle(
    entiteId: string,
    id: string,
    versionAttendue: number,
    regle: RegleSaisie,
    acteurId: string,
    contexte: ContexteTrace,
  ): Promise<DetailSchema> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.verrouillerModifiable(client, entiteId, id, versionAttendue);
      if (!regle.sansEcriture) {
        if (regle.lignes.length < 2) {
          throw new ErreurMetier(
            'REQUETE_INVALIDE',
            'Une règle comporte au moins une ligne au débit et une au crédit.',
          );
        }
        if (!regleEquilibree(regle.lignes.map((l) => ({ sens: l.sens, montantSource: l.montantSource })))) {
          throw new ErreurMetier(
            'REQUETE_INVALIDE',
            'Règle déséquilibrée : pour tout montant, le total des débits doit égaler celui des crédits.',
            { regle: 'RG-CPT-09' },
          );
        }
      }
      const existante = await client.query<{ id: string }>(
        `SELECT id FROM comptabilite.regle_schema_comptable
         WHERE schema_id = $1 AND evenement_comptable = $2 AND categorie_id IS NOT DISTINCT FROM $3::uuid`,
        [id, regle.evenement, regle.categorieId],
      );
      let regleId = existante.rows[0]?.id;
      if (regleId) {
        await client.query(`DELETE FROM comptabilite.ligne_regle_schema WHERE regle_id = $1`, [regleId]);
        await client.query(
          `UPDATE comptabilite.regle_schema_comptable
           SET sans_ecriture = $2, modifie_par = $3, modifie_le = now(), version = version + 1 WHERE id = $1`,
          [regleId, regle.sansEcriture, acteurId],
        );
      } else {
        regleId = (
          await client.query<{ id: string }>(
            `INSERT INTO comptabilite.regle_schema_comptable
               (entite_id, schema_id, categorie_id, evenement_comptable, sans_ecriture, cree_par)
             VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
            [entiteId, id, regle.categorieId, regle.evenement, regle.sansEcriture, acteurId],
          )
        ).rows[0]!.id;
      }
      if (!regle.sansEcriture) {
        let rang = 1;
        for (const l of regle.lignes) {
          await client.query(
            `INSERT INTO comptabilite.ligne_regle_schema
               (entite_id, regle_id, rang, sens, variable_compte, compte_fixe, montant_source, analytique,
                code_tiers, gabarit_libelle, cree_par)
             VALUES ($1,$2,$3,$4,$5,$6,$7,'AUCUN',$8,$9,$10)`,
            [
              entiteId,
              regleId,
              rang,
              l.sens,
              l.variableCompte,
              l.compteFixe,
              l.montantSource,
              l.codeTiers,
              l.gabaritLibelle,
              acteurId,
            ],
          );
          rang += 1;
        }
      }
      await this.toucher(client, id, acteurId);
      await this.journal.insererModification(
        client,
        entiteId,
        acteurId,
        'schema_comptable',
        id,
        null,
        regle,
        contexte,
        `Règle ${regle.evenement}`,
      );
      return this.chargerDetail(client, entiteId, id);
    });
  }

  /** Supprime une règle propre à une catégorie (la règle générale s'applique de nouveau). */
  async supprimerRegle(
    entiteId: string,
    id: string,
    versionAttendue: number,
    regleId: string,
    acteurId: string,
    contexte: ContexteTrace,
  ): Promise<DetailSchema> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.verrouillerModifiable(client, entiteId, id, versionAttendue);
      const r = await client.query<{ categorie_id: string | null; evenement_comptable: string }>(
        `SELECT categorie_id, evenement_comptable FROM comptabilite.regle_schema_comptable WHERE schema_id = $1 AND id = $2`,
        [id, regleId],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Règle introuvable.');
      if (r.rows[0].categorie_id == null) {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          'La règle générale d’un événement ne se supprime pas : modifiez-la ou déclarez-la « sans écriture ».',
        );
      }
      await client.query(`DELETE FROM comptabilite.ligne_regle_schema WHERE regle_id = $1`, [regleId]);
      await client.query(`DELETE FROM comptabilite.regle_schema_comptable WHERE id = $1`, [regleId]);
      await this.toucher(client, id, acteurId);
      await this.journal.insererModification(
        client,
        entiteId,
        acteurId,
        'schema_comptable',
        id,
        r.rows[0],
        null,
        contexte,
        'Suppression d’une règle de catégorie',
      );
      return this.chargerDetail(client, entiteId, id);
    });
  }

  /** Soumission au DAF : toutes les règles équilibrées et tous les événements couverts. */
  async soumettre(
    entiteId: string,
    id: string,
    versionAttendue: number,
    acteurId: string,
    contexte: ContexteTrace,
  ): Promise<DetailSchema> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.verrouillerModifiable(client, entiteId, id, versionAttendue);
      const detail = await this.chargerDetail(client, entiteId, id);
      if (detail.evenementsManquants.length > 0) {
        throw new ErreurMetier(
          'SCHEMA_COMPTABLE_INCOMPLET',
          `Événements sans règle : ${detail.evenementsManquants.join(', ')}.`,
          { regle: 'RG-CPT-09' },
        );
      }
      const desequilibrees = detail.regles.filter((r) => !r.sansEcriture && !r.equilibree);
      if (desequilibrees.length > 0) {
        throw new ErreurMetier(
          'SCHEMA_COMPTABLE_INCOMPLET',
          `Règles déséquilibrées : ${desequilibrees.map((r) => r.evenement).join(', ')}.`,
          { regle: 'RG-CPT-09' },
        );
      }
      await client.query(
        `UPDATE comptabilite.schema_comptable
         SET statut = 'SOUMIS', modifie_par = $2, modifie_le = now(), version = version + 1 WHERE id = $1`,
        [id, acteurId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        acteurId,
        'schema_comptable',
        id,
        { statut: 'BROUILLON' },
        { statut: 'SOUMIS' },
        contexte,
        'Soumission du schéma comptable',
      );
      return this.chargerDetail(client, entiteId, id);
    });
  }

  /** Validation (DAF, permission 014) ou rejet ; le valideur n'est pas l'initiateur (RG-DRT-01). */
  async decider(
    entiteId: string,
    id: string,
    versionAttendue: number,
    acteurId: string,
    decision: 'VALIDER' | 'REJETER',
    motif: string | null,
    contexte: ContexteTrace,
  ): Promise<DetailSchema> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{
        statut: string;
        version: number;
        initie_par: string;
        date_effet: string;
      }>(
        `SELECT statut, version, initie_par, date_effet::text FROM comptabilite.schema_comptable
         WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
      const s = r.rows[0];
      if (!s) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Schéma comptable introuvable.');
      if (s.version !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (s.statut !== 'SOUMIS') {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Seule une version soumise peut être validée ou rejetée.',
        );
      }
      if (s.initie_par === acteurId) {
        throw new ErreurMetier('SEPARATION_DES_TACHES', 'L’auteur de la version ne peut pas la valider.', {
          regle: 'RG-DRT-01',
        });
      }
      if (decision === 'REJETER') {
        if (!motif) throw new ErreurMetier('REQUETE_INVALIDE', 'Le motif du rejet est obligatoire.');
        await client.query(
          `UPDATE comptabilite.schema_comptable
           SET statut = 'REJETE', modifie_par = $2, modifie_le = now(), version = version + 1 WHERE id = $1`,
          [id, acteurId],
        );
      } else {
        await client.query(
          `UPDATE comptabilite.schema_comptable
           SET statut = 'REMPLACE', modifie_par = $3, modifie_le = now(), version = version + 1
           WHERE entite_id = $1 AND statut = 'VALIDE' AND date_effet = $2::date`,
          [entiteId, s.date_effet, acteurId],
        );
        await client.query(
          `UPDATE comptabilite.schema_comptable
           SET statut = 'VALIDE', valide_par = $2, valide_le = now(), modifie_par = $2, modifie_le = now(),
               version = version + 1
           WHERE id = $1`,
          [id, acteurId],
        );
      }
      await this.journal.insererModification(
        client,
        entiteId,
        acteurId,
        'schema_comptable',
        id,
        { statut: 'SOUMIS' },
        { statut: decision === 'VALIDER' ? 'VALIDE' : 'REJETE' },
        contexte,
        motif ?? (decision === 'VALIDER' ? 'Validation du schéma comptable' : null),
      );
      return this.chargerDetail(client, entiteId, id);
    });
  }

  private async verrouillerModifiable(
    client: PoolClient,
    entiteId: string,
    id: string,
    versionAttendue: number,
  ): Promise<void> {
    const r = await client.query<{ statut: string; version: number }>(
      `SELECT statut, version FROM comptabilite.schema_comptable WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Schéma comptable introuvable.');
    if (r.rows[0].version !== versionAttendue) {
      throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
    }
    if (r.rows[0].statut !== 'BROUILLON' && r.rows[0].statut !== 'REJETE') {
      throw new ErreurMetier(
        'TRANSITION_INTERDITE',
        'Une version validée ou soumise ne se modifie pas : créez une nouvelle version.',
      );
    }
  }

  private async toucher(client: PoolClient, id: string, acteurId: string): Promise<void> {
    await client.query(
      `UPDATE comptabilite.schema_comptable
       SET statut = 'BROUILLON', modifie_par = $2, modifie_le = now(), version = version + 1 WHERE id = $1`,
      [id, acteurId],
    );
  }

  private async chargerDetail(client: PoolClient, entiteId: string, id: string): Promise<DetailSchema> {
    const r = await client.query<Record<string, unknown>>(
      `SELECT s.*, s.date_effet::text AS date_effet_txt,
              (s.statut = 'VALIDE' AND s.id = (
                 SELECT v.id FROM comptabilite.schema_comptable v
                 WHERE v.entite_id = s.entite_id AND v.statut = 'VALIDE' AND v.date_effet <= current_date
                 ORDER BY v.date_effet DESC LIMIT 1)) AS en_vigueur
       FROM comptabilite.schema_comptable s WHERE s.entite_id = $1 AND s.id = $2`,
      [entiteId, id],
    );
    const s = r.rows[0];
    if (!s) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Schéma comptable introuvable.');
    const regles = await client.query<{
      id: string;
      evenement_comptable: string;
      categorie_id: string | null;
      categorie_libelle: string | null;
      sans_ecriture: boolean;
      lignes: Array<Record<string, string | null>> | null;
    }>(
      `SELECT r.id, r.evenement_comptable, r.categorie_id, c.libelle AS categorie_libelle, r.sans_ecriture,
              (SELECT json_agg(json_build_object(
                        'sens', l.sens, 'variableCompte', l.variable_compte, 'compteFixe', l.compte_fixe,
                        'montantSource', l.montant_source, 'codeTiers', l.code_tiers,
                        'gabaritLibelle', l.gabarit_libelle) ORDER BY l.rang)
               FROM comptabilite.ligne_regle_schema l WHERE l.regle_id = r.id) AS lignes
       FROM comptabilite.regle_schema_comptable r
       LEFT JOIN referentiel.categorie c ON c.id = r.categorie_id
       WHERE r.schema_id = $1
       ORDER BY r.evenement_comptable, r.categorie_id NULLS FIRST`,
      [id],
    );
    const generales = new Set(
      regles.rows.filter((x) => x.categorie_id == null).map((x) => x.evenement_comptable),
    );
    return {
      id,
      code: String(s['code']),
      libelle: String(s['libelle']),
      dateEffet: String(s['date_effet_txt']),
      statut: String(s['statut']),
      initiePar: String(s['initie_par']),
      validePar: s['valide_par'] != null ? String(s['valide_par']) : null,
      valideLe: s['valide_le'] instanceof Date ? s['valide_le'].toISOString() : null,
      version: Number(s['version']),
      enVigueur: Boolean(s['en_vigueur']),
      regles: regles.rows.map((x) => {
        const lignes = (x.lignes ?? []).map((l) => ({
          sens: l['sens'] as 'DEBIT' | 'CREDIT',
          variableCompte: l['variableCompte'] ?? null,
          compteFixe: l['compteFixe'] ?? null,
          montantSource: l['montantSource'] as SourceMontant,
          codeTiers: (l['codeTiers'] ?? 'AUCUN') as LigneRegleSaisie['codeTiers'],
          gabaritLibelle: l['gabaritLibelle'] ?? '',
        }));
        return {
          id: x.id,
          evenement: x.evenement_comptable,
          categorieId: x.categorie_id,
          categorieLibelle: x.categorie_libelle,
          sansEcriture: x.sans_ecriture,
          lignes,
          equilibree: x.sans_ecriture || regleEquilibree(lignes),
        };
      }),
      evenementsManquants: EVENEMENTS_COMPTABLES.filter((e) => !generales.has(e)),
    };
  }

  async lister(entiteId: string): Promise<SchemaComptable[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query(
        `SELECT s.*,
                (SELECT count(*)::int FROM comptabilite.regle_schema_comptable r WHERE r.schema_id = s.id) AS nb_regles
         FROM comptabilite.schema_comptable s
         WHERE s.entite_id = $1
         ORDER BY s.date_effet DESC`,
        [entiteId],
      );
      return rows.rows.map((r) => this.map(r as Record<string, unknown>));
    });
  }

  async lire(entiteId: string, id: string): Promise<SchemaComptable> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT s.*,
                (SELECT count(*)::int FROM comptabilite.regle_schema_comptable rg WHERE rg.schema_id = s.id) AS nb_regles
         FROM comptabilite.schema_comptable s
         WHERE s.entite_id = $1 AND s.id = $2`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Schéma comptable introuvable.');
      const regles = await client.query(
        `SELECT evenement_comptable, sans_ecriture, categorie_id
         FROM comptabilite.regle_schema_comptable WHERE schema_id = $1 ORDER BY evenement_comptable`,
        [id],
      );
      const statutMap: Record<string, 'BROUILLON' | 'SOUMISE' | 'VALIDEE' | 'REJETEE'> = {
        BROUILLON: 'BROUILLON',
        SOUMIS: 'SOUMISE',
        VALIDE: 'VALIDEE',
        REJETE: 'REJETEE',
        REMPLACE: 'VALIDEE',
      };
      const row = r.rows[0] as Record<string, unknown>;
      return {
        ...this.map(row),
        versions: [
          {
            numero: 1,
            dateEffet:
              row['date_effet'] instanceof Date
                ? row['date_effet'].toISOString().slice(0, 10)
                : jour(row['date_effet']),
            statut: statutMap[String(row['statut'])] ?? 'BROUILLON',
            version: Number(row['version'] ?? 1),
            auteurId: String(row['initie_par']),
            valideParId: row['valide_par'] != null ? String(row['valide_par']) : null,
            regles: regles.rows.map((rg) => {
              const g = rg as Record<string, unknown>;
              return {
                evenement: String(g['evenement_comptable']) as never,
                categorieId:
                  g['categorie_id'] != null
                    ? String(g['categorie_id'])
                    : '00000000-0000-0000-0000-000000000000',
                sansEcriture: Boolean(g['sans_ecriture']),
                lignes: [],
              };
            }),
          },
        ],
      };
    });
  }

  private map(r: Record<string, unknown>): SchemaComptable {
    return {
      id: String(r['id']),
      entiteId: String(r['entite_id']),
      journal: String(r['code']),
      versionEnVigueur: String(r['statut']) === 'VALIDE' ? 1 : null,
      version: Number(r['version'] ?? 1),
      versions: [],
      ...(r['cree_le'] instanceof Date ? { creeLe: r['cree_le'].toISOString() } : {}),
      ...(r['cree_par'] ? { creePar: String(r['cree_par']) } : {}),
    };
  }
}
