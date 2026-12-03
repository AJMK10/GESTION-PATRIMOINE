import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type {
  CreationTraitementDotation,
  PageTraitementDotation,
  TacheAsynchrone,
  TraitementDotation,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { NumerotationService } from '../socle/numerotation/numerotation.service.js';

/** Traitements de dotation (US-053 T1). */
@Injectable()
export class TraitementsDotationService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
  ) {}

  async lister(entiteId: string, page: number, taille: number): Promise<PageTraitementDotation> {
    return this.base.avecEntites([entiteId], async (client) => {
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM comptabilite.traitement_dotation WHERE entite_id = $1`,
        [entiteId],
      );
      const rows = await client.query(
        `SELECT * FROM comptabilite.traitement_dotation WHERE entite_id = $1
         ORDER BY lance_le DESC LIMIT $2 OFFSET $3`,
        [entiteId, taille, (page - 1) * taille],
      );
      return {
        donnees: rows.rows.map((r) => mapTraitement(r as Record<string, unknown>)),
        page,
        taille,
        total: Number(total.rows[0]!.n),
      };
    });
  }

  async lire(entiteId: string, id: string): Promise<TraitementDotation> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT * FROM comptabilite.traitement_dotation WHERE entite_id = $1 AND id = $2`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Traitement introuvable.');
      return mapTraitement(r.rows[0]! as Record<string, unknown>);
    });
  }

  async lancer(
    entiteId: string,
    utilisateurId: string,
    demande: CreationTraitementDotation,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ tache: TacheAsynchrone; rejouee: boolean }> {
    const empreinte = createHash('sha256').update(JSON.stringify(demande)).digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const existante = await client.query<{
        empreinte_requete: string;
        statut: string;
        reponse: unknown;
      }>(
        `SELECT empreinte_requete, statut, reponse FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`,
        [utilisateurId, cleIdempotence],
      );
      if (existante.rows[0]) {
        const ligne = existante.rows[0]!;
        if (ligne.empreinte_requete !== empreinte) {
          throw new ErreurMetier('CLE_IDEMPOTENCE_REUTILISEE', 'Clé d’idempotence déjà utilisée.');
        }
        if (ligne.statut === 'EN_COURS') {
          throw new ErreurMetier('REQUETE_IDEMPOTENTE_EN_COURS', 'Requête idempotente en cours.');
        }
        return { tache: ligne.reponse as TacheAsynchrone, rejouee: true };
      }
      await client.query(
        `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
         VALUES ($1,$2,$3,'POST','POST /api/v1/traitements-dotation',$4)`,
        [cleIdempotence, utilisateurId, entiteId, empreinte],
      );
      try {
        const periode = await client.query<{
          id: string;
          exercice_id: string;
          date_debut: Date;
          date_fin: Date;
          statut: string;
          numero: number;
        }>(
          `SELECT id, exercice_id, date_debut, date_fin, statut, numero
           FROM comptabilite.periode WHERE entite_id = $1 AND id = $2`,
          [entiteId, demande.periodeId],
        );
        if (!periode.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Période introuvable.');
        if (periode.rows[0]!.statut !== 'OUVERTE') {
          throw new ErreurMetier('PERIODE_CLOTUREE', 'La période est clôturée.', {
            regle: 'PERIODE_CLOTUREE',
          });
        }
        const typePlan = demande.typePlans[0];
        if (!typePlan || demande.typePlans.length !== 1) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'Un seul typePlans à la fois.');
        }
        const pivot = periode.rows[0]!;
        const periodesCibles = await resoudrePeriodes(client, entiteId, pivot, demande.granularite);
        const periodicite =
          demande.granularite === 'ANNEE'
            ? 'ANNUEL'
            : demande.granularite === 'TRIMESTRE'
              ? 'TRIMESTRIEL'
              : 'MENSUEL';
        const dateDebut = periodesCibles[0]!.date_debut.toISOString().slice(0, 10);
        const dateFin = periodesCibles[periodesCibles.length - 1]!.date_fin.toISOString().slice(0, 10);
        const periodeIds = periodesCibles.map((p) => p.id);

        if (demande.mode === 'DEFINITIF') {
          const exist = await client.query(
            `SELECT 1 FROM comptabilite.traitement_dotation
             WHERE entite_id = $1 AND type_plan = $2 AND mode = 'DEFINITIF'
               AND statut IN ('EN_COURS','TERMINE') AND NOT complementaire
               AND daterange(date_debut, date_fin, '[]') && daterange($3::date, $4::date, '[]')
             LIMIT 1`,
            [entiteId, typePlan, dateDebut, dateFin],
          );
          if (exist.rows[0]) {
            throw new ErreurMetier(
              'TRAITEMENT_DEFINITIF_EXISTANT',
              'Un définitif existe déjà pour cette période / plan.',
              { regle: 'RG-CPT-05' },
            );
          }
        }

        const id = randomUUID();
        let numero: string | null = null;
        if (demande.mode === 'DEFINITIF') {
          const annee = dateFin.slice(0, 4);
          const seq = await this.numeros.prochain(client, entiteId, 'DOT', annee);
          const entite = await client.query<{ code: string }>(
            `SELECT code FROM referentiel.entite WHERE id = $1`,
            [entiteId],
          );
          numero = `DOT-${entite.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`;
        }

        await client.query(
          `INSERT INTO comptabilite.traitement_dotation
             (id, entite_id, numero, periodicite, mode, date_debut, date_fin, type_plan, statut,
              cle_idempotence, lance_par, cree_par, version)
           VALUES ($1,$2,$3,$4,$5,$6::date,$7::date,$8,'EN_COURS',$9,$10,$10,1)`,
          [
            id,
            entiteId,
            numero,
            periodicite,
            demande.mode,
            dateDebut,
            dateFin,
            typePlan,
            cleIdempotence,
            utilisateurId,
          ],
        );

        const plans = await client.query<{
          id: string;
          bien_id: string;
          base_amortissable: string;
          valeur_residuelle: string;
          cumul_initial: string;
          duree_mois: number | null;
          methode: string;
          date_debut: Date;
          coefficient_degressif: string | null;
        }>(
          `SELECT id, bien_id, base_amortissable::text, valeur_residuelle::text, cumul_initial::text,
                  duree_mois, methode, date_debut, coefficient_degressif::text AS coefficient_degressif
           FROM comptabilite.plan_amortissement
           WHERE entite_id = $1 AND type_plan = $2 AND courant AND statut = 'ACTIF'
             AND methode <> 'NON_AMORTISSABLE'
             AND date_debut <= $3::date`,
          [entiteId, typePlan, dateFin],
        );

        let total = 0;
        const biensTraites = new Set<string>();
        const statutLigne = demande.mode === 'SIMULATION' ? 'SIMULEE' : 'CALCULEE';
        for (const per of periodesCibles) {
          const perDebut = per.date_debut.toISOString().slice(0, 10);
          const perFin = per.date_fin.toISOString().slice(0, 10);
          const nbJours =
            Math.round((per.date_fin.getTime() - per.date_debut.getTime()) / (24 * 3600 * 1000)) + 1;
          for (const plan of plans.rows) {
            if (!plan.duree_mois || plan.duree_mois <= 0) continue;
            if (plan.date_debut > per.date_fin) continue;
            const deja = await client.query<{ cumul: string }>(
              `SELECT coalesce(sum(dotation),0)::text AS cumul
               FROM comptabilite.ligne_amortissement
               WHERE plan_id = $1 AND type_ligne = 'DOTATION'
                 AND statut IN ('CALCULEE','COMPTABILISEE','SIMULEE')
                 AND date_fin_periode < $2::date`,
              [plan.id, perFin],
            );
            const cumulDebut = Number(plan.cumul_initial) + Number(deja.rows[0]?.cumul ?? 0);
            const base = Number(plan.base_amortissable);
            const residuelle = Number(plan.valeur_residuelle);
            const restant = Math.max(0, base - residuelle - cumulDebut);
            if (restant <= 0) continue;
            let dotationBrute = base / plan.duree_mois;
            if (plan.methode === 'DEGRESSIF') {
              let coeff = Number(plan.coefficient_degressif ?? 0);
              if (!(coeff > 0)) {
                const annees = Math.max(1, Math.ceil(plan.duree_mois / 12));
                const c = await client.query<{ coefficient: string }>(
                  `SELECT coefficient::text FROM comptabilite.coefficient_degressif
                   WHERE entite_id = $1 AND type_plan = $2 AND statut = 'VALIDE'
                     AND duree_min_mois <= $3
                     AND (duree_max_mois IS NULL OR duree_max_mois >= $3)
                   ORDER BY date_effet DESC LIMIT 1`,
                  [entiteId, typePlan, plan.duree_mois],
                );
                coeff = Number(c.rows[0]?.coefficient ?? (annees <= 3 ? 1.5 : annees <= 5 ? 2 : 2.5));
              }
              const tauxAnnuel = Math.min(1, (1 / Math.max(1, Math.ceil(plan.duree_mois / 12))) * coeff);
              const vncCourante = Math.max(0, base - residuelle - cumulDebut);
              dotationBrute = (vncCourante * tauxAnnuel) / 12;
            }
            const dotation = Math.min(restant, Math.round(dotationBrute * 100) / 100);
            if (dotation <= 0) continue;
            const cumulFin = cumulDebut + dotation;
            const vncFin = Math.max(0, base - residuelle - cumulFin);
            await client.query(
              `INSERT INTO comptabilite.ligne_amortissement
                 (id, date_fin_periode, entite_id, plan_id, bien_id, type_plan, periode_id,
                  date_debut_periode, nb_jours, base, dotation, cumul_debut, cumul_fin, vnc_fin,
                  type_ligne, statut, traitement_id, cree_par)
               VALUES ($1,$2::date,$3,$4,$5,$6,$7,$8::date,$9,$10,$11,$12,$13,$14,'DOTATION',$15,$16,$17)`,
              [
                randomUUID(),
                perFin,
                entiteId,
                plan.id,
                plan.bien_id,
                typePlan,
                per.id,
                perDebut,
                nbJours,
                base.toFixed(2),
                dotation.toFixed(2),
                cumulDebut.toFixed(2),
                cumulFin.toFixed(2),
                vncFin.toFixed(2),
                statutLigne,
                id,
                utilisateurId,
              ],
            );
            total += dotation;
            biensTraites.add(plan.bien_id);
          }
        }

        await client.query(
          `UPDATE comptabilite.traitement_dotation
           SET statut = 'TERMINE', termine_le = now(), nb_biens_traites = $2, total_dotations = $3,
               rapport = $4::jsonb, modifie_par = $5, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [
            id,
            biensTraites.size,
            total.toFixed(2),
            JSON.stringify({
              exerciceId: pivot.exercice_id,
              periodeIds,
              granularite: demande.granularite,
              typePlans: demande.typePlans,
            }),
            utilisateurId,
          ],
        );

        const tacheId = randomUUID();
        const maintenant = new Date().toISOString();
        await client.query(
          `INSERT INTO socle.tache_asynchrone
             (id, entite_id, type_tache, parametres, statut, progression, resultat, demande_par, demarre_le, termine_le)
           VALUES ($1,$2,'TRAITEMENT_DOTATION',$3::jsonb,'TERMINEE',100,$4::jsonb,$5,now(),now())`,
          [
            tacheId,
            entiteId,
            JSON.stringify({ traitementId: id }),
            JSON.stringify({
              ressourceType: 'traitement_dotation',
              ressourceId: id,
              lien: `/api/v1/traitements-dotation/${id}`,
            }),
            utilisateurId,
          ],
        );

        const tache: TacheAsynchrone = {
          id: tacheId,
          type: 'TRAITEMENT_DOTATION',
          statut: 'TERMINEE',
          progression: 100,
          entiteId,
          demandeurId: utilisateurId,
          creeLe: maintenant,
          debuteLe: maintenant,
          termineLe: maintenant,
          resultat: {
            ressourceType: 'traitement_dotation',
            ressourceId: id,
            lien: `/api/v1/traitements-dotation/${id}`,
          },
        };

        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'traitement_dotation',
          id,
          { mode: demande.mode, typePlan, nb: biensTraites.size, total },
          contexte,
        );
        await client.query(
          `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 202, reponse = $3::jsonb
           WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence, JSON.stringify(tache)],
        );
        return { tache, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async valider(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<TraitementDotation> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT * FROM comptabilite.traitement_dotation WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Traitement introuvable.');
      const t = r.rows[0] as Record<string, unknown>;
      if (Number(t['version']) !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (String(t['mode']) !== 'DEFINITIF' || String(t['statut']) !== 'TERMINE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Seul un définitif terminé peut être validé.');
      }
      if (String(t['lance_par']) === utilisateurId) {
        throw new ErreurMetier('SEPARATION_DES_TACHES', 'Le lanceur ne peut pas valider.', {
          regle: 'RG-DRT-01',
        });
      }
      await client.query(
        `UPDATE comptabilite.ligne_amortissement
         SET statut = 'COMPTABILISEE'
         WHERE traitement_id = $1 AND statut = 'CALCULEE'`,
        [id],
      );

      const nbEcritures = await this.genererEcrituresDotation(client, entiteId, id, utilisateurId);

      const rapport = {
        ...((t['rapport'] as Record<string, unknown> | null) ?? {}),
        validePar: utilisateurId,
        valideLe: new Date().toISOString(),
        ecrituresGenerees: nbEcritures,
      };
      await client.query(
        `UPDATE comptabilite.traitement_dotation
         SET rapport = $2::jsonb, modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, JSON.stringify(rapport), utilisateurId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'traitement_dotation',
        id,
        { statut: 'A_VALIDER' },
        { statut: 'COMPTABILISE', ecrituresGenerees: nbEcritures },
        contexte,
        'Validation traitement dotation',
      );
      return mapTraitement(
        (await client.query(`SELECT * FROM comptabilite.traitement_dotation WHERE id = $1`, [id]))
          .rows[0]! as Record<string, unknown>,
        true,
      );
    });
  }

  /**
   * Une écriture DOTATION par bien (somme des lignes COMPTABILISEE du traitement).
   * Compte 681x / 28xxx via schéma VALIDE (US-056).
   */
  private async genererEcrituresDotation(
    client: PoolClient,
    entiteId: string,
    traitementId: string,
    utilisateurId: string,
  ): Promise<number> {
    const schema = await client.query<{ schema_id: string; regle_id: string }>(
      `SELECT s.id AS schema_id, r.id AS regle_id
       FROM comptabilite.schema_comptable s
       JOIN comptabilite.regle_schema_comptable r ON r.schema_id = s.id
       WHERE s.entite_id = $1 AND s.statut = 'VALIDE' AND s.date_effet <= current_date
         AND r.evenement_comptable = 'DOTATION'
         AND r.categorie_id IS NULL AND NOT r.sans_ecriture
       ORDER BY s.date_effet DESC LIMIT 1`,
      [entiteId],
    );
    if (!schema.rows[0]) {
      throw new ErreurMetier(
        'SCHEMA_COMPTABLE_INCOMPLET',
        'Schéma comptable incomplet pour DOTATION (règle manquante).',
      );
    }

    const lignesRegle = await client.query<{
      sens: string;
      variable_compte: string | null;
      compte_fixe: string | null;
    }>(
      `SELECT sens, variable_compte, compte_fixe
       FROM comptabilite.ligne_regle_schema WHERE regle_id = $1 ORDER BY rang`,
      [schema.rows[0]!.regle_id],
    );
    if (lignesRegle.rows.length < 2) {
      throw new ErreurMetier('SCHEMA_COMPTABLE_INCOMPLET', 'Règle DOTATION sans lignes débit/crédit.');
    }

    const agregats = await client.query<{
      bien_id: string;
      categorie_id: string;
      code_bien: string;
      libelle: string;
      total: string;
      date_fin: string;
    }>(
      `SELECT p.bien_id, b.categorie_id, b.code_bien, b.libelle,
              sum(l.dotation)::text AS total,
              max(l.date_fin_periode)::text AS date_fin
       FROM comptabilite.ligne_amortissement l
       JOIN comptabilite.plan_amortissement p ON p.id = l.plan_id
       JOIN patrimoine.bien b ON b.id = p.bien_id
       WHERE l.traitement_id = $1 AND l.statut = 'COMPTABILISEE' AND l.dotation > 0
       GROUP BY p.bien_id, b.categorie_id, b.code_bien, b.libelle`,
      [traitementId],
    );

    let nb = 0;
    for (const ag of agregats.rows) {
      const deja = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM comptabilite.ecriture
         WHERE entite_id = $1 AND source_type = 'TRAITEMENT_DOTATION'
           AND source_id = $2 AND bien_id = $3 AND statut = 'VALIDEE'`,
        [entiteId, traitementId, ag.bien_id],
      );
      if (Number(deja.rows[0]?.n ?? 0) > 0) continue;

      const dateComptable = String(ag.date_fin).slice(0, 10);
      const periode = await client.query<{ id: string }>(
        `SELECT id FROM comptabilite.periode
         WHERE entite_id = $1 AND statut = 'OUVERTE'
           AND $2::date BETWEEN date_debut AND date_fin
         LIMIT 1`,
        [entiteId, dateComptable],
      );
      if (!periode.rows[0]) {
        throw new ErreurMetier('PERIODE_CLOTUREE', `Aucune période ouverte pour la date ${dateComptable}.`, {
          regle: 'RG-T06',
        });
      }

      const param = await client.query<{
        compte_amortissement: string | null;
        compte_dotation: string | null;
      }>(
        `SELECT compte_amortissement, compte_dotation
         FROM referentiel.parametre_comptable_categorie
         WHERE categorie_id = $1 AND statut = 'VALIDE'
         ORDER BY date_effet DESC LIMIT 1`,
        [ag.categorie_id],
      );

      const annee = dateComptable.slice(0, 4);
      const seq = await this.numeros.prochain(client, entiteId, 'ECRITURE', annee);
      const numero = `ECR-${annee}-${seq.padStart(6, '0')}`;
      const libelle = `Dotation ${ag.code_bien} — ${ag.libelle}`.slice(0, 200);
      const ecriture = await client.query<{ id: string }>(
        `INSERT INTO comptabilite.ecriture
           (entite_id, numero, evenement_comptable, date_comptable, periode_id, journal, libelle,
            devise, source_type, source_id, bien_id, schema_id, cree_par)
         VALUES ($1,$2,'DOTATION',$3::date,$4,'OD',$5,'XOF','TRAITEMENT_DOTATION',$6,$7,$8,$9)
         RETURNING id`,
        [
          entiteId,
          numero,
          dateComptable,
          periode.rows[0]!.id,
          libelle,
          traitementId,
          ag.bien_id,
          schema.rows[0]!.schema_id,
          utilisateurId,
        ],
      );

      let rang = 1;
      for (const ligne of lignesRegle.rows) {
        let compte = ligne.compte_fixe;
        if (ligne.variable_compte === 'COMPTE_DOTATION') compte = param.rows[0]?.compte_dotation ?? null;
        if (ligne.variable_compte === 'COMPTE_AMORTISSEMENT') {
          compte = param.rows[0]?.compte_amortissement ?? null;
        }
        if (!compte) {
          throw new ErreurMetier(
            'SCHEMA_COMPTABLE_INCOMPLET',
            `Compte non résolu pour ${ligne.variable_compte ?? 'fixe'} (catégorie ${ag.categorie_id}).`,
          );
        }
        const debit = ligne.sens === 'DEBIT' ? ag.total : '0';
        const credit = ligne.sens === 'CREDIT' ? ag.total : '0';
        await client.query(
          `INSERT INTO comptabilite.ligne_ecriture
             (entite_id, ecriture_id, rang, compte, debit, credit, libelle, cree_par)
           VALUES ($1,$2,$3,$4,$5::numeric,$6::numeric,$7,$8)`,
          [entiteId, ecriture.rows[0]!.id, rang, compte, debit, credit, libelle, utilisateurId],
        );
        rang += 1;
      }
      nb += 1;
    }
    return nb;
  }
}

