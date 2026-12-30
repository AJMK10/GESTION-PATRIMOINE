import { Inject, Injectable } from '@nestjs/common';
import type { TableauDeBord } from '@sigp/contracts';
import type { PoolClient } from 'pg';

import { BaseDeDonnees } from '../base-de-donnees.service.js';
import { lireLogoEntite, type LogoOrganisation } from '../documents/logo-organisation.js';
import { colonne, documentPdf, nombreFr, type DocumentExport } from '../exports/mise-en-forme.js';

/** GLOBAL : tous les indicateurs, que l'accueil simplifié regroupe et ordonne selon le profil. */
export type ProfilTableau = 'GLOBAL' | 'PATRIMOINE' | 'DIRECTION' | 'FINANCES' | 'MAINTENANCE';

export type FiltresTableau = {
  profil: ProfilTableau;
  siteIds?: string[];
  du?: string;
  au?: string;
};

export type SegmentRepartition = {
  code: string;
  libelle: string;
  valeur: string;
  nombre: string;
};

export type PointEvolution = {
  exercice: string;
  valeurBrute: string;
  vnc: string;
};

export type TableauDeBordEnrichi = TableauDeBord & {
  profil: ProfilTableau;
  donneesAu: string;
  repartitions?: {
    parFamille: SegmentRepartition[];
    parSite: SegmentRepartition[];
  };
  evolution?: PointEvolution[];
  /** Profil GLOBAL seulement. */
  recents?: { biens: BienRecent[]; mouvements: MouvementRecent[] };
};

type BienRecent = { id: string; codeBien: string; libelle: string; creeLe: string };
type MouvementRecent = {
  id: string;
  typePiece: string;
  statut: string;
  creeLe: string;
  bienId: string;
  bien: string;
  nbBiens: number;
  /** Nouveau responsable ou nouveau lieu. */
  destination: string | null;
};

type LigneCore = {
  nb_biens_actifs: string;
  nb_en_service: string;
  nb_en_stock: string;
  nb_manquants: string;
  valeur_brute: string;
  vnc: string;
  taux_vetuste: string | null;
};

type LigneOps = {
  nb_taches: string;
  nb_taches_retard: string;
  nb_pieces_attente: string;
  nb_sans_detenteur: string;
  nb_sans_etiquette: string;
  nb_en_transit: string;
  nb_transit_retard: string;
  nb_ecarts: string;
  valeur_ecarts: string;
  campagne_code: string | null;
  campagne_libelle: string | null;
  pct_avancement: string | null;
  nb_iec_ouvertes: string;
  nb_lots_echec: string;
  dotations_periode: string;
  acquisitions_exercice: string;
  sorties_exercice: string;
};

/** Agrégats tableau de bord (US-100). */
@Injectable()
export class TableauDeBordService {
  constructor(@Inject(BaseDeDonnees) private readonly base: BaseDeDonnees) {}

