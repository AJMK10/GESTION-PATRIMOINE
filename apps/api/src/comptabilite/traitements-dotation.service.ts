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
import { MoteurEcritures } from '../socle/comptabilite/moteur-ecritures.service.js';
import { NumerotationService } from '../socle/numerotation/numerotation.service.js';
import { jour } from '../socle/jour.js';
import { dotationDegressive } from './degressif.js';
import { arrondir, type ConventionProrata, dotationLineaire, type ModeArrondi } from './lineaire.js';
import { dotationUnitesOeuvre, unitesRestantesDebutPlan } from './unites-oeuvre.js';

/** Traitements de dotation (US-053 T1). */
@Injectable()
export class TraitementsDotationService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
    @Inject(MoteurEcritures) private readonly ecritures: MoteurEcritures,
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
          convention_prorata: ConventionProrata | null;
          mode_arrondi: ModeArrondi | null;
          unites_totales: string | null;
          origine: string;
        }>(
          `SELECT id, bien_id, base_amortissable::text, valeur_residuelle::text, cumul_initial::text,
                  duree_mois, methode, date_debut, coefficient_degressif::text AS coefficient_degressif,
                  convention_prorata, mode_arrondi, unites_totales::text, origine
           FROM comptabilite.plan_amortissement
           WHERE entite_id = $1 AND type_plan = $2 AND courant AND statut = 'ACTIF'
             AND methode <> 'NON_AMORTISSABLE'
             AND date_debut <= $3::date`,
          [entiteId, typePlan, dateFin],
        );

        const ex = await client.query<{ debut: string; fin: string }>(
          `SELECT date_debut::text AS debut, date_fin::text AS fin FROM comptabilite.exercice WHERE id = $1`,
          [pivot.exercice_id],
        );
        const exercice = ex.rows[0]!;
        // Décimales de la devise de tenue : 0 pour le XOF (RG-T05).
        const dev = await client.query<{ decimales: number }>(
          `SELECT d.decimales FROM referentiel.entite e JOIN referentiel.devise d ON d.code = e.devise_tenue
           WHERE e.id = $1`,
          [entiteId],
        );
        const decimales = dev.rows[0]?.decimales ?? 2;

        let total = 0;
        const biensTraites = new Set<string>();
        const statutLigne = demande.mode === 'SIMULATION' ? 'SIMULEE' : 'CALCULEE';
        for (const per of periodesCibles) {
          const perDebut = per.date_debut.toISOString().slice(0, 10);
          const perFin = per.date_fin.toISOString().slice(0, 10);
          const nbJours =
            Math.round((per.date_fin.getTime() - per.date_debut.getTime()) / (24 * 3600 * 1000)) + 1;
          for (const plan of plans.rows) {
            const parUnites = plan.methode === 'UNITES_OEUVRE';
            if (!parUnites && (!plan.duree_mois || plan.duree_mois <= 0)) continue;
            if (plan.date_debut > per.date_fin) continue;
            const deja = await client.query<{ cumul: string }>(
              `SELECT coalesce(sum(dotation),0)::text AS cumul
               FROM comptabilite.ligne_amortissement
               WHERE plan_id = $1 AND type_ligne = 'DOTATION'
                 AND (statut IN ('CALCULEE','COMPTABILISEE') OR (statut = 'SIMULEE' AND traitement_id = $3))
                 AND date_fin_periode < $2::date`,
              [plan.id, perFin, id],
            );
            const cumulDebut = Number(plan.cumul_initial) + Number(deja.rows[0]?.cumul ?? 0);
            const base = Number(plan.base_amortissable);
            const residuelle = Number(plan.valeur_residuelle);
            const restant = Math.max(0, base - residuelle - cumulDebut);
            if (restant <= 0) continue;
            let dotationDegressif: number | null = null;
            if (plan.methode === 'DEGRESSIF') {
              let coeff = Number(plan.coefficient_degressif ?? 0);
              if (!(coeff > 0)) {
                const annees = Math.max(1, Math.ceil((plan.duree_mois ?? 12) / 12));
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
              // Annuité fixe dans l'exercice, passage au linéaire, bien soldé en fin de plan.
              const dansExercice = await client.query<{ cumul: string }>(
                `SELECT coalesce(sum(dotation),0)::text AS cumul
                 FROM comptabilite.ligne_amortissement
                 WHERE plan_id = $1 AND type_ligne = 'DOTATION'
                   AND (statut IN ('CALCULEE','COMPTABILISEE') OR (statut = 'SIMULEE' AND traitement_id = $4))
                   AND date_fin_periode >= $2::date AND date_fin_periode < $3::date`,
                [plan.id, exercice.debut, perFin, id],
              );
              const dejaDansExercice = Number(dansExercice.rows[0]?.cumul ?? 0);
              // Rang de l'exercice compté sur les exercices enregistrés, s'ils remontent jusqu'à
              // la mise en service (exercices de durée inégale) ; sinon, déduit des dates.
              const dateDebutPlan = plan.date_debut.toISOString().slice(0, 10);
              const rangs = await client.query<{ rang: number; couvre: boolean }>(
                `SELECT count(*)::int AS rang, bool_or(date_debut <= $2::date) AS couvre
                 FROM comptabilite.exercice
                 WHERE entite_id = $1 AND date_fin >= $2::date AND date_debut <= $3::date`,
                [entiteId, dateDebutPlan, exercice.debut],
              );
              const rangConnu = rangs.rows[0]?.couvre ? rangs.rows[0].rang : undefined;
              dotationDegressif = dotationDegressive({
                amortissable: base - residuelle,
                dureeMois: plan.duree_mois ?? 0,
                coefficient: coeff,
                dateDebutPlan,
                debutExercice: exercice.debut,
                finExercice: exercice.fin,
                debutPeriode: perDebut,
                finPeriode: perFin,
                cumulAvantExercice: cumulDebut - dejaDansExercice,
                dejaDansExercice,
                decimales,
                ...(rangConnu ? { rang: rangConnu } : {}),
              });
            }
            const mode = plan.mode_arrondi ?? 'DEMI_SUPERIEUR';
            // Rattrapage : un mois sauté depuis la dernière dotation est compté dans celle-ci, pour
            // que la charge de l'exercice corresponde au temps réellement écoulé.
            let debutCalcul = perDebut;
            let derniereFin: string | null = null;
            if (dotationDegressif == null) {
              const derniere = await client.query<{ fin: string | null }>(
                `SELECT max(date_fin_periode)::text AS fin FROM comptabilite.ligne_amortissement
                 WHERE plan_id = $1 AND type_ligne = 'DOTATION' AND date_fin_periode < $2::date
                   AND (statut IN ('CALCULEE','COMPTABILISEE') OR (statut = 'SIMULEE' AND traitement_id = $3))`,
                [plan.id, perDebut, id],
              );
              const fin = derniere.rows[0]?.fin;
              derniereFin = fin ?? null;
              if (fin) {
                const lendemain = new Date(Date.parse(`${fin}T00:00:00Z`) + 24 * 3600 * 1000)
                  .toISOString()
                  .slice(0, 10);
                if (lendemain < debutCalcul) debutCalcul = lendemain;
              }
            }
            const dotation = parUnites
              ? await dotationParUnites(client, {
                  bienId: plan.bien_id,
                  dateDebutPlan: plan.date_debut.toISOString().slice(0, 10),
                  amortissable: base - residuelle,
                  cumulInitial: Number(plan.cumul_initial),
                  unitesTotales: Number(plan.unites_totales ?? 0),
                  repris: plan.origine === 'REPRISE_INITIALE',
                  derniereFin,
                  jusqua: perFin,
                  restant,
                  decimales,
                  mode,
                })
              : dotationDegressif != null
                ? Math.min(arrondir(restant, decimales), arrondir(dotationDegressif, decimales, mode))
                : dotationLineaire({
                    resteAAmortir: restant,
                    dateDebutPlan: plan.date_debut.toISOString().slice(0, 10),
                    dureeMois: plan.duree_mois ?? 0,
                    convention: plan.convention_prorata ?? 'MOIS_ENTIERS',
                    debutPeriode: debutCalcul,
                    finPeriode: perFin,
                    decimales,
                    mode,
                  });
            if (dotation <= 0) continue;
            const cumulFin = cumulDebut + dotation;
            // Valeur nette comptable : valeur d'origine − amortissements (résiduelle comprise).
            const vncFin = Math.max(0, base - cumulFin);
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

      const nbEcritures = await this.genererEcrituresDotation(
        client,
        entiteId,
        id,
        utilisateurId,
        String(t['type_plan'] ?? 'COMPTABLE'),
      );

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
   * Dotation complémentaire à la sortie d'un bien (cession, mise au rebut, transfert, restitution) :
   * le bien est amorti jusqu'à sa date de sortie, et la dotation est passée en comptabilité avant
   * l'écriture de sortie, pour que la valeur nette de sortie et le résultat de cession soient justes.
   * En mois entiers, le mois de sortie n'est pas compté (le mois de mise en service l'est).
   * Renvoie le montant doté sur le plan comptable.
   */
  async doterJusquALaSortie(
    client: PoolClient,
    entiteId: string,
    bienId: string,
    dateSortie: string,
    utilisateurId: string,
  ): Promise<number> {
    const per = await client.query<{ id: string; ex_debut: string; ex_fin: string }>(
      `SELECT p.id, e.date_debut::text AS ex_debut, e.date_fin::text AS ex_fin
       FROM comptabilite.periode p JOIN comptabilite.exercice e ON e.id = p.exercice_id
       WHERE p.entite_id = $1 AND p.date_debut <= $2::date AND p.date_fin >= $2::date
       LIMIT 1`,
      [entiteId, dateSortie],
    );
    const periode = per.rows[0];
    if (!periode) return 0;
    const dev = await client.query<{ decimales: number; code: string }>(
      `SELECT d.decimales, e.code FROM referentiel.entite e JOIN referentiel.devise d ON d.code = e.devise_tenue
       WHERE e.id = $1`,
      [entiteId],
    );
    const decimales = dev.rows[0]?.decimales ?? 2;
    const plans = await client.query<{
      id: string;
      type_plan: string;
      methode: string;
      duree_mois: number | null;
      base_amortissable: string;
      valeur_residuelle: string;
      cumul_initial: string;
      date_debut: string;
      convention_prorata: ConventionProrata | null;
      mode_arrondi: ModeArrondi | null;
      coefficient_degressif: string | null;
      unites_totales: string | null;
      origine: string;
    }>(
      `SELECT id, type_plan, methode, duree_mois, base_amortissable::text, valeur_residuelle::text,
              cumul_initial::text, date_debut::text, convention_prorata, mode_arrondi,
              coefficient_degressif::text, unites_totales::text, origine
       FROM comptabilite.plan_amortissement
       WHERE bien_id = $1 AND courant AND statut = 'ACTIF'
         AND methode IN ('LINEAIRE','DEGRESSIF','UNITES_OEUVRE')
         AND type_plan IN ('COMPTABLE','FISCAL') AND date_debut <= $2::date
       ORDER BY type_plan`,
      [bienId, dateSortie],
    );
    let totalComptable = 0;
    for (const plan of plans.rows) {
      const parUnites = plan.methode === 'UNITES_OEUVRE';
      if (!parUnites && (!plan.duree_mois || plan.duree_mois <= 0)) continue;
      const dureeMois = plan.duree_mois ?? 0;
      const deja = await client.query<{ cumul: string; derniere: string | null; dans_exercice: string }>(
        `SELECT coalesce(sum(dotation), 0)::text AS cumul, max(date_fin_periode)::text AS derniere,
                coalesce(sum(dotation) FILTER (WHERE date_fin_periode >= $2::date), 0)::text AS dans_exercice
         FROM comptabilite.ligne_amortissement
         WHERE plan_id = $1 AND statut IN ('CALCULEE','COMPTABILISEE') AND type_ligne <> 'REPRISE_INITIALE'`,
        [plan.id, periode.ex_debut],
      );
      const derniere = deja.rows[0]?.derniere ?? null;
      if (derniere && derniere >= dateSortie) continue;
      const jourSuivant = (d: string) =>
        new Date(Date.parse(`${d}T00:00:00Z`) + 24 * 3600 * 1000).toISOString().slice(0, 10);
      // Par unités d'œuvre, tous les relevés depuis le début du plan comptent.
      const debut = derniere
        ? jourSuivant(derniere)
        : parUnites || plan.date_debut > periode.ex_debut
          ? plan.date_debut
          : periode.ex_debut;
      const convention = plan.convention_prorata ?? 'MOIS_ENTIERS';
      const finDuMois = (d: string) =>
        new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).toISOString().slice(0, 10);
      const fin =
        !parUnites && convention === 'MOIS_ENTIERS' && dateSortie !== finDuMois(dateSortie)
          ? new Date(Date.UTC(Number(dateSortie.slice(0, 4)), Number(dateSortie.slice(5, 7)) - 1, 0))
              .toISOString()
              .slice(0, 10)
          : dateSortie;
      if (fin < debut) continue;
      const base = Number(plan.base_amortissable);
      const residuelle = Number(plan.valeur_residuelle);
      const cumulDebut = Number(plan.cumul_initial) + Number(deja.rows[0]?.cumul ?? 0);
      const restant = arrondir(Math.max(0, base - residuelle - cumulDebut), decimales);
      if (restant <= 0) continue;
      const mode = plan.mode_arrondi ?? 'DEMI_SUPERIEUR';
      let dotation: number;
      if (parUnites) {
        dotation = await dotationParUnites(client, {
          bienId,
          dateDebutPlan: plan.date_debut,
          amortissable: base - residuelle,
          cumulInitial: Number(plan.cumul_initial),
          unitesTotales: Number(plan.unites_totales ?? 0),
          repris: plan.origine === 'REPRISE_INITIALE',
          derniereFin: derniere,
          jusqua: fin,
          restant,
          decimales,
          mode,
        });
      } else if (plan.methode === 'DEGRESSIF') {
        const dansExercice = Number(deja.rows[0]?.dans_exercice ?? 0);
        const annees = Math.max(1, Math.ceil(dureeMois / 12));
        const coeff = Number(plan.coefficient_degressif ?? 0) || (annees <= 3 ? 1.5 : annees <= 5 ? 2 : 2.5);
        dotation = Math.min(
          restant,
          arrondir(
            dotationDegressive({
              amortissable: base - residuelle,
              dureeMois,
              coefficient: coeff,
              dateDebutPlan: plan.date_debut,
              debutExercice: periode.ex_debut,
              finExercice: periode.ex_fin,
              debutPeriode: debut,
              finPeriode: fin,
              cumulAvantExercice: cumulDebut - dansExercice,
              dejaDansExercice: dansExercice,
              decimales,
            }),
            decimales,
            mode,
          ),
        );
      } else {
        dotation = dotationLineaire({
          resteAAmortir: restant,
          dateDebutPlan: plan.date_debut,
          dureeMois,
          convention,
          debutPeriode: debut,
          finPeriode: fin,
          decimales,
          mode,
        });
      }
      if (dotation <= 0) continue;

      const traitementId = randomUUID();
      const annee = fin.slice(0, 4);
      const seq = await this.numeros.prochain(client, entiteId, 'DOT', annee);
      await client.query(
        `INSERT INTO comptabilite.traitement_dotation
           (id, entite_id, numero, periodicite, mode, date_debut, date_fin, type_plan, statut,
            cle_idempotence, complementaire, lance_par, cree_par, termine_le, nb_biens_traites,
            total_dotations, rapport, version)
         VALUES ($1,$2,$3,'MENSUEL','DEFINITIF',$4::date,$5::date,$6,'TERMINE',$7,true,$8,$8,now(),1,$9,$10::jsonb,1)`,
        [
          traitementId,
          entiteId,
          `DOT-${dev.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`,
          debut,
          fin,
          plan.type_plan,
          `sortie:${bienId}:${plan.id}`,
          utilisateurId,
          dotation.toFixed(2),
          JSON.stringify({ sortie: true, bienId, dateSortie, validePar: utilisateurId }),
        ],
      );
      const cumulFin = cumulDebut + dotation;
      await client.query(
        `INSERT INTO comptabilite.ligne_amortissement
           (id, date_fin_periode, entite_id, plan_id, bien_id, type_plan, periode_id,
            date_debut_periode, nb_jours, base, dotation, cumul_debut, cumul_fin, vnc_fin,
            type_ligne, statut, traitement_id, cree_par)
         VALUES ($1,$2::date,$3,$4,$5,$6,$7,$8::date,$9,$10,$11,$12,$13,$14,'DOTATION','COMPTABILISEE',$15,$16)`,
        [
          randomUUID(),
          fin,
          entiteId,
          plan.id,
          bienId,
          plan.type_plan,
          periode.id,
          debut,
          Math.round((Date.parse(fin) - Date.parse(debut)) / (24 * 3600 * 1000)) + 1,
          base.toFixed(2),
          dotation.toFixed(2),
          cumulDebut.toFixed(2),
          cumulFin.toFixed(2),
          Math.max(0, base - cumulFin).toFixed(2),
          traitementId,
          utilisateurId,
        ],
      );
      // Écriture datée du jour de sortie (période ouverte), même pour un rattrapage de mois passés.
      await this.genererEcrituresDotation(
        client,
        entiteId,
        traitementId,
        utilisateurId,
        plan.type_plan,
        dateSortie,
      );
      if (plan.type_plan === 'COMPTABLE') totalComptable += dotation;
    }
    return totalComptable;
  }

  /**
   * Plan COMPTABLE : une écriture DOTATION par bien (somme des lignes comptabilisées du traitement),
   * puis reprise des subventions d'investissement au même rythme (AJ-01).
   * Plan FISCAL : pas de dotation au journal ; l'écart avec le plan comptable des mêmes périodes
   * est constaté en amortissement dérogatoire (dotation 851/151 ou reprise 151/861, RG-CPT-04, ENT-02).
   */
  private async genererEcrituresDotation(
    client: PoolClient,
    entiteId: string,
    traitementId: string,
    utilisateurId: string,
    typePlan: string,
    dateComptableForcee?: string,
  ): Promise<number> {
    const agregats = await client.query<{
      bien_id: string;
      categorie_id: string;
      code_bien: string;
      libelle: string;
      total: string;
      base: string;
      date_fin: string;
      periode_id: string;
      periodes: string[];
    }>(
      `SELECT p.bien_id, b.categorie_id, b.code_bien, b.libelle,
              sum(l.dotation)::text AS total,
              max(p.base_amortissable)::text AS base,
              max(l.date_fin_periode)::text AS date_fin,
              (array_agg(l.periode_id ORDER BY l.date_fin_periode DESC))[1]::text AS periode_id,
              array_agg(DISTINCT l.periode_id::text) AS periodes
       FROM comptabilite.ligne_amortissement l
       JOIN comptabilite.plan_amortissement p ON p.id = l.plan_id
       JOIN patrimoine.bien b ON b.id = p.bien_id
       WHERE l.traitement_id = $1 AND l.statut = 'COMPTABILISEE'
       GROUP BY p.bien_id, b.categorie_id, b.code_bien, b.libelle`,
      [traitementId],
    );

    let nb = 0;
    for (const ag of agregats.rows) {
      const dateComptable = dateComptableForcee ?? jour(ag.date_fin);
      const commun = {
        entiteId,
        categorieId: ag.categorie_id,
        bienId: ag.bien_id,
        dateComptable,
        sourceType: 'TRAITEMENT_DOTATION',
        sourceId: traitementId,
        libelle: `${ag.code_bien} — ${ag.libelle}`,
        utilisateurId,
      };
      if (typePlan === 'COMPTABLE') {
        if (Number(ag.total) <= 0) continue;
        const e = await this.ecritures.generer(client, {
          ...commun,
          evenement: 'DOTATION',
          montants: { DOTATION: ag.total },
        });
        if (e) nb += 1;
        nb += await this.ecritures.reprendreSubventions(client, {
          ...commun,
          dotation: { montant: Number(ag.total), base: Number(ag.base) },
        });
        continue;
      }
      if (typePlan !== 'FISCAL') continue;
      // Dérogatoire = dotation fiscale − dotation comptable des mêmes périodes.
      const comptable = await client.query<{ total: string }>(
        `SELECT coalesce(sum(l.dotation), 0)::text AS total
         FROM comptabilite.ligne_amortissement l
         JOIN comptabilite.plan_amortissement p ON p.id = l.plan_id
         WHERE p.bien_id = $1 AND p.type_plan = 'COMPTABLE' AND l.statut = 'COMPTABILISEE'
           AND l.periode_id = ANY($2::uuid[])`,
        [ag.bien_id, ag.periodes],
      );
      const cumulAvant = await client.query<{ cumul: string }>(
        `SELECT coalesce((SELECT cumul_derogatoire FROM comptabilite.ligne_derogatoire
                          WHERE bien_id = $1 AND statut = 'COMPTABILISEE'
                          ORDER BY cree_le DESC LIMIT 1), 0)::text AS cumul`,
        [ag.bien_id],
      );
      const ecart = Math.round((Number(ag.total) - Number(comptable.rows[0]!.total)) * 100);
      const cumul = Math.round(Number(cumulAvant.rows[0]!.cumul) * 100);
      const dotationDerog = ecart > 0 ? ecart : 0;
      const repriseDerog = ecart < 0 ? Math.min(-ecart, cumul) : 0;
      await client.query(
        `INSERT INTO comptabilite.ligne_derogatoire
           (entite_id, bien_id, periode_id, traitement_id, dotation_comptable, dotation_fiscale,
            dotation_derogatoire, reprise_derogatoire, cumul_derogatoire, statut, cree_par)
         VALUES ($1,$2,$3,$4,$5::numeric,$6::numeric,$7::numeric,$8::numeric,$9::numeric,'COMPTABILISEE',$10)
         ON CONFLICT (bien_id, periode_id, traitement_id) DO NOTHING`,
        [
          entiteId,
          ag.bien_id,
          ag.periode_id,
          traitementId,
          comptable.rows[0]!.total,
          ag.total,
          (dotationDerog / 100).toFixed(2),
          (repriseDerog / 100).toFixed(2),
          ((cumul + dotationDerog - repriseDerog) / 100).toFixed(2),
          utilisateurId,
        ],
      );
      if (dotationDerog > 0 || repriseDerog > 0) {
        const e = await this.ecritures.generer(client, {
          ...commun,
          evenement: dotationDerog > 0 ? 'DOTATION_DEROGATOIRE' : 'REPRISE_DEROGATOIRE',
          montants: { MOUVEMENT_DEROGATOIRE: ((dotationDerog || repriseDerog) / 100).toFixed(2) },
        });
        if (e) nb += 1;
      }
    }
    return nb;
  }
}

