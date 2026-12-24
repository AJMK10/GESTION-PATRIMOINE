import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type {
  DemandeSimulationPlan,
  LigneAmortissement,
  PageLigneAmortissement,
  PlanAmortissement,
  SimulationAmortissement,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { cumulAvantReprise } from './cumul-reprise.js';
import { echeancierDegressif } from './degressif.js';
import { type ConventionProrata, echeancierLineaire } from './lineaire.js';
import { jour } from '../socle/jour.js';

const PLAN_SIMULE = '00000000-0000-0000-0000-000000000099';

/** Plans d'amortissement (US-051 / US-052 T1). */
@Injectable()
export class PlansAmortissementService {
  constructor(@Inject(BaseDeDonnees) private readonly base: BaseDeDonnees) {}

  async listerParBien(entiteId: string, bienId: string): Promise<PlanAmortissement[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query(
        `SELECT p.*, e.devise_tenue
         FROM comptabilite.plan_amortissement p
         JOIN referentiel.entite e ON e.id = p.entite_id
         WHERE p.entite_id = $1 AND p.bien_id = $2
         ORDER BY p.courant DESC, p.type_plan, p.numero_version DESC`,
        [entiteId, bienId],
      );
      return rows.rows.map((r) => mapPlan(r));
    });
  }

  async lire(entiteId: string, id: string): Promise<PlanAmortissement> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT p.*, e.devise_tenue
         FROM comptabilite.plan_amortissement p
         JOIN referentiel.entite e ON e.id = p.entite_id
         WHERE p.entite_id = $1 AND p.id = $2`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Plan introuvable.');
      return mapPlan(r.rows[0]!);
    });
  }

  async listerLignes(
    entiteId: string,
    planId: string,
    page: number,
    taille: number,
  ): Promise<PageLigneAmortissement> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.lire(entiteId, planId);
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM comptabilite.ligne_amortissement WHERE plan_id = $1`,
        [planId],
      );
      return {
        donnees: [],
        page,
        taille,
        total: Number(total.rows[0]!.n),
      };
    });
  }

  /** Création à la 1re mise en service (appelée dans la même transaction). */
  async creerPourMiseEnService(
    client: PoolClient,
    entiteId: string,
    bienId: string,
    dateDebut: string,
    utilisateurId: string,
    /** Bien déjà en service avant son enregistrement : la première dotation ne part que de cette date. */
    reprise?: { premiereDotation: string },
  ): Promise<void> {
    const bien = await client.query<{
      nature: string;
      valeur_origine: string;
      categorie_id: string;
    }>(
      `SELECT nature, valeur_origine::text, categorie_id FROM patrimoine.bien WHERE id = $1 AND entite_id = $2`,
      [bienId, entiteId],
    );
    if (!bien.rows[0] || bien.rows[0]!.nature !== 'IMMOBILISATION') return;

    const existants = await client.query(
      `SELECT 1 FROM comptabilite.plan_amortissement WHERE bien_id = $1 AND courant LIMIT 1`,
      [bienId],
    );
    if (existants.rows[0]) return;

    const paramEntite = await client.query<{
      plans_actifs: string[];
      convention_prorata: string | null;
      convention_prorata_fiscal: string | null;
      mode_arrondi: string | null;
    }>(
      `SELECT plans_actifs, convention_prorata, convention_prorata_fiscal, mode_arrondi
       FROM referentiel.parametre_entite
       WHERE entite_id = $1 AND statut = 'VALIDE' AND date_effet <= $2::date
       ORDER BY date_effet DESC LIMIT 1`,
      [entiteId, dateDebut],
    );
    const pe = paramEntite.rows[0];
    const types = pe?.plans_actifs?.length ? pe.plans_actifs : ['COMPTABLE'];

    const paramCat = await client.query<{ id: string }>(
      `SELECT id FROM referentiel.parametre_comptable_categorie
       WHERE entite_id = $1 AND categorie_id = $2 AND statut = 'VALIDE'
         AND date_effet <= $3::date
       ORDER BY date_effet DESC LIMIT 1`,
      [entiteId, bien.rows[0]!.categorie_id, dateDebut],
    );

    for (const typePlan of types) {
      if (typePlan !== 'COMPTABLE' && typePlan !== 'FISCAL') continue;
      let methode = 'LINEAIRE';
      let duree: number | null = 36;
      let uniteOeuvreId: string | null = null;
      let unitesTotales: string | null = null;
      if (paramCat.rows[0]) {
        const planCat = await client.query<{
          methode: string;
          duree_mois: number | null;
          unite_oeuvre_id: string | null;
          unites_totales: string | null;
        }>(
          `SELECT methode, duree_mois, unite_oeuvre_id, unites_totales::text FROM referentiel.parametre_plan_categorie
           WHERE parametre_categorie_id = $1 AND type_plan = $2`,
          [paramCat.rows[0]!.id, typePlan],
        );
        if (planCat.rows[0]) {
          methode = planCat.rows[0]!.methode;
          duree = planCat.rows[0]!.duree_mois;
          uniteOeuvreId = planCat.rows[0]!.unite_oeuvre_id;
          unitesTotales = planCat.rows[0]!.unites_totales;
        }
      }
      // Unités d'œuvre sans unité ni total (paramétrage antérieur à V084) : repli sur le linéaire.
      if (methode === 'UNITES_OEUVRE' && (!uniteOeuvreId || !unitesTotales)) methode = 'LINEAIRE';
      const convention =
        typePlan === 'FISCAL'
          ? (pe?.convention_prorata_fiscal ?? pe?.convention_prorata)
          : pe?.convention_prorata;
      const arrondi = pe?.mode_arrondi;
      const complete = !!convention && !!arrondi && (methode === 'NON_AMORTISSABLE' || duree != null);
      const conventionEff = convention ?? 'MOIS_ENTIERS';
      const arrondiEff = arrondi ?? 'DEMI_SUPERIEUR';
      const dureeEff = methode === 'NON_AMORTISSABLE' ? null : (duree ?? 36);
      const base = bien.rows[0]!.valeur_origine;
      const dateFin = dureeEff != null ? ajouterMois(dateDebut, dureeEff) : null;

      let coefficient: number | null = null;
      if (methode === 'DEGRESSIF' && dureeEff != null) {
        const c = await client.query<{ coefficient: string }>(
          `SELECT coefficient::text FROM comptabilite.coefficient_degressif
           WHERE entite_id = $1 AND type_plan = $2 AND statut = 'VALIDE'
             AND duree_min_mois <= $3 AND (duree_max_mois IS NULL OR duree_max_mois >= $3)
           ORDER BY date_effet DESC LIMIT 1`,
          [entiteId, typePlan, dureeEff],
        );
        if (c.rows[0]) coefficient = Number(c.rows[0].coefficient);
        else {
          const annees = Math.ceil(dureeEff / 12);
          coefficient = annees <= 3 ? 1.5 : annees <= 5 ? 2 : 2.5;
        }
      }

      const cumulInitial =
        reprise && dureeEff != null
          ? cumulAvantReprise({
              base: Number(base),
              dureeMois: dureeEff,
              methode,
              coefficient,
              dateDebut,
              premiereDotation: reprise.premiereDotation,
              convention: conventionEff as ConventionProrata,
            })
          : 0;

      await client.query(
        `INSERT INTO comptabilite.plan_amortissement
           (id, entite_id, bien_id, type_plan, numero_version, courant, origine,
            methode, duree_mois, coefficient_degressif, base_amortissable, valeur_residuelle, cumul_initial,
            date_debut, date_fin_prevue, convention_prorata, mode_arrondi, statut, cree_par, version,
            unite_oeuvre_id, unites_totales)
         VALUES ($1,$2,$3,$4,1,true,$14,$5,$6,$7,$8::numeric,0,$15::numeric,$9::date,$10::date,$11,$12,'ACTIF',$13,1,
                 $16,$17::numeric)`,
        [
          randomUUID(),
          entiteId,
          bienId,
          typePlan,
          methode,
          dureeEff,
          coefficient,
          base,
          dateDebut,
          dateFin,
          complete || methode === 'NON_AMORTISSABLE' ? conventionEff : conventionEff,
          complete || methode === 'NON_AMORTISSABLE' ? arrondiEff : arrondiEff,
          utilisateurId,
          reprise ? 'REPRISE_INITIALE' : 'MISE_EN_SERVICE',
          cumulInitial.toFixed(2),
          methode === 'UNITES_OEUVRE' ? uniteOeuvreId : null,
          methode === 'UNITES_OEUVRE' ? unitesTotales : null,
        ],
      );
      void complete;
    }
  }

  async annulerPlansMiseEnService(client: PoolClient, bienId: string, utilisateurId: string): Promise<void> {
    await client.query(
      `UPDATE comptabilite.plan_amortissement
       SET statut = 'ARRETE', date_arret = current_date, courant = false,
           modifie_par = $2, modifie_le = now(), version = version + 1
       WHERE bien_id = $1 AND courant AND origine = 'MISE_EN_SERVICE' AND statut = 'ACTIF'`,
      [bienId, utilisateurId],
    );
  }

  /** US-052 : simulation LINEAIRE / DEGRESSIF (coeffs Q-05) ; sans écriture en base. */
  async simuler(entiteId: string, demande: DemandeSimulationPlan): Promise<SimulationAmortissement> {
    return this.base.avecEntites([entiteId], async (client) => {
      let base = Number(demande.parametres?.baseAmortissable ?? 0);
      let duree = demande.parametres?.dureeMois ?? 36;
      let dateDebut = demande.parametres?.dateDebut ?? new Date().toISOString().slice(0, 10);
      let residuelle = Number(demande.parametres?.valeurResiduelle ?? 0);
      let methode = demande.parametres?.methode ?? 'LINEAIRE';
      const typePlan = demande.parametres?.typePlan ?? 'COMPTABLE';
      const bienId = demande.bienId;
      let coeffPlan: number | null = null;
      let convention: ConventionProrata =
        (demande.parametres?.conventionProrata as ConventionProrata | undefined) ?? 'MOIS_ENTIERS';

      if (demande.bienId) {
        const bien = await client.query<{
          valeur_origine: string;
          date_mise_en_service: Date | null;
        }>(
          `SELECT valeur_origine::text, date_mise_en_service FROM patrimoine.bien
           WHERE entite_id = $1 AND id = $2`,
          [entiteId, demande.bienId],
        );
        if (!bien.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable.');
        if (!demande.parametres?.baseAmortissable) base = Number(bien.rows[0]!.valeur_origine);
        if (!demande.parametres?.dateDebut && bien.rows[0]!.date_mise_en_service) {
          dateDebut = bien.rows[0]!.date_mise_en_service.toISOString().slice(0, 10);
        }
        const plan = await client.query<{
          duree_mois: number | null;
          methode: string;
          type_plan: string;
          valeur_residuelle: string;
          coefficient_degressif: string | null;
          base_amortissable: string;
          convention_prorata: ConventionProrata | null;
        }>(
          `SELECT duree_mois, methode, type_plan, valeur_residuelle::text,
                  coefficient_degressif::text, base_amortissable::text, convention_prorata
           FROM comptabilite.plan_amortissement
           WHERE entite_id = $1 AND bien_id = $2 AND courant AND type_plan = $3
           LIMIT 1`,
          [entiteId, demande.bienId, typePlan],
        );
        if (plan.rows[0]) {
          if (!demande.parametres?.dureeMois && plan.rows[0]!.duree_mois != null) {
            duree = plan.rows[0]!.duree_mois;
          }
          if (!demande.parametres?.methode) methode = plan.rows[0]!.methode as typeof methode;
          if (!demande.parametres?.valeurResiduelle) residuelle = Number(plan.rows[0]!.valeur_residuelle);
          if (!demande.parametres?.baseAmortissable) base = Number(plan.rows[0]!.base_amortissable);
          if (plan.rows[0]!.coefficient_degressif) coeffPlan = Number(plan.rows[0]!.coefficient_degressif);
          if (!demande.parametres?.conventionProrata && plan.rows[0]!.convention_prorata) {
            convention = plan.rows[0]!.convention_prorata;
          }
        }
      }

      const hypo = demande.operationHypothetique;
      if (hypo) {
        if (hypo.type === 'REVISION_DUREE' && hypo.nouvelleDureeMois && hypo.nouvelleDureeMois > 0) {
          duree = hypo.nouvelleDureeMois;
          dateDebut = hypo.dateEffet;
        }
        if ((hypo.type === 'REEVALUATION' || hypo.type === 'VALORISATION_BIEN_ANCIEN') && hypo.montant) {
          base = Number(hypo.montant);
          dateDebut = hypo.dateEffet;
        }
        if (hypo.type === 'DEPENSE_ULTERIEURE' && hypo.montant) {
          base += Number(hypo.montant);
          dateDebut = hypo.dateEffet;
        }
      }

      if (methode === 'UNITES_OEUVRE') {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          'Par unités d’œuvre, la dotation suit l’usage réel : saisissez les relevés (km, heures) sur la fiche du bien.',
        );
      }
      if (methode !== 'LINEAIRE' && methode !== 'DEGRESSIF' && methode !== 'NON_AMORTISSABLE') {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Méthodes supportées : LINEAIRE, DEGRESSIF.');
      }
      if (!Number.isFinite(base) || base < 0 || duree < 1) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Paramètres de simulation invalides.');
      }

      const amortissable = Math.max(0, base - residuelle);
      const lignes: LigneAmortissement[] = [];
      let cumul = 0;
      let coeffUtilise: number | undefined;
      if (methode !== 'NON_AMORTISSABLE') {
        const annees = Math.max(1, Math.ceil(duree / 12));
        let coeff = demande.parametres?.coefficientDegressif
          ? Number(demande.parametres.coefficientDegressif)
          : coeffPlan;
        if (!(coeff != null && coeff > 0) && methode === 'DEGRESSIF') {
          const c = await client.query<{ coefficient: string }>(
            `SELECT coefficient::text FROM comptabilite.coefficient_degressif
             WHERE entite_id = $1 AND type_plan = $2 AND statut = 'VALIDE'
               AND duree_min_mois <= $3
               AND (duree_max_mois IS NULL OR duree_max_mois >= $3)
             ORDER BY date_effet DESC LIMIT 1`,
            [entiteId, typePlan, duree],
          );
          coeff = Number(c.rows[0]?.coefficient ?? (annees <= 3 ? 1.5 : annees <= 5 ? 2 : 2.5));
        }
        coeffUtilise = coeff ?? undefined;
        // Lignes arrondies aux décimales de la devise de tenue (0 pour le XOF).
        const dev = await client.query<{ decimales: number }>(
          `SELECT d.decimales FROM referentiel.entite e JOIN referentiel.devise d ON d.code = e.devise_tenue
           WHERE e.id = $1`,
          [entiteId],
        );
        const decimales = dev.rows[0]?.decimales ?? 2;
        if (methode === 'DEGRESSIF') {
          // Exercices civils (cas général OHADA) : annuité fixe par exercice, passage au linéaire.
          for (const m of echeancierDegressif(amortissable, duree, coeff ?? 1, dateDebut, 1, decimales)) {
            cumul = m.cumul;
            lignes.push({
              planId: PLAN_SIMULE,
              dateDebut: m.debut,
              dateFin: m.fin,
              dotation: m.dotation.toFixed(2),
              cumul: m.cumul.toFixed(2),
              vnc: (Math.round((amortissable - m.cumul + residuelle) * 100) / 100).toFixed(2),
              statut: 'PREVISIONNELLE',
              type: 'DOTATION',
              exercice: m.debut.slice(0, 4),
              devise: 'XOF',
            });
          }
        }
        if (methode === 'LINEAIRE') {
          // Prorata selon la convention, valeur résiduelle déduite, bien soldé à la fin du plan.
          for (const m of echeancierLineaire(amortissable, duree, dateDebut, convention, decimales)) {
            cumul = m.cumul;
            lignes.push({
              planId: PLAN_SIMULE,
              dateDebut: m.debut,
              dateFin: m.fin,
              dotation: m.dotation.toFixed(2),
              cumul: m.cumul.toFixed(2),
              vnc: (Math.round((amortissable - m.cumul + residuelle) * 100) / 100).toFixed(2),
              statut: 'PREVISIONNELLE',
              type: 'DOTATION',
              exercice: m.debut.slice(0, 4),
              devise: 'XOF',
            });
          }
        }
      }

      return {
        ...(bienId ? { bienId } : {}),
        parametres: {
          typePlan,
          methode,
          dureeMois: duree,
          baseAmortissable: base.toFixed(2),
          valeurResiduelle: residuelle.toFixed(2),
          dateDebut,
          ...(coeffUtilise != null ? { coefficientDegressif: String(coeffUtilise) } : {}),
          ...(methode === 'LINEAIRE' ? { conventionProrata: convention } : {}),
        },
        devise: 'XOF',
        lignes,
        totalDotations: cumul.toFixed(2),
      };
    });
  }
}