type PeriodeCible = {
  id: string;
  exercice_id: string;
  date_debut: Date;
  date_fin: Date;
  statut: string;
  numero: number;
};

async function resoudrePeriodes(
  client: PoolClient,
  entiteId: string,
  pivot: PeriodeCible,
  granularite: string,
): Promise<PeriodeCible[]> {
  if (granularite === 'MOIS') return [pivot];
  if (granularite === 'TRIMESTRE') {
    const trimestre = Math.ceil(pivot.numero / 3);
    const minNum = (trimestre - 1) * 3 + 1;
    const maxNum = trimestre * 3;
    const rows = await client.query<PeriodeCible>(
      `SELECT id, exercice_id, date_debut, date_fin, statut, numero
       FROM comptabilite.periode
       WHERE entite_id = $1 AND exercice_id = $2 AND numero BETWEEN $3 AND $4
         AND numero <= $5
       ORDER BY numero`,
      [entiteId, pivot.exercice_id, minNum, maxNum, pivot.numero],
    );
    if (rows.rows.length === 0) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Aucune période pour le trimestre demandé.');
    }
    const fermee = rows.rows.find((p) => p.statut !== 'OUVERTE');
    if (fermee) {
      throw new ErreurMetier('PERIODE_CLOTUREE', 'Une période du trimestre est clôturée.', {
        regle: 'PERIODE_CLOTUREE',
      });
    }
    return rows.rows;
  }
  if (granularite === 'ANNEE') {
    const rows = await client.query<PeriodeCible>(
      `SELECT id, exercice_id, date_debut, date_fin, statut, numero
       FROM comptabilite.periode
       WHERE entite_id = $1 AND exercice_id = $2 AND numero <= $3
       ORDER BY numero`,
      [entiteId, pivot.exercice_id, pivot.numero],
    );
    if (rows.rows.length === 0) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Aucune période pour l’exercice demandé.');
    }
    const fermee = rows.rows.find((p) => p.statut !== 'OUVERTE');
    if (fermee) {
      throw new ErreurMetier('PERIODE_CLOTUREE', 'Une période de l’exercice est clôturée.', {
        regle: 'PERIODE_CLOTUREE',
      });
    }
    return rows.rows;
  }
  throw new ErreurMetier('REQUETE_INVALIDE', 'granularite invalide (MOIS | TRIMESTRE | ANNEE).');
}