  async lire(entiteIds: string[], filtres: FiltresTableau): Promise<TableauDeBordEnrichi> {
    return this.base.avecEntites(entiteIds, async (client) => {
      const siteIds = filtres.siteIds?.length ? filtres.siteIds : undefined;
      const annee = (filtres.au ?? filtres.du ?? new Date().toISOString().slice(0, 10)).slice(0, 4);
      const du = filtres.du ?? `${annee}-01-01`;
      const au = filtres.au ?? `${annee}-12-31`;

      const [core, ops, familles, sites, evolution, renouveler, maint, recents] = await Promise.all([
        this.indicateursCore(client, siteIds),
        this.indicateursOperationnels(client, siteIds, du, au, annee),
        this.repartitionFamille(client, siteIds),
        this.repartitionSite(client, siteIds),
        this.evolutionCinqAns(client, siteIds),
        this.biensARenouveler(client, siteIds),
        this.indicateursMaintenance(client),
        filtres.profil === 'GLOBAL' ? this.recents(client, siteIds) : undefined,
      ]);

      const ind = (
        code: string,
        libelle: string,
        valeur: string,
        extras: { unite?: string; lien?: string } = {},
      ) => ({
        code,
        libelle,
        valeur,
        ...(extras.unite ? { unite: extras.unite } : {}),
        ...(extras.lien ? { lien: extras.lien } : {}),
      });

      const indicateurs = [
        ind('NB_BIENS_ACTIFS', 'Biens actifs', core.nb_biens_actifs, { lien: 'sigp://biens' }),
        ind('NB_EN_SERVICE', 'Biens en service', core.nb_en_service, {
          lien: 'sigp://biens?statut=EN_SERVICE',
        }),
        ind('NB_EN_STOCK', 'Biens en stock', core.nb_en_stock, { lien: 'sigp://biens?statut=EN_STOCK' }),
        ind('NB_MANQUANTS', 'Biens manquants', core.nb_manquants, {
          lien: 'sigp://biens?statut=MANQUANT',
        }),
        ind('VALEUR_BRUTE', 'Valeur brute', core.valeur_brute, { unite: 'XOF' }),
        ind('VNC', 'Valeur nette comptable', core.vnc, { unite: 'XOF' }),
        ind(
          'TAUX_VETUSTE',
          'Taux de vétusté',
          core.taux_vetuste == null ? '0' : (Number(core.taux_vetuste) * 100).toFixed(1),
          { unite: '%' },
        ),
        ind('NB_TACHES', 'Tâches à traiter', ops.nb_taches, { lien: 'sigp://taches' }),
        ind('NB_TACHES_RETARD', 'Tâches en retard', ops.nb_taches_retard, { lien: 'sigp://taches' }),
        ind('NB_PIECES_ATTENTE', 'Pièces en attente', ops.nb_pieces_attente, {
          lien: 'sigp://pieces-entree',
        }),
        ind('NB_SANS_DETENTEUR', 'Biens sans détenteur', ops.nb_sans_detenteur, {
          lien: 'sigp://biens?filtre=sans-detenteur',
        }),
        ind('NB_SANS_ETIQUETTE', 'Biens sans étiquette', ops.nb_sans_etiquette, {
          lien: 'sigp://etiquetage',
        }),
        ind('NB_EN_TRANSIT', 'Biens en transit', ops.nb_en_transit, {
          lien: 'sigp://biens?statut=EN_TRANSIT',
        }),
        ind('NB_TRANSIT_RETARD', 'Transit > 7 jours', ops.nb_transit_retard, {
          lien: 'sigp://biens?statut=EN_TRANSIT',
        }),
        ind('NB_ECARTS', 'Écarts d’inventaire', ops.nb_ecarts, { lien: 'sigp://campagnes' }),
        ind('VALEUR_ECARTS', 'Valeur des écarts', ops.valeur_ecarts, {
          unite: 'XOF',
          lien: 'sigp://campagnes',
        }),
        ind(
          'INV_AVANCEMENT',
          ops.campagne_libelle ? `Inventaire · ${ops.campagne_code ?? ''}` : 'Avancement inventaire',
          ops.pct_avancement ?? '0',
          { unite: '%', lien: 'sigp://campagnes' },
        ),
        ind('NB_RENOUVELER', 'Biens à renouveler', renouveler.nombre, { lien: 'sigp://biens' }),
        ind('VALEUR_RENOUVELER', 'Valeur à renouveler', renouveler.valeur, { unite: 'XOF' }),
        ind('DOTATIONS_PERIODE', 'Dotations de la période', ops.dotations_periode, {
          unite: 'XOF',
          lien: 'sigp://ecritures',
        }),
        ind('ACQUISITIONS_EXERCICE', 'Acquisitions de l’exercice', ops.acquisitions_exercice, {
          unite: 'XOF',
          lien: 'sigp://pieces-entree',
        }),
        ind('SORTIES_EXERCICE', 'Sorties de l’exercice', ops.sorties_exercice, {
          unite: 'XOF',
          lien: 'sigp://dossiers-sortie',
        }),
        ind('NB_IEC_OUVERTES', 'IEC non mises en service', ops.nb_iec_ouvertes, {
          lien: 'sigp://iec',
        }),
        ind('NB_LOTS_ECHEC', 'Lots export en échec', ops.nb_lots_echec, {
          lien: 'sigp://ecritures',
        }),
        ind('NB_OT_OUVERTS', 'OT ouverts', maint.nb_ot_ouverts, { lien: 'sigp://ordres-travail' }),
        ind('NB_OT_RETARD', 'OT en retard SLA', maint.nb_ot_retard, { lien: 'sigp://ordres-travail' }),
        ind('COUT_OT_PERIODE', 'Coûts OT période', maint.cout_ot, {
          unite: 'XOF',
          lien: 'sigp://ordres-travail',
        }),
        ind('PCT_PM_OK', 'Conformité PM (plans actifs)', maint.pct_pm, { unite: '%' }),
        ind('NB_CONFORMITE_RETARD', 'Contrôles conformité en retard', maint.nb_conf_retard, {
          lien: 'sigp://conformite',
        }),
        ind('NB_EN_MAINTENANCE', 'Biens en maintenance', maint.nb_en_maintenance, {
          lien: 'sigp://biens?statut=EN_MAINTENANCE',
        }),
      ];

      return {
        profil: filtres.profil,
        genereLe: new Date().toISOString(),
        donneesAu: new Date().toISOString(),
        entiteIds: [...entiteIds],
        indicateurs: filtrerParProfil(indicateurs, filtres.profil),
        alertes: this.construireAlertes(ops, core, maint),
        repartitions: { parFamille: familles, parSite: sites },
        evolution,
        ...(recents ? { recents } : {}),
      };
    });
  }