function ajouterMois(dateIso: string, mois: number): string {
  const d = new Date(`${dateIso}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + mois);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function mapPlan(r: Record<string, unknown>): PlanAmortissement {
  const statutDb = String(r['statut']);
  const statutApi =
    statutDb === 'ARRETE'
      ? 'ANNULE'
      : statutDb === 'REMPLACE'
        ? 'CLOS'
        : (statutDb as PlanAmortissement['statut']);
  const base = String(r['base_amortissable'] ?? '0');
  const residuelle = String(r['valeur_residuelle'] ?? '0');
  const cumul = String(r['cumul_initial'] ?? '0');
  // Valeur nette comptable : valeur d'origine − amortissements (la valeur résiduelle reste à l'actif).
  const vnc = (Number(base) - Number(cumul)).toFixed(2);
  return {
    id: String(r['id']),
    entiteId: String(r['entite_id']),
    bienId: String(r['bien_id']),
    typePlan: r['type_plan'] as PlanAmortissement['typePlan'],
    versionPlan: Number(r['numero_version']),
    methode: r['methode'] as PlanAmortissement['methode'],
    dureeMois: Number(r['duree_mois'] ?? 0),
    dateDebut: jour(r['date_debut']),
    baseAmortissable: base,
    valeurResiduelle: residuelle,
    cumulAmortissements: cumul,
    depreciations: '0',
    vnc,
    devise: String(r['devise_tenue'] ?? 'XOF') as PlanAmortissement['devise'],
    statut: statutApi,
    ...(r['convention_prorata']
      ? { conventionProrata: r['convention_prorata'] as PlanAmortissement['conventionProrata'] }
      : {}),
    planPrecedentId: r['plan_precedent_id'] != null ? String(r['plan_precedent_id']) : null,
    motifVersion: r['motif_version'] != null ? String(r['motif_version']) : null,
    version: Number(r['version'] ?? 1),
    ...(r['cree_le'] instanceof Date ? { creeLe: r['cree_le'].toISOString() } : {}),
    ...(r['cree_par'] ? { creePar: String(r['cree_par']) } : {}),
  };
}