function mapTraitement(r: Record<string, unknown>, comptabilise = false): TraitementDotation {
  const rapport = (r['rapport'] ?? {}) as Record<string, unknown>;
  const mode = String(r['mode']) as 'SIMULATION' | 'DEFINITIF';
  const statutDb = String(r['statut']);
  let statut: TraitementDotation['statut'] = 'EN_COURS';
  if (statutDb === 'EN_ECHEC') statut = 'ECHEC';
  else if (statutDb === 'ANNULE') statut = 'ANNULE';
  else if (statutDb === 'TERMINE') {
    if (comptabilise || rapport['validePar']) statut = 'COMPTABILISE';
    else if (mode === 'SIMULATION') statut = 'TERMINE_SIMULATION';
    else statut = 'A_VALIDER';
  } else if (statutDb === 'EN_COURS') statut = 'EN_COURS';

  const granularite =
    String(r['periodicite']) === 'TRIMESTRIEL'
      ? 'TRIMESTRE'
      : String(r['periodicite']) === 'ANNUEL'
        ? 'ANNEE'
        : 'MOIS';

  return {
    id: String(r['id']),
    entiteId: String(r['entite_id']),
    ...(r['numero'] ? { numero: String(r['numero']) } : {}),
    mode,
    granularite,
    exerciceId: String(rapport['exerciceId'] ?? ''),
    periodeIds: Array.isArray(rapport['periodeIds']) ? (rapport['periodeIds'] as string[]) : [],
    typePlans: Array.isArray(rapport['typePlans'])
      ? (rapport['typePlans'] as TraitementDotation['typePlans'])
      : [r['type_plan'] as TraitementDotation['typePlans'][0]],
    statut,
    nombreBiens: Number(r['nb_biens_traites'] ?? 0),
    nombreAnomalies: Number(r['nb_anomalies'] ?? 0),
    totalDotations: String(r['total_dotations'] ?? '0'),
    version: Number(r['version'] ?? 1),
    ...(r['cree_le'] instanceof Date ? { creeLe: r['cree_le'].toISOString() } : {}),
    ...(r['cree_par'] ? { creePar: String(r['cree_par']) } : {}),
  };
}