  private async recents(
    client: PoolClient,
    siteIds?: string[],
  ): Promise<NonNullable<TableauDeBordEnrichi['recents']>> {
    const params = siteIds?.length ? [siteIds] : [];
    const site = siteIds?.length ? 'AND b.site_id = ANY($1::uuid[])' : '';
    const biens = await client.query<BienRecent>(
      `SELECT b.id, b.code_bien AS "codeBien", b.libelle, b.cree_le AS "creeLe"
       FROM patrimoine.bien b
       WHERE b.entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])
         AND b.statut <> 'SORTI' ${site}
       ORDER BY b.cree_le DESC LIMIT 5`,
      params,
    );
    const mouvements = await client.query<MouvementRecent>(
      `SELECT p.id, p.type_piece AS "typePiece", p.statut, p.cree_le AS "creeLe",
              b.id AS "bienId", b.libelle AS bien,
              (SELECT count(*)::int FROM mouvement.ligne_mouvement n WHERE n.piece_id = p.id) AS "nbBiens",
              CASE p.type_piece
                WHEN 'PV_PRISE_EN_CHARGE' THEN
                  coalesce(trim(a.prenoms || ' ' || a.nom), s.libelle, l.libelle)
                WHEN 'BORDEREAU_TRANSFERT' THEN l.libelle
              END AS destination
       FROM mouvement.piece_mouvement p
       JOIN LATERAL (
         SELECT bien_id FROM mouvement.ligne_mouvement WHERE piece_id = p.id ORDER BY rang LIMIT 1
       ) lm ON true
       JOIN patrimoine.bien b ON b.id = lm.bien_id
       LEFT JOIN referentiel.agent a ON a.id = p.detenteur_agent_id
       LEFT JOIN referentiel.structure s ON s.id = p.detenteur_structure_id
       LEFT JOIN referentiel.localisation l ON l.id = p.localisation_destination_id
       WHERE p.entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])
         AND p.statut NOT IN ('BROUILLON', 'ANNULE') ${site}
       ORDER BY p.cree_le DESC LIMIT 5`,
      params,
    );
    return { biens: biens.rows, mouvements: mouvements.rows };
  }

  private async indicateursMaintenance(client: PoolClient): Promise<{
    nb_ot_ouverts: string;
    nb_ot_retard: string;
    cout_ot: string;
    pct_pm: string;
    nb_conf_retard: string;
    nb_en_maintenance: string;
  }> {
    try {
      const r = await client.query<{
        nb_ot_ouverts: string;
        nb_ot_retard: string;
        cout_ot: string;
        pct_pm: string;
        nb_conf_retard: string;
        nb_en_maintenance: string;
      }>(
        `SELECT
           (SELECT count(*)::text FROM maintenance.ordre_travail
             WHERE statut IN ('BROUILLON','SOUMIS','VALIDE','EN_COURS')) AS nb_ot_ouverts,
           (SELECT count(*)::text FROM maintenance.ordre_travail
             WHERE statut IN ('VALIDE','EN_COURS')
               AND date_limite_sla IS NOT NULL AND date_limite_sla < now()) AS nb_ot_retard,
           (SELECT coalesce(sum(cout_main_oeuvre + cout_pieces + cout_externe),0)::text
              FROM maintenance.ordre_travail
             WHERE statut = 'CLOTURE'
               AND modifie_le >= date_trunc('month', now())) AS cout_ot,
           (SELECT CASE WHEN count(*) FILTER (WHERE actif) = 0 THEN '100'
                        ELSE round(100.0 * count(*) FILTER (
                               WHERE actif AND (prochaine_echeance IS NULL OR prochaine_echeance >= CURRENT_DATE)
                             ) / nullif(count(*) FILTER (WHERE actif), 0), 1)::text
                   END
              FROM maintenance.plan_maintenance) AS pct_pm,
           (SELECT count(*)::text FROM maintenance.exigence_conformite
             WHERE actif AND prochaine_echeance < CURRENT_DATE) AS nb_conf_retard,
           (SELECT count(*)::text FROM patrimoine.bien WHERE statut = 'EN_MAINTENANCE') AS nb_en_maintenance`,
      );
      return (
        r.rows[0] ?? {
          nb_ot_ouverts: '0',
          nb_ot_retard: '0',
          cout_ot: '0',
          pct_pm: '100',
          nb_conf_retard: '0',
          nb_en_maintenance: '0',
        }
      );
    } catch {
      return {
        nb_ot_ouverts: '0',
        nb_ot_retard: '0',
        cout_ot: '0',
        pct_pm: '100',
        nb_conf_retard: '0',
        nb_en_maintenance: '0',
      };
    }
  }

