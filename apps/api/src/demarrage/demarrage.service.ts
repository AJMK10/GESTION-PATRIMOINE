import { Inject, Injectable } from '@nestjs/common';
import type { EtatDemarrage, Localisation, Parcours } from '@sigp/contracts';

import { LocalisationsService } from '../referentiel/localisations/localisations.service.js';
import { JournalService, type ContexteTrace } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { NotificationsService } from '../socle/notifications/notifications.service.js';

/** Guide de démarrage d'un nouvel espace. */
@Injectable()
export class DemarrageService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(LocalisationsService) private readonly localisations: LocalisationsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async etat(entiteId: string, utilisateurId: string): Promise<EtatDemarrage> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{
        lieux: number;
        biens: number;
        utilisateurs: number;
        etiquettes: number;
        validation_simple: boolean;
      }>(
        `SELECT
           (SELECT count(*)::int FROM referentiel.localisation
             WHERE entite_id = $1 AND niveau = 'LOCAL' AND statut = 'ACTIF') AS lieux,
           (SELECT count(*)::int FROM patrimoine.bien WHERE entite_id = $1 AND statut <> 'SORTI') AS biens,
           (SELECT count(*)::int FROM identite.utilisateur
             WHERE entite_rattachement_id = $1 AND statut = 'ACTIF') AS utilisateurs,
           (SELECT count(*)::int FROM patrimoine.bien
             WHERE entite_id = $1 AND statut_etiquetage IN ('IMPRIMEE', 'CONFIRMEE')) AS etiquettes,
           (SELECT validation_simple FROM referentiel.entite WHERE id = $1) AS validation_simple`,
        [entiteId],
      );
      const valideurs = await this.notifications.destinatairesPermission(
        client,
        entiteId,
        'piece-mouvement:valider',
        [utilisateurId],
      );
      const l = r.rows[0]!;
      return {
        nbLieux: l.lieux,
        nbBiens: l.biens,
        nbUtilisateurs: l.utilisateurs,
        nbEtiquettes: l.etiquettes,
        nbAutresValideurs: valideurs.length,
        validationSimple: l.validation_simple,
      };
    });
  }

  /** Avancement dans chaque étape du parcours (tutoriel guidé). */
  async parcours(entiteId: string): Promise<Parcours> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<Record<string, number | boolean>>(
        `WITH actifs AS (
           SELECT b.id, b.statut, b.statut_etiquetage, c.type_etiquette,
                  (b.detenteur_agent_id IS NOT NULL OR b.detenteur_structure_id IS NOT NULL) AS a_detenteur
             FROM patrimoine.bien b LEFT JOIN referentiel.categorie c ON c.id = b.categorie_id
            WHERE b.entite_id = $1 AND b.statut NOT IN ('SORTI', 'REFORME')
         )
         SELECT
           (SELECT validation_simple FROM referentiel.entite WHERE id = $1) AS validation_simple,
           (SELECT count(*)::int FROM referentiel.localisation
             WHERE entite_id = $1 AND niveau = 'LOCAL' AND statut = 'ACTIF') AS lieux,
           (SELECT count(*)::int FROM referentiel.structure WHERE entite_id = $1 AND statut = 'ACTIF') AS services,
           (SELECT count(*)::int FROM referentiel.agent WHERE entite_id = $1 AND statut <> 'PARTI') AS agents,
           (SELECT count(*)::int FROM identite.utilisateur
             WHERE entite_rattachement_id = $1 AND statut = 'ACTIF') AS utilisateurs,
           (SELECT count(*)::int FROM actifs) AS biens,
           (SELECT count(*)::int FROM actifs a
             WHERE coalesce(a.type_etiquette, '') <> 'AUCUNE'
               AND NOT EXISTS (
                 SELECT 1 FROM document.document d
                  WHERE d.entite_id = $1 AND d.objet_type = 'BIEN' AND d.objet_id = a.id AND d.supprime_le IS NULL
                    AND EXISTS (SELECT 1 FROM document.version_document v
                                 WHERE v.document_id = d.id AND v.type_mime LIKE 'image/%'))) AS sans_photo,
           (SELECT count(*)::int FROM actifs
             WHERE statut_etiquetage NOT IN ('CONFIRMEE', 'SANS_ETIQUETTE')) AS non_etiquetes,
           (SELECT count(*)::int FROM actifs
             WHERE statut IN ('RECEPTIONNE', 'EN_STOCK', 'EN_SERVICE') AND NOT a_detenteur) AS non_affectes,
           (SELECT count(*)::int FROM actifs WHERE statut = 'EN_SERVICE' AND a_detenteur) AS en_service,
           (SELECT count(*)::int FROM maintenance.ordre_travail WHERE entite_id = $1) AS reparations,
           (SELECT count(*)::int FROM inventaire.campagne
             WHERE entite_id = $1 AND statut IN ('VALIDEE', 'CLOTUREE')) AS inventaires_termines,
           (SELECT count(*)::int FROM inventaire.campagne
             WHERE entite_id = $1 AND statut NOT IN ('VALIDEE', 'CLOTUREE', 'ANNULEE')) AS inventaires_en_cours,
           (SELECT count(*)::int FROM patrimoine.bien
             WHERE entite_id = $1 AND statut IN ('PROPOSE_REFORME', 'REFORME')) AS proposes_reforme,
           (SELECT count(*)::int FROM patrimoine.bien WHERE entite_id = $1 AND statut = 'SORTI') AS sortis,
           (SELECT count(*)::int FROM comptabilite.exercice
             WHERE entite_id = $1 AND statut = 'CLOTURE') AS exercices_clotures`,
        [entiteId],
      );
      const l = r.rows[0]!;
      const n = (cle: string) => Number(l[cle] ?? 0);
      return {
        validationSimple: l['validation_simple'] === true,
        nbLieux: n('lieux'),
        nbServices: n('services'),
        nbAgents: n('agents'),
        nbUtilisateurs: n('utilisateurs'),
        nbBiens: n('biens'),
        nbBiensSansPhoto: n('sans_photo'),
        nbBiensNonEtiquetes: n('non_etiquetes'),
        nbBiensNonAffectes: n('non_affectes'),
        nbBiensEnService: n('en_service'),
        nbReparations: n('reparations'),
        nbInventairesTermines: n('inventaires_termines'),
        nbInventairesEnCours: n('inventaires_en_cours'),
        nbProposesReforme: n('proposes_reforme'),
        nbSortis: n('sortis'),
        nbExercicesClotures: n('exercices_clotures'),
      };
    });
  }

  /** Choisit entre validation simple et contrôlée (V066). Les pièces déjà en attente ne bougent pas. */
  async reglerValidation(
    entiteId: string,
    utilisateurId: string,
    simple: boolean,
    contexte: ContexteTrace,
  ): Promise<EtatDemarrage> {
    await this.base.avecEntites([entiteId], async (client) => {
      const avant = await client.query<{ validation_simple: boolean }>(
        `SELECT validation_simple FROM referentiel.entite WHERE id = $1 FOR UPDATE`,
        [entiteId],
      );
      if (avant.rows[0]?.validation_simple === simple) return;
      await client.query(
        `UPDATE referentiel.entite
         SET validation_simple = $2, modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [entiteId, simple, utilisateurId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'entite',
        entiteId,
        { validationSimple: !simple },
        { validationSimple: simple },
        contexte,
        simple ? 'Passage en validation simple' : 'Passage en validation contrôlée',
      );
    });
    return this.etat(entiteId, utilisateurId);
  }

  /**
   * Crée un lieu (niveau LOCAL) d'un simple nom. Le pays et le site exigés par la hiérarchie
   * (US-011) sont repris s'ils existent, sinon créés au nom de l'organisation.
   */
  async ajouterLieu(
    entiteId: string,
    utilisateurId: string,
    libelle: string,
    contexte: ContexteTrace,
  ): Promise<Localisation> {
    const parentId = await this.siteParDefaut(entiteId, utilisateurId, contexte);
    const code = await this.codeLibre(entiteId, 'L', 3);
    return this.localisations.creer(
      entiteId,
      utilisateurId,
      { code, libelle, niveau: 'LOCAL', parentId },
      contexte,
    );
  }

  private async siteParDefaut(
    entiteId: string,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<string> {
    const existant = await this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{ id: string | null; niveau: string | null; raison_sociale: string }>(
        `SELECT l.id, l.niveau, e.raison_sociale
         FROM referentiel.entite e
         LEFT JOIN referentiel.localisation l
           ON l.entite_id = e.id AND l.niveau IN ('SITE', 'PAYS') AND l.statut = 'ACTIF'
         WHERE e.id = $1
         ORDER BY (l.niveau = 'SITE') DESC NULLS LAST, l.cree_le
         LIMIT 1`,
        [entiteId],
      );
      return r.rows[0]!;
    });
    if (existant.id && existant.niveau === 'SITE') return existant.id;

    let paysId = existant.id;
    if (!paysId) {
      const pays = await this.localisations.creer(
        entiteId,
        utilisateurId,
        { code: await this.codeLibre(entiteId, 'PAYS', 1), libelle: 'Pays principal', niveau: 'PAYS' },
        contexte,
      );
      paysId = pays.id;
    }
    const site = await this.localisations.creer(
      entiteId,
      utilisateurId,
      {
        code: await this.codeLibre(entiteId, 'SITE', 1),
        libelle: existant.raison_sociale.slice(0, 150),
        niveau: 'SITE',
        typeSite: 'SIEGE',
        parentId: paysId,
      },
      contexte,
    );
    return site.id;
  }

  /** Premier code libre de la forme préfixe + numéro (L001, L002…). */
  private async codeLibre(entiteId: string, prefixe: string, largeur: number): Promise<string> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{ n: number }>(
        `SELECT coalesce(max(substr(code, $3::int)::int), 0) + 1 AS n
         FROM referentiel.localisation
         WHERE entite_id = $1 AND code ~ ('^' || $2::text || '[0-9]{1,6}$')`,
        [entiteId, prefixe, prefixe.length + 1],
      );
      return `${prefixe}${String(r.rows[0]!.n).padStart(largeur, '0')}`;
    });
  }
}