/**
 * Dotation par unités d'œuvre : unités relevées depuis la dernière dotation du plan (ou depuis le
 * début du plan) jusqu'à la fin de la période, au taux du plan.
 */
async function dotationParUnites(
  client: PoolClient,
  p: {
    bienId: string;
    dateDebutPlan: string;
    amortissable: number;
    cumulInitial: number;
    unitesTotales: number;
    repris: boolean;
    derniereFin: string | null;
    jusqua: string;
    restant: number;
    decimales: number;
    mode: ModeArrondi;
  },
): Promise<number> {
  if (p.unitesTotales <= 0) return 0;
  const veille = new Date(Date.parse(`${p.dateDebutPlan}T00:00:00Z`) - 24 * 3600 * 1000)
    .toISOString()
    .slice(0, 10);
  const depuis = p.derniereFin && p.derniereFin > veille ? p.derniereFin : veille;
  const r = await client.query<{ avant_plan: string; avant_periode: string; periode: string }>(
    `SELECT coalesce(sum(unites) FILTER (WHERE date_releve < $2::date), 0)::text AS avant_plan,
            coalesce(sum(unites) FILTER (WHERE date_releve >= $2::date AND date_releve <= $3::date), 0)::text
              AS avant_periode,
            coalesce(sum(unites) FILTER (WHERE date_releve > $3::date AND date_releve <= $4::date
                                          AND date_releve >= $2::date), 0)::text AS periode
     FROM comptabilite.releve_unite_oeuvre WHERE bien_id = $1`,
    [p.bienId, p.dateDebutPlan, depuis, p.jusqua],
  );
  const l = r.rows[0]!;
  return dotationUnitesOeuvre({
    aAmortirDepuisDebutPlan: p.amortissable - p.cumulInitial,
    unitesRestantesDebutPlan: unitesRestantesDebutPlan({
      unitesTotales: p.unitesTotales,
      repris: p.repris,
      amortissable: p.amortissable,
      cumulInitial: p.cumulInitial,
      unitesAvantPlan: Number(l.avant_plan),
    }),
    unitesAvantPeriode: Number(l.avant_periode),
    unitesPeriode: Number(l.periode),
    resteAAmortir: p.restant,
    decimales: p.decimales,
    mode: p.mode,
  });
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