  /** PDF du tableau de bord : indicateurs, alertes, répartitions, avec le logo de l'organisation. */
  async exporterPdf(entiteIds: string[], filtres: FiltresTableau): Promise<Buffer> {
    const tableau = await this.lire(entiteIds, filtres);
    const identite = await this.base.avecEntites(entiteIds, async (client) => {
      const r = await client.query<{ raison_sociale: string }>(
        `SELECT raison_sociale FROM referentiel.entite WHERE id = ANY($1::uuid[]) ORDER BY raison_sociale`,
        [entiteIds],
      );
      const noms = r.rows.map((x) => x.raison_sociale);
      return {
        organisation:
          noms.length <= 2
            ? noms.join(' et ')
            : `${noms.slice(0, 2).join(', ')} et ${noms.length - 2} autre(s)`,
        logo: entiteIds.length === 1 ? await lireLogoEntite(client, entiteIds[0]!) : null,
      };
    });
    return documentPdf(documentTableauDeBord(tableau, identite.organisation, identite.logo));
  }

  private async indicateursCore(client: PoolClient, siteIds?: string[]): Promise<LigneCore> {
    // Via reporting.v_registre_biens : cumul des amortissements calculé en direct (V065).
    const params: unknown[] = [];
    const site = siteIds?.length
      ? (() => {
          params.push(siteIds);
          return `AND b.site_id = ANY($${params.length}::uuid[])`;
        })()
      : '';
    const r = await client.query<LigneCore>(
      `SELECT count(*) FILTER (WHERE v.statut <> 'SORTI')::text AS nb_biens_actifs,
              count(*) FILTER (WHERE v.statut = 'EN_SERVICE')::text AS nb_en_service,
              count(*) FILTER (WHERE v.statut = 'EN_STOCK')::text AS nb_en_stock,
              count(*) FILTER (WHERE v.statut = 'MANQUANT')::text AS nb_manquants,
              coalesce(sum(v.valeur_origine) FILTER (WHERE v.statut <> 'SORTI'), 0)::text AS valeur_brute,
              coalesce(sum(v.vnc) FILTER (WHERE v.statut <> 'SORTI'), 0)::text AS vnc,
              CASE WHEN sum(v.valeur_origine) FILTER (WHERE v.statut <> 'SORTI') > 0
                   THEN round(
                     sum(v.cumul_amortissements) FILTER (WHERE v.statut <> 'SORTI')
                     / sum(v.valeur_origine) FILTER (WHERE v.statut <> 'SORTI'), 4
                   )::text
              END AS taux_vetuste
       FROM reporting.v_registre_biens v
       JOIN patrimoine.bien b ON b.id = v.bien_id
       WHERE true
         ${site}`,
      params,
    );
    return (
      r.rows[0] ?? {
        nb_biens_actifs: '0',
        nb_en_service: '0',
        nb_en_stock: '0',
        nb_manquants: '0',
        valeur_brute: '0',
        vnc: '0',
        taux_vetuste: null,
      }
    );
  }

  private async indicateursOperationnels(
    client: PoolClient,
    siteIds: string[] | undefined,
    du: string,
    au: string,
    annee: string,
  ): Promise<LigneOps> {
    const paramsSite: unknown[] = siteIds?.length ? [siteIds] : [];
    const siteBien = siteIds?.length ? `AND b.site_id = ANY($1::uuid[])` : '';

    const taches = await client.query<{ n: string; retard: string }>(
      `SELECT count(*) FILTER (WHERE statut = 'A_TRAITER')::text AS n,
              count(*) FILTER (WHERE statut = 'A_TRAITER' AND echeance IS NOT NULL AND echeance < now())::text AS retard
       FROM workflow.tache
       WHERE entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])`,
    );

    const pieces = await client.query<{ n: string }>(
      `SELECT count(*)::text AS n
       FROM acquisition.piece_entree
       WHERE entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])
         AND statut IN ('BROUILLON', 'SOUMISE', 'EN_VALIDATION')`,
    );

    const biensOps = await client.query<{
      sans_detenteur: string;
      sans_etiquette: string;
      en_transit: string;
      transit_retard: string;
    }>(
      `SELECT count(*) FILTER (
                WHERE b.statut = 'EN_SERVICE' AND b.detenteur_agent_id IS NULL AND b.detenteur_structure_id IS NULL
              )::text AS sans_detenteur,
              count(*) FILTER (
                WHERE b.statut <> 'SORTI' AND b.statut_etiquetage IN ('NON_IMPRIMEE', 'IMPRIMEE')
              )::text AS sans_etiquette,
              count(*) FILTER (WHERE b.statut = 'EN_TRANSIT')::text AS en_transit,
              count(*) FILTER (
                WHERE b.statut = 'EN_TRANSIT' AND coalesce(b.modifie_le, b.cree_le) < now() - interval '7 days'
              )::text AS transit_retard
       FROM patrimoine.bien b
       WHERE b.entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])
         ${siteBien}`,
      paramsSite,
    );

    const campagne = await client.query<{
      code: string;
      libelle: string;
      pct: string | null;
    }>(
      `SELECT c.code, c.libelle,
              CASE WHEN coalesce(z.total, 0) = 0 THEN NULL
                   ELSE round(100.0 * coalesce(z.faites, 0) / z.total, 1)::text END AS pct
       FROM inventaire.campagne c
       LEFT JOIN LATERAL (
         SELECT count(*) FILTER (WHERE statut <> 'RETIREE')::int AS total,
                count(*) FILTER (WHERE statut IN ('COMPTEE', 'VALIDEE'))::int AS faites
         FROM inventaire.zone WHERE campagne_id = c.id
       ) z ON true
       WHERE c.entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])
         AND c.statut IN ('PREPARATION', 'OUVERTURE_EN_COURS', 'OUVERTE', 'EN_COURS', 'COMPTAGE_TERMINE', 'RAPPROCHEMENT')
       ORDER BY c.cree_le DESC
       LIMIT 1`,
    );

    let nbEcarts = '0';
    let valeurEcarts = '0';
    try {
      const ecarts = await client.query<{ n: string; valeur: string }>(
        `SELECT count(*)::text AS n,
                coalesce(sum(coalesce(valeur_reference, 0)), 0)::text AS valeur
         FROM reporting.v_ecarts_inventaire
         WHERE decision IS NULL OR decision = '' OR statut NOT IN ('CLOTURE', 'TRAITE', 'VALIDE')`,
      );
      nbEcarts = ecarts.rows[0]?.n ?? '0';
      valeurEcarts = ecarts.rows[0]?.valeur ?? '0';
    } catch {
      /* schéma écarts variable selon migrations */
    }

    let nbIec = '0';
    try {
      const iec = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n
         FROM patrimoine.immobilisation_en_cours
         WHERE entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])
           AND statut NOT IN ('CLOTUREE', 'ANNULEE', 'MISE_EN_SERVICE', 'SOLDEE')`,
      );
      nbIec = iec.rows[0]?.n ?? '0';
    } catch {
      /* ignore */
    }

    let nbLots = '0';
    try {
      const lots = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n
         FROM comptabilite.lot_export
         WHERE entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])
           AND statut IN ('ECHEC', 'ERREUR', 'REJETE')`,
      );
      nbLots = lots.rows[0]?.n ?? '0';
    } catch {
      /* ignore */
    }

    let dotations = '0';
    let acquisitions = '0';
    let sorties = '0';
    try {
      const fin = await client.query<{ dotations: string }>(
        `SELECT coalesce(sum(total_dotations), 0)::text AS dotations
         FROM reporting.v_dotations_periode
         WHERE extract(year from periode_debut)::text = $1
            OR extract(year from periode_fin)::text = $1`,
        [annee],
      );
      dotations = fin.rows[0]?.dotations ?? '0';
    } catch {
      /* ignore */
    }
    try {
      const acq = await client.query<{ n: string }>(
        `SELECT coalesce(sum(valeur_origine), 0)::text AS n
         FROM reporting.v_acquisitions
         WHERE date_acquisition BETWEEN $1::date AND $2::date`,
        [du, au],
      );
      acquisitions = acq.rows[0]?.n ?? '0';
    } catch {
      /* ignore */
    }
    try {
      const sor = await client.query<{ n: string }>(
        `SELECT coalesce(sum(coalesce(valeur_comptable, 0)), 0)::text AS n
         FROM reporting.v_sorties
         WHERE date_sortie BETWEEN $1::date AND $2::date`,
        [du, au],
      );
      sorties = sor.rows[0]?.n ?? '0';
    } catch {
      /* ignore */
    }

    const camp = campagne.rows[0];
    const b = biensOps.rows[0] ?? {
      sans_detenteur: '0',
      sans_etiquette: '0',
      en_transit: '0',
      transit_retard: '0',
    };

    return {
      nb_taches: taches.rows[0]?.n ?? '0',
      nb_taches_retard: taches.rows[0]?.retard ?? '0',
      nb_pieces_attente: pieces.rows[0]?.n ?? '0',
      nb_sans_detenteur: b.sans_detenteur,
      nb_sans_etiquette: b.sans_etiquette,
      nb_en_transit: b.en_transit,
      nb_transit_retard: b.transit_retard,
      nb_ecarts: nbEcarts,
      valeur_ecarts: valeurEcarts,
      campagne_code: camp?.code ?? null,
      campagne_libelle: camp?.libelle ?? null,
      pct_avancement: camp?.pct ?? null,
      nb_iec_ouvertes: nbIec,
      nb_lots_echec: nbLots,
      dotations_periode: dotations,
      acquisitions_exercice: acquisitions,
      sorties_exercice: sorties,
    };
  }

  private async repartitionFamille(client: PoolClient, siteIds?: string[]): Promise<SegmentRepartition[]> {
    const params: unknown[] = [];
    const site = siteIds?.length
      ? (() => {
          params.push(siteIds);
          return `AND b.site_id = ANY($${params.length}::uuid[])`;
        })()
      : '';
    const r = await client.query<SegmentRepartition>(
      `SELECT c.code, c.libelle,
              coalesce(sum(b.valeur_origine), 0)::text AS valeur,
              count(*)::text AS nombre
       FROM patrimoine.bien b
       JOIN referentiel.categorie c ON c.id = b.categorie_id
       WHERE b.entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])
         AND b.statut <> 'SORTI'
         ${site}
       GROUP BY c.code, c.libelle
       ORDER BY sum(b.valeur_origine) DESC
       LIMIT 8`,
      params,
    );
    return r.rows;
  }

  private async repartitionSite(client: PoolClient, siteIds?: string[]): Promise<SegmentRepartition[]> {
    const params: unknown[] = [];
    const site = siteIds?.length
      ? (() => {
          params.push(siteIds);
          return `AND b.site_id = ANY($${params.length}::uuid[])`;
        })()
      : '';
    const r = await client.query<SegmentRepartition>(
      `SELECT coalesce(l.code, 'SANS_SITE') AS code,
              coalesce(l.libelle, 'Sans site') AS libelle,
              coalesce(sum(b.valeur_origine), 0)::text AS valeur,
              count(*)::text AS nombre
       FROM patrimoine.bien b
       LEFT JOIN referentiel.localisation l ON l.id = b.site_id
       WHERE b.entite_id = ANY (string_to_array(current_setting('sigp.entites', true), ',')::uuid[])
         AND b.statut <> 'SORTI'
         ${site}
       GROUP BY 1, 2
       ORDER BY sum(b.valeur_origine) DESC
       LIMIT 8`,
      params,
    );
    return r.rows;
  }

  private async evolutionCinqAns(client: PoolClient, siteIds?: string[]): Promise<PointEvolution[]> {
    const annee = new Date().getFullYear();
    const points: PointEvolution[] = [];
    for (let y = annee - 4; y <= annee; y++) {
      const params: unknown[] = [y];
      const site = siteIds?.length
        ? (() => {
            params.push(siteIds);
            return `AND b.site_id = ANY($${params.length}::uuid[])`;
          })()
        : '';
      const r = await client.query<{ valeur_brute: string; vnc: string }>(
        `SELECT coalesce(sum(v.valeur_origine), 0)::text AS valeur_brute,
                coalesce(sum(v.vnc), 0)::text AS vnc
         FROM reporting.v_registre_biens v
         JOIN patrimoine.bien b ON b.id = v.bien_id
         WHERE v.statut <> 'SORTI'
           AND extract(year from v.date_acquisition) <= $1
           ${site}`,
        params,
      );
      points.push({
        exercice: String(y),
        valeurBrute: r.rows[0]?.valeur_brute ?? '0',
        vnc: r.rows[0]?.vnc ?? '0',
      });
    }
    return points;
  }

  private async biensARenouveler(
    client: PoolClient,
    siteIds?: string[],
  ): Promise<{ nombre: string; valeur: string }> {
    try {
      const params: unknown[] = [];
      const site = siteIds?.length
        ? (() => {
            params.push(siteIds);
            return `AND b.site_id = ANY($${params.length}::uuid[])`;
          })()
        : '';
      const r = await client.query<{ n: string; v: string }>(
        `SELECT count(*)::text AS n, coalesce(sum(b.valeur_origine), 0)::text AS v
         FROM reporting.v_biens_totalement_amortis v
         JOIN patrimoine.bien b ON b.id = v.bien_id
         WHERE true ${site}`,
        params,
      );
      return { nombre: r.rows[0]?.n ?? '0', valeur: r.rows[0]?.v ?? '0' };
    } catch {
      return { nombre: '0', valeur: '0' };
    }
  }

  private construireAlertes(
    ops: LigneOps,
    core: LigneCore,
    maint?: {
      nb_ot_retard: string;
      nb_conf_retard: string;
      nb_en_maintenance: string;
    },
  ): NonNullable<TableauDeBord['alertes']> {
    const alertes: NonNullable<TableauDeBord['alertes']> = [];
    const push = (code: string, message: string, nombre: number, lien: string) => {
      if (nombre > 0) alertes.push({ code, message, nombre, lien });
    };
    push('TACHES_RETARD', 'Tâches en retard à traiter', Number(ops.nb_taches_retard), 'sigp://taches');
    push(
      'SANS_DETENTEUR',
      'Biens utilisés sans responsable',
      Number(ops.nb_sans_detenteur),
      'sigp://biens?filtre=sans-detenteur',
    );
    push(
      'SANS_ETIQUETTE',
      'Biens non étiquetés / non confirmés',
      Number(ops.nb_sans_etiquette),
      'sigp://etiquetage',
    );
    push(
      'TRANSIT_RETARD',
      'Biens en transit depuis plus de 7 jours',
      Number(ops.nb_transit_retard),
      'sigp://biens?statut=EN_TRANSIT',
    );
    push('ECARTS', 'Écarts d’inventaire ouverts', Number(ops.nb_ecarts), 'sigp://campagnes');
    push('MANQUANTS', 'Biens manquants', Number(core.nb_manquants), 'sigp://biens?statut=MANQUANT');
    push('IEC', 'Immobilisations en cours non soldées', Number(ops.nb_iec_ouvertes), 'sigp://iec');
    push('EXPORT_ECHEC', 'Lots d’export ERP en échec', Number(ops.nb_lots_echec), 'sigp://ecritures');
    if (maint) {
      push('OT_RETARD', 'OT en retard SLA', Number(maint.nb_ot_retard), 'sigp://ordres-travail');
      push(
        'CONFORMITE_RETARD',
        'Exigences conformité en retard',
        Number(maint.nb_conf_retard),
        'sigp://conformite',
      );
      push(
        'EN_MAINTENANCE',
        'Biens actuellement en maintenance',
        Number(maint.nb_en_maintenance),
        'sigp://biens?statut=EN_MAINTENANCE',
      );
    }
    return alertes;
  }
}

const CODES_PATRIMOINE = new Set([
  'NB_BIENS_ACTIFS',
  'NB_EN_SERVICE',
  'NB_EN_STOCK',
  'NB_MANQUANTS',
  'VALEUR_BRUTE',
  'VNC',
  'NB_TACHES',
  'NB_TACHES_RETARD',
  'NB_PIECES_ATTENTE',
  'NB_SANS_DETENTEUR',
  'NB_SANS_ETIQUETTE',
  'NB_EN_TRANSIT',
  'NB_TRANSIT_RETARD',
  'NB_ECARTS',
  'VALEUR_ECARTS',
  'INV_AVANCEMENT',
]);

const CODES_DIRECTION = new Set([
  'NB_BIENS_ACTIFS',
  'VALEUR_BRUTE',
  'VNC',
  'TAUX_VETUSTE',
  'NB_RENOUVELER',
  'VALEUR_RENOUVELER',
  'NB_MANQUANTS',
  'INV_AVANCEMENT',
]);

const CODES_FINANCES = new Set([
  'VALEUR_BRUTE',
  'VNC',
  'TAUX_VETUSTE',
  'DOTATIONS_PERIODE',
  'ACQUISITIONS_EXERCICE',
  'SORTIES_EXERCICE',
  'NB_IEC_OUVERTES',
  'NB_LOTS_ECHEC',
  'NB_RENOUVELER',
  'VALEUR_RENOUVELER',
]);

const CODES_MAINTENANCE = new Set([
  'NB_OT_OUVERTS',
  'NB_OT_RETARD',
  'COUT_OT_PERIODE',
  'PCT_PM_OK',
  'NB_CONFORMITE_RETARD',
  'NB_EN_MAINTENANCE',
  'NB_TACHES',
  'NB_TACHES_RETARD',
]);

function filtrerParProfil<T extends { code: string }>(indicateurs: T[], profil: ProfilTableau): T[] {
  if (profil === 'GLOBAL') return indicateurs;
  const set =
    profil === 'DIRECTION'
      ? CODES_DIRECTION
      : profil === 'FINANCES'
        ? CODES_FINANCES
        : profil === 'MAINTENANCE'
          ? CODES_MAINTENANCE
          : CODES_PATRIMOINE;
  return indicateurs.filter((i) => set.has(i.code));
}

const LIBELLES_PROFIL: Record<ProfilTableau, string> = {
  GLOBAL: 'vue d’ensemble',
  PATRIMOINE: 'patrimoine',
  DIRECTION: 'direction',
  FINANCES: 'finances',
  MAINTENANCE: 'maintenance',
};

function valeurIndicateur(valeur: string, unite?: string): string {
  const n = Number(valeur);
  if (!Number.isFinite(n) || valeur.trim() === '') return `${valeur}${unite ? ` ${unite}` : ''}`;
  if (unite === '%') return `${nombreFr(n, Number.isInteger(n) ? 0 : 1)} %`;
  if (unite === 'XOF' || unite === 'XAF') return `${nombreFr(n, 0)} FCFA`;
  return `${nombreFr(n, Number.isInteger(n) ? 0 : 2)}${unite ? ` ${unite}` : ''}`;
}

function documentTableauDeBord(
  tableau: TableauDeBordEnrichi,
  organisation: string,
  logo: LogoOrganisation | null,
): DocumentExport {
  const sections: DocumentExport['sections'] = [
    {
      titre: 'Indicateurs',
      colonnes: [colonne('indicateur', 'Indicateur'), colonne('valeur', 'Valeur')],
      lignes: tableau.indicateurs.map((i) => [i.libelle, valeurIndicateur(i.valeur, i.unite ?? undefined)]),
    },
    {
      titre: 'Alertes',
      colonnes: [colonne('alerte', 'Alerte'), colonne('nombre', 'Nombre', 'nombre')],
      lignes: (tableau.alertes ?? []).map((a) => [a.message ?? a.code ?? '', String(a.nombre ?? 0)]),
    },
  ];
  const repartition = (titre: string, libelle: string, segments: SegmentRepartition[]) => {
    if (!segments.length) return;
    sections.push({
      titre,
      colonnes: [
        colonne('libelle', libelle),
        colonne('nombre', 'Nombre de biens', 'nombre', { somme: true }),
        colonne('valeur', 'Valeur brute (FCFA)', 'nombre', { somme: true }),
      ],
      lignes: segments.map((s) => [s.libelle, s.nombre, String(Math.round(Number(s.valeur) || 0))]),
    });
  };
  repartition('Répartition par famille', 'Famille', tableau.repartitions?.parFamille ?? []);
  repartition('Répartition par site', 'Site', tableau.repartitions?.parSite ?? []);
  if (tableau.evolution?.length) {
    sections.push({
      titre: 'Évolution par exercice',
      colonnes: [
        colonne('exercice', 'Exercice'),
        colonne('valeur_brute', 'Valeur brute (FCFA)', 'nombre'),
        colonne('vnc', 'Valeur nette comptable (FCFA)', 'nombre'),
      ],
      lignes: tableau.evolution.map((e) => [
        e.exercice,
        String(Math.round(Number(e.valeurBrute) || 0)),
        String(Math.round(Number(e.vnc) || 0)),
      ]),
    });
  }
  const au = /^(\d{4})-(\d{2})-(\d{2})/.exec(tableau.donneesAu);
  return {
    titre: `Tableau de bord — ${LIBELLES_PROFIL[tableau.profil] ?? tableau.profil.toLowerCase()}`,
    sousTitre: `Données au ${au ? `${au[3]}/${au[2]}/${au[1]}` : tableau.donneesAu}`,
    organisation,
    logo,
    sections,
  };
}
