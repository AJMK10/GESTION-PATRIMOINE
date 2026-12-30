import { TraitementsDotationService } from '../../comptabilite/traitements-dotation.service.js';
import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type {
  Bien,
  BienResume,
  EvenementHistorique,
  ModificationBien,
  PageBienResume,
  PageEvenementHistorique,
  ResultatLot,
  SituationBien,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';
import { MoteurEcritures } from '../../socle/comptabilite/moteur-ecritures.service.js';
import { codeDepuisScan, lienSignalementBien } from '../../maintenance/lien-signalement.js';
import { urlMobile } from '../../socle/plateforme.js';
import { lireLogoEntite } from '../../socle/documents/logo-organisation.js';
import { pdfEtiquettesBiens, type ModelePdfEtiquette } from './etiquettes-pdf.js';

interface BienDb {
  id: string;
  regime_detention: 'PROPRIETE' | 'CREDIT_BAIL' | 'MISE_A_DISPOSITION';
  option_levee_le: string | null;
  option_levee_reference: string | null;
  option_levee_prix: string | null;
  domaine: 'PUBLIC' | 'PRIVE' | null;
  declassement_acte: string | null;
  declassement_date: string | null;
  declassement_motif: string | null;
  declasse_le: Date | null;
  entite_id: string;
  code_bien: string;
  libelle: string;
  description: string | null;
  ancien_code: string | null;
  categorie_id: string;
  categorie_code: string;
  categorie_libelle: string;
  nature: string;
  statut: string;
  quantite: string;
  numero_serie: string | null;
  marque_id: string | null;
  marque_libelle: string | null;
  modele_id: string | null;
  modele_libelle: string | null;
  criticite: string | null;
  identifiant_etiquette: string | null;
  statut_etiquetage: string;
  mode_entree: string;
  date_acquisition: string;
  date_mise_en_service: string | null;
  devise_tenue: string;
  valeur_acquisition_ht: string;
  frais_accessoires: string;
  valeur_origine: string;
  piece_entree_id: string | null;
  localisation_id: string | null;
  localisation_code: string | null;
  localisation_libelle: string | null;
  structure_id: string | null;
  structure_code: string | null;
  structure_libelle: string | null;
  detenteur_agent_id: string | null;
  detenteur_structure_id: string | null;
  detenteur_libelle: string | null;
  site_id: string | null;
  bien_parent_id: string | null;
  type_lien_parent: string | null;
  verrou_comptable: boolean;
  type_etiquette: string;
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
  attributs: Record<string, unknown>;
}

export interface FiltresListeBiens {
  page: number;
  taille: number;
  q?: string;
  statut?: string[];
  statutEtiquetage?: string;
  pieceEntreeId?: string;
  nature?: string;
  categorieId?: string;
  localisationId?: string;
  siteId?: string;
  /** Biens EN_SERVICE sans détenteur agent ni structure. */
  sansDetenteur?: boolean;
  /** UUID parent, ou `null` pour les biens sans parent (candidats composants). */
  bienParentId?: string | null;
  /** Fournisseur d'origine (US-014 fiche). */
  fournisseurId?: string;
}

/** Biens patrimoine — US-023 étiquetage, US-027 liste, US-025 composants (T1). */
@Injectable()
export class BiensService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(MoteurEcritures) private readonly ecritures: MoteurEcritures,
    @Inject(TraitementsDotationService) private readonly dotations: TraitementsDotationService,
  ) {}

  async lister(entiteIds: string[], filtres: FiltresListeBiens): Promise<PageBienResume> {
    return this.base.avecEntites(entiteIds, async (client) => {
      const clauses = ['b.entite_id = ANY($1::uuid[])'];
      const valeurs: unknown[] = [entiteIds];
      if (filtres.statut?.length) {
        valeurs.push(filtres.statut);
        clauses.push(`b.statut = ANY($${valeurs.length}::text[])`);
      }
      if (filtres.statutEtiquetage) {
        valeurs.push(filtres.statutEtiquetage);
        clauses.push(`b.statut_etiquetage = $${valeurs.length}`);
      }
      if (filtres.sansDetenteur) {
        clauses.push(
          `b.statut = 'EN_SERVICE' AND b.detenteur_agent_id IS NULL AND b.detenteur_structure_id IS NULL`,
        );
      }
      if (filtres.pieceEntreeId) {
        valeurs.push(filtres.pieceEntreeId);
        clauses.push(`b.piece_entree_id = $${valeurs.length}`);
      }
      if (filtres.nature) {
        valeurs.push(filtres.nature);
        clauses.push(`b.nature = $${valeurs.length}`);
      }
      if (filtres.categorieId) {
        valeurs.push(filtres.categorieId);
        clauses.push(
          `b.categorie_id IN (
             WITH RECURSIVE arbre AS (
               SELECT id FROM referentiel.categorie WHERE id = $${valeurs.length}
               UNION ALL
               SELECT c.id FROM referentiel.categorie c JOIN arbre a ON c.parent_id = a.id
             ) SELECT id FROM arbre
           )`,
        );
      }
      if (filtres.localisationId) {
        valeurs.push(filtres.localisationId);
        clauses.push(
          `b.localisation_id IN (
             WITH RECURSIVE arbre AS (
               SELECT id FROM referentiel.localisation WHERE id = $${valeurs.length}
               UNION ALL
               SELECT l.id FROM referentiel.localisation l JOIN arbre a ON l.parent_id = a.id
             ) SELECT id FROM arbre
           )`,
        );
      }
      if (filtres.siteId) {
        valeurs.push(filtres.siteId);
        clauses.push(`b.site_id = $${valeurs.length}`);
      }
      if (filtres.bienParentId === null) {
        clauses.push(`b.bien_parent_id IS NULL`);
      } else if (filtres.bienParentId) {
        valeurs.push(filtres.bienParentId);
        clauses.push(`b.bien_parent_id = $${valeurs.length}`);
      }
      if (filtres.fournisseurId) {
        valeurs.push(filtres.fournisseurId);
        clauses.push(`b.fournisseur_id = $${valeurs.length}`);
      }
      if (filtres.q?.trim()) {
        valeurs.push(`%${filtres.q.trim()}%`);
        clauses.push(
          `(b.code_bien ILIKE $${valeurs.length} OR b.libelle ILIKE $${valeurs.length} OR coalesce(b.numero_serie,'') ILIKE $${valeurs.length} OR coalesce(b.ancien_code,'') ILIKE $${valeurs.length})`,
        );
      }
      const where = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM patrimoine.bien b WHERE ${where}`,
        valeurs,
      );
      valeurs.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const rows = await client.query<{
        id: string;
        code_bien: string;
        libelle: string;
        statut: string;
        statut_etiquetage: string;
        nature: string;
        type_etiquette: string | null;
        categorie_id: string;
        categorie_code: string | null;
        categorie_libelle: string | null;
        localisation_id: string | null;
        localisation_code: string | null;
        localisation_libelle: string | null;
        date_acquisition: string;
        valeur_origine: string;
        numero_serie: string | null;
        photo_document_id: string | null;
        detenteur_agent_id: string | null;
        detenteur_structure_id: string | null;
        detenteur_libelle: string | null;
      }>(
        `SELECT b.id, b.code_bien, b.libelle, b.statut, b.statut_etiquetage, b.nature, c.type_etiquette,
                b.categorie_id, c.code AS categorie_code, c.libelle AS categorie_libelle,
                b.localisation_id, loc.code AS localisation_code, loc.libelle AS localisation_libelle,
                b.date_acquisition::text, b.valeur_origine::text, b.numero_serie,
                b.detenteur_agent_id, b.detenteur_structure_id,
                CASE
                  WHEN ag.id IS NOT NULL THEN trim(coalesce(ag.prenoms, '') || ' ' || coalesce(ag.nom, ''))
                  ELSE st_det.libelle
                END AS detenteur_libelle,
                (SELECT d.id FROM document.document d
                   WHERE d.entite_id = b.entite_id AND d.objet_type = 'BIEN' AND d.objet_id = b.id
                     AND d.supprime_le IS NULL
                     AND EXISTS (SELECT 1 FROM document.version_document v
                                  WHERE v.document_id = d.id AND v.type_mime LIKE 'image/%')
                   ORDER BY d.cree_le DESC LIMIT 1) AS photo_document_id
         FROM patrimoine.bien b
         LEFT JOIN referentiel.categorie c ON c.id = b.categorie_id
         LEFT JOIN referentiel.localisation loc ON loc.id = b.localisation_id
         LEFT JOIN referentiel.agent ag ON ag.id = b.detenteur_agent_id
         LEFT JOIN referentiel.structure st_det ON st_det.id = b.detenteur_structure_id
         WHERE ${where}
         ORDER BY b.code_bien LIMIT $${valeurs.length - 1} OFFSET $${valeurs.length}`,
        valeurs,
      );
      return {
        donnees: rows.rows.map((r) => this.resume(r)),
        page: filtres.page,
        taille: filtres.taille,
        total: Number(total.rows[0]?.n ?? 0),
      };
    });
  }

  async lire(entiteId: string, id: string): Promise<Bien> {
    return this.base.avecEntites([entiteId], async (client) => this.vue(client, entiteId, id));
  }

  async modifier(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    patch: ModificationBien,
    contexte: ContexteTrace,
  ): Promise<Bien> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.charger(client, entiteId, id);
      if (avant.version !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (avant.statut === 'SORTI') {
        throw new ErreurMetier('BIEN_SORTI_LECTURE_SEULE', 'Un bien sorti n’est plus modifiable.');
      }
      const cles = Object.keys(patch);
      const autorisees = new Set([
        'libelle',
        'description',
        'ancienCode',
        'marqueId',
        'modeleId',
        'numeroSerie',
        'garantie',
        'attributs',
        'photoPrincipaleDocumentId',
        'domaine',
      ]);
      for (const cle of cles) {
        if (!autorisees.has(cle)) {
          throw new ErreurMetier(
            'STATUT_NON_MODIFIABLE',
            `Le champ « ${cle} » n’est pas libre : utiliser une correction d’acquisition.`,
          );
        }
      }
      if (patch.numeroSerie !== undefined && patch.numeroSerie.trim()) {
        const sn = patch.numeroSerie.trim();
        const doublon = await client.query(
          `SELECT 1 FROM patrimoine.bien
           WHERE entite_id = $1 AND categorie_id = $2 AND upper(numero_serie) = upper($3)
             AND id <> $4 AND statut <> 'SORTI' LIMIT 1`,
          [entiteId, avant.categorie_id, sn, id],
        );
        if (doublon.rows[0]) {
          throw new ErreurMetier('DOUBLON_NUMERO_SERIE', `N° de série déjà connu : ${sn}.`, {
            regle: 'RG-BIEN-07',
          });
        }
      }
      if (patch.domaine !== undefined) {
        if (patch.domaine !== null && patch.domaine !== 'PUBLIC' && patch.domaine !== 'PRIVE') {
          throw new ErreurMetier('REQUETE_INVALIDE', 'domaine : PUBLIC, PRIVE ou null.');
        }
        if (avant.domaine === 'PUBLIC' && patch.domaine !== 'PUBLIC') {
          throw new ErreurMetier(
            'DECLASSEMENT_REQUIS',
            'Un bien du domaine public ne quitte ce domaine que par un acte de déclassement.',
            { regle: 'INALIENABILITE_DOMAINE_PUBLIC' },
          );
        }
      }
      let attributs = { ...(avant.attributs ?? {}) };
      if (patch.attributs) attributs = { ...attributs, ...patch.attributs };
      if (patch.photoPrincipaleDocumentId !== undefined) {
        attributs = { ...attributs, photoPrincipaleDocumentId: patch.photoPrincipaleDocumentId };
      }
      await client.query(
        `UPDATE patrimoine.bien
         SET libelle = coalesce($2, libelle),
             description = CASE WHEN $3::boolean THEN $4 ELSE description END,
             ancien_code = CASE WHEN $5::boolean THEN $6 ELSE ancien_code END,
             marque_id = CASE WHEN $7::boolean THEN $8::uuid ELSE marque_id END,
             modele_id = CASE WHEN $9::boolean THEN $10::uuid ELSE modele_id END,
             numero_serie = CASE WHEN $11::boolean THEN $12 ELSE numero_serie END,
             attributs = $13::jsonb,
             domaine = CASE WHEN $15::boolean THEN $16 ELSE domaine END,
             declassement_acte = CASE WHEN $15::boolean AND $16 IS DISTINCT FROM 'PRIVE' THEN NULL ELSE declassement_acte END,
             declassement_date = CASE WHEN $15::boolean AND $16 IS DISTINCT FROM 'PRIVE' THEN NULL ELSE declassement_date END,
             declassement_motif = CASE WHEN $15::boolean AND $16 IS DISTINCT FROM 'PRIVE' THEN NULL ELSE declassement_motif END,
             declasse_par = CASE WHEN $15::boolean AND $16 IS DISTINCT FROM 'PRIVE' THEN NULL ELSE declasse_par END,
             declasse_le = CASE WHEN $15::boolean AND $16 IS DISTINCT FROM 'PRIVE' THEN NULL ELSE declasse_le END,
             modifie_par = $14, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [
          id,
          patch.libelle?.trim() ?? null,
          patch.description !== undefined,
          patch.description ?? null,
          patch.ancienCode !== undefined,
          patch.ancienCode ?? null,
          patch.marqueId !== undefined,
          patch.marqueId,
          patch.modeleId !== undefined,
          patch.modeleId,
          patch.numeroSerie !== undefined,
          patch.numeroSerie?.trim() || null,
          JSON.stringify(attributs),
          utilisateurId,
          patch.domaine !== undefined,
          patch.domaine ?? null,
        ],
      );
      if (patch.garantie?.dateFin) {
        await client.query(`DELETE FROM patrimoine.garantie WHERE bien_id = $1`, [id]);
        await client.query(
          `INSERT INTO patrimoine.garantie (entite_id, bien_id, date_fin, conditions, cree_par)
           VALUES ($1,$2,$3::date,$4,$5)`,
          [entiteId, id, patch.garantie.dateFin, patch.garantie.conditions ?? null, utilisateurId],
        );
      }
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'bien',
        id,
        {
          libelle: avant.libelle,
          description: avant.description,
          numeroSerie: avant.numero_serie,
          ...(patch.domaine !== undefined ? { domaine: avant.domaine } : {}),
        },
        {
          libelle: apres.libelle,
          ...(patch.description !== undefined ? { description: patch.description } : {}),
          ...(patch.numeroSerie !== undefined ? { numeroSerie: patch.numeroSerie } : {}),
          ...(patch.domaine !== undefined ? { domaine: patch.domaine } : {}),
        },
        contexte,
        'Modification descriptive',
      );
      return apres;
    });
  }

  /**
   * Déclassement (PUB-03) : un bien du domaine public passe au domaine privé sur la base d'un acte
   * (arrêté, décision) ; il devient alors aliénable. L'acte est tracé sur le bien et au journal.
   */
  async declasser(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    demande: { acteReference: string; dateActe: string; motif: string | null },
    contexte: ContexteTrace,
  ): Promise<Bien> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.charger(client, entiteId, id);
      if (avant.version !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (avant.statut === 'SORTI') {
        throw new ErreurMetier('BIEN_SORTI_LECTURE_SEULE', 'Un bien sorti n’est plus modifiable.');
      }
      if (avant.domaine !== 'PUBLIC') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Seul un bien du domaine public peut être déclassé.');
      }
      if (demande.dateActe > new Date().toISOString().slice(0, 10)) {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          'La date de l’acte de déclassement ne peut pas être future.',
        );
      }
      await client.query(
        `UPDATE patrimoine.bien
         SET domaine = 'PRIVE', declassement_acte = $2, declassement_date = $3::date, declassement_motif = $4,
             declasse_par = $5, declasse_le = now(), modifie_par = $5, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, demande.acteReference, demande.dateActe, demande.motif, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'bien',
        id,
        { domaine: 'PUBLIC' },
        { domaine: 'PRIVE', acteReference: demande.acteReference, dateActe: demande.dateActe },
        contexte,
        demande.motif ?? 'Déclassement du domaine public',
      );
      return apres;
    });
  }

  /** Levée de l'option d'achat d'un bien en crédit-bail : il passe en pleine propriété (R04, AJ-09). */
  async leverOption(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    demande: { dateLevee: string; reference: string; prix: string | null },
    contexte: ContexteTrace,
  ): Promise<Bien> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.charger(client, entiteId, id);
      if (avant.version !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (avant.statut === 'SORTI') {
        throw new ErreurMetier('BIEN_SORTI_LECTURE_SEULE', 'Un bien sorti n’est plus modifiable.');
      }
      if (avant.regime_detention !== 'CREDIT_BAIL') {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Seul un bien en crédit-bail admet une levée d’option.',
          {
            regle: 'AJ-09',
          },
        );
      }
      this.controlerDateActe(demande.dateLevee, avant.date_acquisition, 'de levée d’option');
      await client.query(
        `UPDATE patrimoine.bien
         SET regime_detention = 'PROPRIETE', option_levee_le = $2::date, option_levee_reference = $3,
             option_levee_prix = $4::numeric, modifie_par = $5, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, demande.dateLevee, demande.reference, demande.prix, utilisateurId],
      );
      // ENT-03 (IFRS 16) : la levée d'option met fin au contrat de location ; la dette locative
      // (normalement déjà amortie à ce stade) est close sans écriture complémentaire.
      await client.query(
        `UPDATE comptabilite.dette_locative
         SET statut = 'SOLDEE', modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE bien_id = $1 AND statut = 'ACTIVE'`,
        [id, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'bien',
        id,
        { regimeDetention: 'CREDIT_BAIL' },
        { regimeDetention: 'PROPRIETE', optionLevee: apres.optionLevee },
        contexte,
        'Levée de l’option d’achat du crédit-bail',
      );
      return apres;
    });
  }

  /**
   * Restitution au bailleur ou au propriétaire en fin de contrat (T29, T30, AJ-09) : sortie de
   * l'actif sans cession. Crédit-bail (inscrit à l'actif) : plan arrêté et écriture de sortie ;
   * mise à disposition (hors actif) : aucune écriture.
   */
  async restituer(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    demande: { dateRestitution: string; reference: string; motif: string | null },
    contexte: ContexteTrace,
  ): Promise<Bien> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.charger(client, entiteId, id);
      if (avant.version !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (avant.regime_detention === 'PROPRIETE') {
        throw new ErreurMetier(
          'RESTITUTION_BIEN_EN_PROPRIETE',
          'Un bien détenu en pleine propriété ne se restitue pas : il sort par réforme.',
          { regle: 'AJ-09' },
        );
      }
      if (avant.statut !== 'EN_SERVICE' && avant.statut !== 'EN_STOCK') {
        throw new ErreurMetier(
          'BIEN_TRANSITION_INTERDITE',
          `Un bien « ${avant.statut} » ne peut pas être restitué : il doit être en service ou en stock (prêt, transit ou maintenance à clore d’abord).`,
          { regle: 'AJ-09' },
        );
      }
      const engage = await client.query<{ engagement_piece_id: string | null }>(
        `SELECT engagement_piece_id FROM patrimoine.bien WHERE id = $1`,
        [id],
      );
      if (engage.rows[0]?.engagement_piece_id) {
        throw new ErreurMetier('BIEN_DEJA_ENGAGE', 'Le bien est engagé dans une pièce en cours.');
      }
      this.controlerDateActe(demande.dateRestitution, avant.date_acquisition, 'de restitution');
      const periode = await client.query(
        `SELECT 1 FROM comptabilite.periode
         WHERE entite_id = $1 AND statut = 'OUVERTE' AND $2::date BETWEEN date_debut AND date_fin`,
        [entiteId, demande.dateRestitution],
      );
      if (!periode.rows[0]) {
        throw new ErreurMetier('PERIODE_CLOTUREE', 'Aucune période ouverte à la date de restitution.', {
          regle: 'RG-T06',
        });
      }
      // Amortissement jusqu'à la date de restitution, avant la sortie de l'actif.
      await this.dotations.doterJusquALaSortie(client, entiteId, id, demande.dateRestitution, utilisateurId);
      const compta = await client.query<{ cumul: string }>(
        `SELECT coalesce((SELECT p.cumul_initial + coalesce((
                   SELECT sum(l.dotation) FROM comptabilite.ligne_amortissement l
                   WHERE l.plan_id = p.id AND l.statut = 'COMPTABILISEE'), 0)
                 FROM comptabilite.plan_amortissement p
                 WHERE p.bien_id = $1 AND p.type_plan = 'COMPTABLE' AND p.courant LIMIT 1), 0)::text AS cumul`,
        [id],
      );
      const brut = Number(avant.valeur_origine);
      const cumul = Math.min(Number(compta.rows[0]?.cumul ?? 0), brut);
      await client.query(
        `UPDATE mouvement.affectation
         SET date_fin = $2::date, modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE bien_id = $1 AND date_fin IS NULL`,
        [id, demande.dateRestitution, utilisateurId],
      );
      await client.query(
        `UPDATE patrimoine.bien
         SET statut = 'SORTI', mode_sortie = 'RESTITUTION', date_sortie = $2::date,
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, demande.dateRestitution, utilisateurId],
      );
      await client.query(
        `UPDATE comptabilite.plan_amortissement
         SET statut = 'ARRETE', date_arret = $2::date, courant = false,
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE bien_id = $1 AND courant AND statut = 'ACTIF'`,
        [id, demande.dateRestitution, utilisateurId],
      );
      if (avant.regime_detention === 'CREDIT_BAIL' && brut > 0) {
        await this.ecritures.generer(client, {
          entiteId,
          evenement: 'SORTIE',
          categorieId: avant.categorie_id,
          bienId: id,
          dateComptable: demande.dateRestitution,
          sourceType: 'RESTITUTION_BIEN',
          sourceId: id,
          libelle: `${avant.code_bien} restitution ${demande.reference}`.slice(0, 200),
          montants: {
            VALEUR_ORIGINE: brut.toFixed(2),
            CUMUL_AMORTISSEMENTS: cumul.toFixed(2),
            VNC: (brut - cumul).toFixed(2),
          },
          utilisateurId,
        });
        // ENT-03 (IFRS 16) : la restitution met fin au contrat, la dette locative résiduelle n'est
        // plus suivie (pas d'écriture de décomptabilisation : hors périmètre de cette itération).
        await client.query(
          `UPDATE comptabilite.dette_locative
           SET statut = 'RESILIEE', modifie_par = $2, modifie_le = now(), version = version + 1
           WHERE bien_id = $1 AND statut = 'ACTIVE'`,
          [id, utilisateurId],
        );
      }
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'bien',
        id,
        { statut: avant.statut },
        {
          statut: 'SORTI',
          modeSortie: 'RESTITUTION',
          dateSortie: demande.dateRestitution,
          reference: demande.reference,
        },
        contexte,
        demande.motif ?? 'Restitution en fin de contrat',
      );
      return apres;
    });
  }

  private controlerDateActe(date: string, dateAcquisition: string, nature: string): void {
    if (date > new Date().toISOString().slice(0, 10)) {
      throw new ErreurMetier('REQUETE_INVALIDE', `La date ${nature} ne peut pas être future.`);
    }
    if (date < dateAcquisition) {
      throw new ErreurMetier('REQUETE_INVALIDE', `La date ${nature} précède l’entrée du bien.`);
    }
  }

  async exporter(
    entiteIds: string[],
    utilisateurId: string,
    demande: { format: string; filtres?: Record<string, unknown>; colonnes?: string[] },
  ): Promise<{ csv: string } | { tacheId: string }> {
    if (demande.format !== 'CSV') {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Seul le format CSV est supporté pour cette itération.');
    }
    const filtresListe: FiltresListeBiens = {
      page: 1,
      taille: 10_000,
      ...(typeof demande.filtres?.['q'] === 'string' ? { q: demande.filtres['q'] } : {}),
      ...(typeof demande.filtres?.['statut'] === 'string'
        ? { statut: [demande.filtres['statut']] }
        : Array.isArray(demande.filtres?.['statut'])
          ? { statut: (demande.filtres['statut'] as unknown[]).map(String) }
          : {}),
      ...(typeof demande.filtres?.['nature'] === 'string' ? { nature: demande.filtres['nature'] } : {}),
      ...(typeof demande.filtres?.['categorieId'] === 'string'
        ? { categorieId: demande.filtres['categorieId'] }
        : {}),
    };
    const page = await this.lister(entiteIds, filtresListe);
    if (page.total > 10_000) {
      return this.base.avecEntites(entiteIds, async (client) => {
        const tache = await client.query<{ id: string }>(
          `INSERT INTO socle.tache_asynchrone (entite_id, type_tache, parametres, statut, demande_par)
           VALUES ($1,'EXPORT_BIENS',$2::jsonb,'EN_ATTENTE',$3)
           RETURNING id`,
          [entiteIds[0], JSON.stringify(demande), utilisateurId],
        );
        return { tacheId: tache.rows[0]!.id };
      });
    }
    const colonnes =
      demande.colonnes?.length && demande.colonnes.length > 0
        ? demande.colonnes
        : [
            'codeBien',
            'libelle',
            'statut',
            'nature',
            'categorie',
            'localisation',
            'valeurOrigine',
            'statutEtiquetage',
          ];
    const lignes = (page.donnees ?? []) as BienResume[];
    const escape = (v: string) => `"${v.replaceAll('"', '""')}"`;
    const header = colonnes.join(';');
    const body = lignes
      .map((b) =>
        colonnes
          .map((c) => {
            switch (c) {
              case 'codeBien':
                return escape(b.codeBien);
              case 'libelle':
                return escape(b.libelle);
              case 'statut':
                return escape(b.statut);
              case 'nature':
                return escape(b.nature);
              case 'categorie':
                return escape(b.categorie?.libelle ?? b.categorie?.code ?? b.categorieId ?? '');
              case 'localisation':
                return escape(b.localisation?.libelle ?? b.localisation?.code ?? '');
              case 'valeurOrigine':
                return escape(b.valeurOrigine ?? '');
              case 'statutEtiquetage':
                return escape(b.statutEtiquetage ?? '');
              case 'numeroSerie':
                return escape(b.numeroSerie ?? '');
              default:
                return '""';
            }
          })
          .join(';'),
      )
      .join('\n');
    return { csv: `${header}\n${body}\n` };
  }

  async listerComposants(entiteId: string, parentId: string): Promise<BienResume[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.chargerSansVerrou(client, entiteId, parentId);
      const rows = await client.query<{
        id: string;
        code_bien: string;
        libelle: string;
        statut: string;
        statut_etiquetage: string;
        nature: string;
        categorie_id: string;
        categorie_code: string | null;
        categorie_libelle: string | null;
        localisation_id: string | null;
        localisation_code: string | null;
        localisation_libelle: string | null;
        date_acquisition: string;
        valeur_origine: string;
        numero_serie: string | null;
      }>(
        `SELECT b.id, b.code_bien, b.libelle, b.statut, b.statut_etiquetage, b.nature, b.categorie_id,
                c.code AS categorie_code, c.libelle AS categorie_libelle,
                b.localisation_id, loc.code AS localisation_code, loc.libelle AS localisation_libelle,
                b.date_acquisition::text, b.valeur_origine::text, b.numero_serie
         FROM patrimoine.bien b
         LEFT JOIN referentiel.categorie c ON c.id = b.categorie_id
         LEFT JOIN referentiel.localisation loc ON loc.id = b.localisation_id
         WHERE b.entite_id = $1 AND b.bien_parent_id = $2
         ORDER BY b.code_bien`,
        [entiteId, parentId],
      );
      return rows.rows.map((r) => this.resume(r));
    });
  }

  async rattacherComposant(
    entiteId: string,
    parentId: string,
    versionAttendue: number,
    utilisateurId: string,
    bienEnfantId: string,
    motif: string | undefined,
    contexte: ContexteTrace,
  ): Promise<Bien> {
    return this.base.avecEntites([entiteId], async (client) => {
      const parent = await this.charger(client, entiteId, parentId);
      if (parent.version !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (parent.statut === 'SORTI') {
        throw new ErreurMetier('BIEN_TRANSITION_INTERDITE', 'Le parent est sorti.', { regle: 'RG-BIEN-05' });
      }
      if (parent.bien_parent_id) {
        throw new ErreurMetier('BIEN_TRANSITION_INTERDITE', 'Un composant ne peut pas avoir de composants.', {
          regle: 'RG-BIEN-05',
        });
      }
      if (bienEnfantId === parentId) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Un bien ne peut pas être son propre composant.');
      }
      const enfant = await this.charger(client, entiteId, bienEnfantId);
      if (enfant.statut === 'SORTI') {
        throw new ErreurMetier('BIEN_TRANSITION_INTERDITE', 'Le bien enfant est sorti.', {
          regle: 'RG-BIEN-05',
        });
      }
      if (enfant.bien_parent_id) {
        throw new ErreurMetier('BIEN_DEJA_ENGAGE', 'Ce bien est déjà rattaché à un parent.');
      }
      const aDesEnfants = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM patrimoine.bien WHERE bien_parent_id = $1`,
        [bienEnfantId],
      );
      if (Number(aDesEnfants.rows[0]?.n ?? 0) > 0) {
        throw new ErreurMetier('BIEN_TRANSITION_INTERDITE', 'Un composant ne peut pas avoir de composants.', {
          regle: 'RG-BIEN-05',
        });
      }
      await client.query(
        `UPDATE patrimoine.bien
         SET bien_parent_id = $2, type_lien_parent = 'COMPOSANT',
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [bienEnfantId, parentId, utilisateurId],
      );
      await client.query(
        `UPDATE patrimoine.bien
         SET modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [parentId, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, parentId);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'bien',
        parentId,
        { composants: [] },
        { composants: [bienEnfantId], motif: motif ?? null },
        contexte,
        motif ?? 'Rattachement composant',
      );
      return apres;
    });
  }

  async detacherComposant(
    entiteId: string,
    parentId: string,
    versionAttendue: number,
    utilisateurId: string,
    bienEnfantId: string,
    motif: string,
    contexte: ContexteTrace,
  ): Promise<Bien> {
    return this.base.avecEntites([entiteId], async (client) => {
      const parent = await this.charger(client, entiteId, parentId);
      if (parent.version !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      const enfant = await this.charger(client, entiteId, bienEnfantId);
      if (enfant.bien_parent_id !== parentId) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Ce bien n’est pas un composant de ce parent.');
      }
      await client.query(
        `UPDATE patrimoine.bien
         SET bien_parent_id = NULL, type_lien_parent = NULL,
             modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [bienEnfantId, utilisateurId],
      );
      await client.query(
        `UPDATE patrimoine.bien
         SET modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [parentId, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, parentId);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'bien',
        parentId,
        { composants: [bienEnfantId] },
        { composants: [], motif },
        contexte,
        motif,
      );
      return apres;
    });
  }

  async associerRfid(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    identifiantRfid: string,
    support: 'RFID' | 'NFC' | 'RFID_QR' = 'RFID',
    contexte: ContexteTrace,
  ): Promise<Bien> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.charger(client, entiteId, id);
      if (avant.version !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      const tag = identifiantRfid.trim();
      if (tag.length < 4) throw new ErreurMetier('REQUETE_INVALIDE', 'Identifiant RFID/NFC trop court.');
      const doublon = await client.query(
        `SELECT 1 FROM patrimoine.bien WHERE entite_id = $1 AND identifiant_rfid = $2 AND id <> $3 LIMIT 1`,
        [entiteId, tag, id],
      );
      if (doublon.rows[0]) throw new ErreurMetier('REQUETE_INVALIDE', 'RFID déjà associé à un autre bien.');
      await client.query(
        `UPDATE patrimoine.bien
         SET identifiant_rfid = $2, support_etiquette = $3,
             modifie_par = $4, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, tag, support, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'bien',
        id,
        { identifiantRfid: null },
        { identifiantRfid: tag, supportEtiquette: support },
        contexte,
        'Association RFID/NFC',
      );
      return apres;
    });
  }

  async parEtiquette(entiteId: string, identifiant: string): Promise<Bien> {
    return this.base.avecEntites([entiteId], async (client) => {
      // Nouvelle étiquette : le QR est un lien de signalement qui contient le code (paramètre c).
      const scan = codeDepuisScan(identifiant);
      const r = await client.query<{ id: string }>(
        `SELECT id FROM patrimoine.bien
         WHERE entite_id = $1
           AND (identifiant_etiquette = $2 OR identifiant_rfid = $2 OR code_bien = $2)
         LIMIT 1`,
        [entiteId, scan],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Étiquette / RFID inconnu.');
      return this.vue(client, entiteId, r.rows[0]!.id);
    });
  }

  async imprimer(
    entiteId: string,
    utilisateurId: string,
    demande: {
      bienIds: string[];
      modeleEtiquetteId?: string;
      motif: 'PREMIERE_IMPRESSION' | 'REIMPRESSION';
      commentaire?: string;
      etiquetteRemplacee?: boolean;
    },
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ pdf: Buffer } | { tacheId: string }> {
    if (demande.bienIds.length > 500) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'L’impression asynchrone au-delà de 500 étiquettes sera branchée sur les tâches (suite).',
      );
    }
    if (demande.motif === 'REIMPRESSION' && !demande.commentaire?.trim()) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Le motif de réimpression est obligatoire.');
    }
    const empreinte = createHash('sha256').update(JSON.stringify(demande)).digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const rejouee = await this.debutIdempotence(
        client,
        utilisateurId,
        cleIdempotence,
        entiteId,
        'POST /api/v1/biens/etiquettes',
        empreinte,
      );
      if (rejouee && typeof rejouee === 'object' && rejouee !== null && 'pdfBase64' in rejouee) {
        return { pdf: Buffer.from((rejouee as { pdfBase64: string }).pdfBase64, 'base64') };
      }
      try {
        const modele = await this.resoudreModele(client, entiteId, demande.modeleEtiquetteId, utilisateurId);
        const etiquettes: {
          codeBien: string;
          libelle: string;
          identifiantEtiquette: string;
          contenuQr: string;
        }[] = [];
        for (const bienId of demande.bienIds) {
          const bien = await this.charger(client, entiteId, bienId);
          if (bien.type_etiquette === 'AUCUNE') {
            throw new ErreurMetier(
              'REQUETE_INVALIDE',
              `Le bien ${bien.code_bien} est incorporel (aucune étiquette physique).`,
            );
          }
          const identifiant = bien.code_bien;
          if (demande.motif === 'PREMIERE_IMPRESSION') {
            await client.query(
              `UPDATE patrimoine.bien
               SET identifiant_etiquette = $2, statut_etiquetage = 'IMPRIMEE',
                   modifie_par = $3, modifie_le = now(), version = version + 1
               WHERE id = $1`,
              [bienId, identifiant, utilisateurId],
            );
          } else {
            const nouveauStatut =
              demande.etiquetteRemplacee && bien.statut_etiquetage === 'CONFIRMEE'
                ? 'IMPRIMEE'
                : bien.statut_etiquetage;
            await client.query(
              `UPDATE patrimoine.bien
               SET identifiant_etiquette = coalesce(identifiant_etiquette, $2),
                   statut_etiquetage = $3,
                   modifie_par = $4, modifie_le = now(), version = version + 1
               WHERE id = $1`,
              [
                bienId,
                identifiant,
                nouveauStatut === 'NON_IMPRIMEE' ? 'IMPRIMEE' : nouveauStatut,
                utilisateurId,
              ],
            );
          }
          await client.query(
            `INSERT INTO patrimoine.impression_etiquette
               (entite_id, bien_id, modele_etiquette_id, reimpression, motif_reimpression, cree_par)
             VALUES ($1,$2,$3,$4,$5,$6)`,
            [
              entiteId,
              bienId,
              modele.id,
              demande.motif === 'REIMPRESSION',
              demande.motif === 'REIMPRESSION' ? demande.commentaire!.trim() : null,
              utilisateurId,
            ],
          );
          const apres = await this.vue(client, entiteId, bienId);
          await this.journal.insererModification(
            client,
            entiteId,
            utilisateurId,
            'bien',
            bienId,
            { statutEtiquetage: bien.statut_etiquetage },
            { statutEtiquetage: apres.statutEtiquetage, identifiantEtiquette: apres.identifiantEtiquette },
            contexte,
            demande.motif === 'REIMPRESSION' ? demande.commentaire : 'Première impression',
          );
          const jeton = await client.query<{ jeton_public: string }>(
            `SELECT jeton_public FROM patrimoine.bien WHERE id = $1`,
            [bienId],
          );
          etiquettes.push({
            codeBien: bien.code_bien,
            libelle: bien.libelle,
            identifiantEtiquette: identifiant,
            // QR = lien de signalement sans compte (le code reste dans le lien pour l'inventaire).
            contenuQr: lienSignalementBien(urlMobile(), jeton.rows[0]!.jeton_public, identifiant),
          });
        }
        etiquettes.sort((a, b) => a.codeBien.localeCompare(b.codeBien));
        const pdf = await pdfEtiquettesBiens(etiquettes, modele.pdf, await lireLogoEntite(client, entiteId));
        await this.terminerIdempotence(client, utilisateurId, cleIdempotence, 200, {
          pdfBase64: pdf.toString('base64'),
          nombre: etiquettes.length,
        });
        return { pdf };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async confirmer(
    entiteId: string,
    bienId: string,
    utilisateurId: string,
    corps: {
      identifiantEtiquetteScanne: string;
      sansEtiquettePhysique?: boolean;
      numeroSerie?: string;
    },
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ bien: Bien; rejouee: boolean }> {
    const empreinte = createHash('sha256')
      .update(JSON.stringify({ bienId, ...corps }))
      .digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const rejouee = await this.debutIdempotence(
        client,
        utilisateurId,
        cleIdempotence,
        entiteId,
        `POST /api/v1/biens/${bienId}/confirmation-etiquetage`,
        empreinte,
      );
      if (rejouee) return { bien: rejouee as Bien, rejouee: true };
      try {
        const bien = await this.appliquerConfirmation(
          client,
          entiteId,
          bienId,
          utilisateurId,
          corps,
          contexte,
        );
        await this.terminerIdempotence(client, utilisateurId, cleIdempotence, 200, bien);
        return { bien, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async confirmerLot(
    entiteId: string,
    utilisateurId: string,
    confirmations: {
      idLocal: string;
      bienId?: string;
      codeBien?: string;
      identifiantEtiquetteScanne: string;
    }[],
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ resultat: ResultatLot; rejouee: boolean }> {
    const empreinte = createHash('sha256').update(JSON.stringify(confirmations)).digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const rejouee = await this.debutIdempotence(
        client,
        utilisateurId,
        cleIdempotence,
        entiteId,
        'POST /api/v1/biens/confirmations-etiquetage',
        empreinte,
      );
      if (rejouee) return { resultat: rejouee as ResultatLot, rejouee: true };
      try {
        const resultats: ResultatLot['resultats'] = [];
        for (const c of confirmations) {
          try {
            let bienId = c.bienId;
            if (!bienId && c.codeBien) {
              const r = await client.query<{ id: string }>(
                `SELECT id FROM patrimoine.bien WHERE entite_id = $1 AND code_bien = $2`,
                [entiteId, c.codeBien],
              );
              bienId = r.rows[0]?.id;
            }
            if (!bienId) {
              resultats.push({
                idLocal: c.idLocal,
                statut: 'REJETE',
                code: 'RESSOURCE_INTROUVABLE',
                message: 'Bien introuvable.',
              });
              continue;
            }
            const avant = await this.charger(client, entiteId, bienId);
            if (avant.statut_etiquetage === 'CONFIRMEE' || avant.statut_etiquetage === 'SANS_ETIQUETTE') {
              resultats.push({ idLocal: c.idLocal, bienId, statut: 'DEJA_TRAITE' });
              continue;
            }
            if (
              avant.identifiant_etiquette &&
              normaliserScan(c.identifiantEtiquetteScanne) !== normaliserScan(avant.identifiant_etiquette) &&
              normaliserScan(c.identifiantEtiquetteScanne) !== normaliserScan(avant.code_bien)
            ) {
              resultats.push({
                idLocal: c.idLocal,
                bienId,
                statut: 'REJETE',
                code: 'ETIQUETTE_NE_CORRESPOND_PAS',
                message: 'Le code scanné ne correspond pas au bien attendu.',
              });
              continue;
            }
            await this.appliquerConfirmation(
              client,
              entiteId,
              bienId,
              utilisateurId,
              { identifiantEtiquetteScanne: c.identifiantEtiquetteScanne },
              contexte,
            );
            resultats.push({ idLocal: c.idLocal, bienId, statut: 'ACCEPTE' });
          } catch (erreur) {
            const code = erreur instanceof ErreurMetier ? erreur.code : 'REQUETE_INVALIDE';
            resultats.push({
              idLocal: c.idLocal,
              ...(c.bienId ? { bienId: c.bienId } : {}),
              statut: 'REJETE',
              code: code as ResultatLot['resultats'][number]['code'],
              message: erreur instanceof Error ? erreur.message : 'Rejet.',
            });
          }
        }
        const resultat = { resultats };
        await this.terminerIdempotence(client, utilisateurId, cleIdempotence, 200, resultat);
        return { resultat, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  private async appliquerConfirmation(
    client: PoolClient,
    entiteId: string,
    bienId: string,
    utilisateurId: string,
    corps: { identifiantEtiquetteScanne: string; sansEtiquettePhysique?: boolean; numeroSerie?: string },
    contexte: ContexteTrace,
  ): Promise<Bien> {
    const avant = await this.charger(client, entiteId, bienId);
    const incorporel = avant.type_etiquette === 'AUCUNE' || corps.sansEtiquettePhysique === true;
    // Parcours obligatoire : un bien physique doit avoir sa photo avant d'être étiqueté.
    if (avant.type_etiquette !== 'AUCUNE') {
      const photo = await client.query(
        `SELECT 1 FROM document.document d
          WHERE d.entite_id = $1 AND d.objet_type = 'BIEN' AND d.objet_id = $2 AND d.supprime_le IS NULL
            AND EXISTS (SELECT 1 FROM document.version_document v
                         WHERE v.document_id = d.id AND v.type_mime LIKE 'image/%')
          LIMIT 1`,
        [entiteId, bienId],
      );
      if (!photo.rows[0]) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Ajoutez d’abord une photo du bien (onglet Photos de sa fiche) : l’étiquetage vient après.',
          { regle: 'PARCOURS-PHOTO' },
        );
      }
    }
    if (!incorporel) {
      // Code propre au client (code du bien = son ancien code) : l'étiquette déjà posée sur le bien
      // vaut étiquette SIGP, il suffit de la scanner — pas besoin d'en réimprimer une.
      const etiquetteDuClient =
        !!avant.ancien_code &&
        normaliserScan(avant.ancien_code) === normaliserScan(avant.code_bien) &&
        normaliserScan(corps.identifiantEtiquetteScanne) === normaliserScan(avant.code_bien);
      if (avant.statut_etiquetage === 'NON_IMPRIMEE' && !etiquetteDuClient) {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Imprimez l’étiquette avant de confirmer.');
      }
      const attendu = avant.identifiant_etiquette ?? avant.code_bien;
      const scan = normaliserScan(corps.identifiantEtiquetteScanne);
      if (scan !== normaliserScan(attendu) && scan !== normaliserScan(avant.code_bien)) {
        throw new ErreurMetier('ETIQUETTE_NE_CORRESPOND_PAS', 'Le code scanné ne correspond pas à ce bien.', {
          regle: 'RG-ACQ-04',
        });
      }
    }
    if (corps.numeroSerie?.trim()) {
      const sn = corps.numeroSerie.trim();
      const doublon = await client.query(
        `SELECT 1 FROM patrimoine.bien
         WHERE entite_id = $1 AND categorie_id = $2 AND upper(numero_serie) = upper($3)
           AND id <> $4 AND statut <> 'SORTI' LIMIT 1`,
        [entiteId, avant.categorie_id, sn, bienId],
      );
      if (doublon.rows[0]) {
        throw new ErreurMetier('DOUBLON_NUMERO_SERIE', `N° de série déjà connu : ${sn}.`, {
          regle: 'RG-BIEN-07',
        });
      }
    }

    let nouveauStatut = avant.statut;
    if (avant.statut === 'RECEPTIONNE') {
      nouveauStatut = 'EN_STOCK';
    } else if (!['EN_STOCK', 'EN_SERVICE', 'EN_MAINTENANCE', 'EN_PRET'].includes(avant.statut)) {
      throw new ErreurMetier(
        'BIEN_TRANSITION_INTERDITE',
        'Ce bien ne peut pas recevoir de confirmation d’étiquetage.',
        {
          regle: 'RG-CYC-01',
        },
      );
    }

    const statutEtiquette = incorporel ? 'SANS_ETIQUETTE' : 'CONFIRMEE';
    const attributs = {
      ...(avant.attributs ?? {}),
      dateConfirmationEtiquetage: new Date().toISOString(),
      ...(incorporel ? { confirmationIncorporel: true } : {}),
    };
    await client.query(
      `UPDATE patrimoine.bien
       SET statut = $2, statut_etiquetage = $3,
           identifiant_etiquette = coalesce(identifiant_etiquette, $4),
           numero_serie = coalesce($5, numero_serie),
           attributs = $6::jsonb,
           modifie_par = $7, modifie_le = now(), version = version + 1
       WHERE id = $1`,
      [
        bienId,
        nouveauStatut,
        statutEtiquette,
        incorporel ? null : (avant.identifiant_etiquette ?? avant.code_bien),
        corps.numeroSerie?.trim() || null,
        JSON.stringify(attributs),
        utilisateurId,
      ],
    );
    const apres = await this.vue(client, entiteId, bienId);
    await this.journal.insererModification(
      client,
      entiteId,
      utilisateurId,
      'bien',
      bienId,
      { statut: avant.statut, statutEtiquetage: avant.statut_etiquetage },
      { statut: apres.statut, statutEtiquetage: apres.statutEtiquetage },
      contexte,
      incorporel ? 'Confirmation sans étiquette physique (incorporel)' : 'Confirmation d’étiquetage',
    );
    return apres;
  }

  private async resoudreModele(
    client: PoolClient,
    entiteId: string,
    modeleId: string | undefined,
    utilisateurId: string,
  ): Promise<{ id: string; pdf: ModelePdfEtiquette }> {
    // Un nouvel espace n'a pas encore de modèle : on lui crée le modèle standard, sinon l'étape
    // « étiquette » (obligatoire avant l'affectation) serait impossible.
    if (!modeleId) {
      await client.query(
        `INSERT INTO referentiel.modele_etiquette
           (entite_id, nom, usage, largeur_mm, hauteur_mm, symbologie, champs_imprimes, actif, cree_par)
         SELECT $1, 'Étiquette bien standard', 'BIEN', 50, 25, 'LES_DEUX', '["codeBien","libelle"]'::jsonb, true, $2
          WHERE NOT EXISTS (
            SELECT 1 FROM referentiel.modele_etiquette WHERE entite_id = $1 AND usage = 'BIEN' AND actif)`,
        [entiteId, utilisateurId],
      );
    }
    const row = modeleId
      ? await client.query<{
          id: string;
          largeur_mm: string;
          hauteur_mm: string;
          symbologie: ModelePdfEtiquette['symbologie'];
          champs_imprimes: unknown;
        }>(
          `SELECT id, largeur_mm::text, hauteur_mm::text, symbologie, champs_imprimes
           FROM referentiel.modele_etiquette
           WHERE id = $1 AND entite_id = $2 AND usage = 'BIEN' AND actif`,
          [modeleId, entiteId],
        )
      : await client.query<{
          id: string;
          largeur_mm: string;
          hauteur_mm: string;
          symbologie: ModelePdfEtiquette['symbologie'];
          champs_imprimes: unknown;
        }>(
          `SELECT id, largeur_mm::text, hauteur_mm::text, symbologie, champs_imprimes
           FROM referentiel.modele_etiquette
           WHERE entite_id = $1 AND usage = 'BIEN' AND actif
           ORDER BY cree_le LIMIT 1`,
          [entiteId],
        );
    const m = row.rows[0];
    if (!m) {
      throw new ErreurMetier(
        modeleId ? 'RESSOURCE_INTROUVABLE' : 'REQUETE_INVALIDE',
        modeleId ? 'Modèle d’étiquette introuvable.' : 'Aucun modèle d’étiquette actif.',
      );
    }
    const champs = Array.isArray(m.champs_imprimes)
      ? (m.champs_imprimes as string[])
      : ['codeBien', 'libelle'];
    return {
      id: m.id,
      pdf: {
        largeurMm: Number(m.largeur_mm) || 50,
        hauteurMm: Number(m.hauteur_mm) || 25,
        symbologie: m.symbologie,
        champs,
      },
    };
  }

  private resume(r: {
    id: string;
    code_bien: string;
    libelle: string;
    statut: string;
    statut_etiquetage: string;
    nature: string;
    type_etiquette?: string | null;
    categorie_id: string;
    categorie_code: string | null;
    categorie_libelle: string | null;
    localisation_id: string | null;
    localisation_code: string | null;
    localisation_libelle: string | null;
    date_acquisition: string;
    valeur_origine: string;
    numero_serie: string | null;
    photo_document_id?: string | null;
    detenteur_agent_id?: string | null;
    detenteur_structure_id?: string | null;
    detenteur_libelle?: string | null;
  }): BienResume {
    return {
      id: r.id,
      ...(r.photo_document_id ? { photoDocumentId: r.photo_document_id } : {}),
      codeBien: r.code_bien,
      libelle: r.libelle,
      statut: r.statut as Bien['statut'],
      nature: r.nature as Bien['nature'],
      ...((r.type_etiquette ? { typeEtiquette: r.type_etiquette } : {}) as Partial<BienResume>),
      categorieId: r.categorie_id,
      ...(r.categorie_code
        ? {
            categorie: {
              id: r.categorie_id,
              code: r.categorie_code,
              libelle: r.categorie_libelle ?? r.categorie_code,
            },
          }
        : {}),
      statutEtiquetage: r.statut_etiquetage as Bien['statutEtiquetage'],
      ...(r.numero_serie ? { numeroSerie: r.numero_serie } : {}),
      dateAcquisition: r.date_acquisition,
      valeurOrigine: r.valeur_origine,
      localisation:
        r.localisation_id && r.localisation_code
          ? {
              id: r.localisation_id,
              code: r.localisation_code,
              libelle: r.localisation_libelle ?? r.localisation_code,
            }
          : null,
      // Responsable du bien (liste imprimée, classement par responsable).
      ...(r.detenteur_agent_id || r.detenteur_structure_id
        ? {
            detenteur: {
              type: r.detenteur_agent_id ? ('AGENT' as const) : ('STRUCTURE' as const),
              id: (r.detenteur_agent_id ?? r.detenteur_structure_id)!,
              ...(r.detenteur_libelle ? { libelle: r.detenteur_libelle } : {}),
            },
          }
        : {}),
    };
  }

  private async charger(client: PoolClient, entiteId: string, id: string): Promise<BienDb> {
    const r = await client.query<BienDb>(
      `SELECT b.id, b.entite_id, b.code_bien, b.libelle, b.description, b.ancien_code, b.categorie_id, b.nature,
              c.code AS categorie_code, c.libelle AS categorie_libelle,
              b.statut, b.quantite::text, b.numero_serie, b.marque_id, mq.libelle AS marque_libelle,
              b.modele_id, md.libelle AS modele_libelle, b.criticite,
              b.identifiant_etiquette, b.statut_etiquetage, b.mode_entree,
              b.date_acquisition::text, b.date_mise_en_service::text, e.devise_tenue,
              b.valeur_acquisition_ht::text, b.frais_accessoires::text, b.valeur_origine::text, b.piece_entree_id,
              b.localisation_id, loc.code AS localisation_code, loc.libelle AS localisation_libelle,
              b.structure_id, st.code AS structure_code, st.libelle AS structure_libelle,
              b.detenteur_agent_id, b.detenteur_structure_id,
              CASE
                WHEN ag.id IS NOT NULL THEN trim(coalesce(ag.prenoms, '') || ' ' || coalesce(ag.nom, ''))
                WHEN st_det.id IS NOT NULL THEN st_det.libelle
                ELSE NULL
              END AS detenteur_libelle,
              b.site_id, b.bien_parent_id, b.type_lien_parent, b.verrou_comptable,
              c.type_etiquette, b.version, b.cree_le, b.cree_par, b.modifie_le, b.modifie_par,
              coalesce(b.attributs, '{}'::jsonb) AS attributs,
              b.domaine, b.declassement_acte, b.declassement_date::text, b.declassement_motif, b.declasse_le,
              b.regime_detention, b.option_levee_le::text, b.option_levee_reference, b.option_levee_prix::text
       FROM patrimoine.bien b
       JOIN referentiel.entite e ON e.id = b.entite_id
       JOIN referentiel.categorie c ON c.id = b.categorie_id
       LEFT JOIN referentiel.localisation loc ON loc.id = b.localisation_id
       LEFT JOIN referentiel.structure st ON st.id = b.structure_id
       LEFT JOIN referentiel.agent ag ON ag.id = b.detenteur_agent_id
       LEFT JOIN referentiel.structure st_det ON st_det.id = b.detenteur_structure_id
       LEFT JOIN referentiel.marque mq ON mq.id = b.marque_id
       LEFT JOIN referentiel.modele md ON md.id = b.modele_id
       WHERE b.entite_id = $1 AND b.id = $2
       FOR UPDATE OF b`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable.');
    return r.rows[0]!;
  }

  private async vue(client: PoolClient, entiteId: string, id: string): Promise<Bien> {
    const row = await this.chargerSansVerrou(client, entiteId, id);
    const dateConf =
      typeof row.attributs?.['dateConfirmationEtiquetage'] === 'string'
        ? (row.attributs['dateConfirmationEtiquetage'] as string)
        : null;
    const garantie = await client.query<{ date_fin: string; conditions: string | null }>(
      `SELECT date_fin::text, conditions FROM patrimoine.garantie WHERE bien_id = $1 ORDER BY date_fin DESC LIMIT 1`,
      [id],
    );
    // Position relevée au scan d'inventaire, valable tant que le bien est resté dans ce lieu.
    const position = await client.query<{
      latitude: number;
      longitude: number;
      precision_m: string | null;
      releve_le: Date;
    }>(
      `SELECT p.latitude::float8 AS latitude, p.longitude::float8 AS longitude,
              p.precision_m::text AS precision_m, p.releve_le
       FROM patrimoine.position_bien p
       WHERE p.entite_id = $1 AND p.bien_id = $2 AND p.localisation_id IS NOT DISTINCT FROM $3::uuid`,
      [entiteId, id, row.localisation_id],
    );
    const gps = position.rows[0];
    return {
      position: gps
        ? {
            latitude: gps.latitude,
            longitude: gps.longitude,
            precisionMetres: gps.precision_m === null ? null : Number(gps.precision_m),
            releveLe: gps.releve_le.toISOString(),
            source: 'INVENTAIRE' as const,
          }
        : null,
      id: row.id,
      entiteId: row.entite_id,
      codeBien: row.code_bien,
      ...(row.ancien_code ? { ancienCode: row.ancien_code } : {}),
      libelle: row.libelle,
      ...(row.description ? { description: row.description } : {}),
      categorieId: row.categorie_id,
      categorie: { id: row.categorie_id, code: row.categorie_code, libelle: row.categorie_libelle },
      nature: row.nature as Bien['nature'],
      statut: row.statut as Bien['statut'],
      quantite: row.quantite,
      ...(row.marque_id ? { marqueId: row.marque_id } : {}),
      ...(row.marque_libelle ? { marque: { id: row.marque_id!, libelle: row.marque_libelle } } : {}),
      ...(row.modele_id ? { modeleId: row.modele_id } : {}),
      ...(row.modele_libelle ? { modele: { id: row.modele_id!, libelle: row.modele_libelle } } : {}),
      ...(row.criticite ? { criticite: row.criticite } : {}),
      ...(row.numero_serie ? { numeroSerie: row.numero_serie } : {}),
      identifiantEtiquette: row.identifiant_etiquette,
      statutEtiquetage: row.statut_etiquetage as Bien['statutEtiquetage'],
      ...((row.type_etiquette ? { typeEtiquette: row.type_etiquette } : {}) as Partial<Bien>),
      dateConfirmationEtiquetage: dateConf,
      modeEntree: row.mode_entree as Bien['modeEntree'],
      dateAcquisition: row.date_acquisition,
      ...(row.date_mise_en_service
        ? { dateMiseEnService: row.date_mise_en_service }
        : { dateMiseEnService: null }),
      devise: row.devise_tenue as Bien['devise'],
      valeurAcquisitionHt: row.valeur_acquisition_ht,
      fraisAccessoires: row.frais_accessoires,
      valeurOrigine: row.valeur_origine,
      bienParentId: row.bien_parent_id,
      ...(row.piece_entree_id ? { pieceEntreeId: row.piece_entree_id } : {}),
      ...(row.localisation_id ? { localisationId: row.localisation_id } : {}),
      ...(row.localisation_id
        ? {
            localisation: {
              id: row.localisation_id,
              ...(row.localisation_code ? { code: row.localisation_code } : {}),
              ...(row.localisation_libelle ? { libelle: row.localisation_libelle } : {}),
            },
          }
        : { localisation: null }),
      ...(row.structure_id ? { structureId: row.structure_id } : {}),
      ...(row.structure_id
        ? {
            structure: {
              id: row.structure_id,
              ...(row.structure_code ? { code: row.structure_code } : {}),
              ...(row.structure_libelle ? { libelle: row.structure_libelle } : {}),
            },
          }
        : { structure: null }),
      detenteur: row.detenteur_agent_id
        ? {
            type: 'AGENT',
            id: row.detenteur_agent_id,
            ...(row.detenteur_libelle ? { libelle: row.detenteur_libelle } : {}),
          }
        : row.detenteur_structure_id
          ? {
              type: 'STRUCTURE',
              id: row.detenteur_structure_id,
              ...(row.detenteur_libelle ? { libelle: row.detenteur_libelle } : {}),
            }
          : null,
      ...(garantie.rows[0]
        ? {
            garantie: {
              dateFin: garantie.rows[0].date_fin,
              ...(garantie.rows[0].conditions ? { conditions: garantie.rows[0].conditions } : {}),
            },
          }
        : {}),
      regimeDetention: row.regime_detention,
      optionLevee: row.option_levee_le
        ? {
            date: row.option_levee_le,
            reference: row.option_levee_reference ?? '',
            prix: row.option_levee_prix,
          }
        : null,
      domaine: row.domaine,
      declassement:
        row.declassement_acte && row.declassement_date
          ? {
              acteReference: row.declassement_acte,
              dateActe: row.declassement_date,
              motif: row.declassement_motif,
              ...(row.declasse_le ? { declasseLe: row.declasse_le.toISOString() } : {}),
            }
          : null,
      version: row.version,
      creeLe: row.cree_le.toISOString(),
      creePar: row.cree_par,
      ...(row.modifie_le ? { modifieLe: row.modifie_le.toISOString() } : {}),
      ...(row.modifie_par ? { modifiePar: row.modifie_par } : {}),
    } as Bien;
  }

  private async chargerSansVerrou(client: PoolClient, entiteId: string, id: string): Promise<BienDb> {
    const r = await client.query<BienDb>(
      `SELECT b.id, b.entite_id, b.code_bien, b.libelle, b.description, b.ancien_code, b.categorie_id, b.nature,
              c.code AS categorie_code, c.libelle AS categorie_libelle,
              b.statut, b.quantite::text, b.numero_serie, b.marque_id, mq.libelle AS marque_libelle,
              b.modele_id, md.libelle AS modele_libelle, b.criticite,
              b.identifiant_etiquette, b.statut_etiquetage, b.mode_entree,
              b.date_acquisition::text, b.date_mise_en_service::text, e.devise_tenue,
              b.valeur_acquisition_ht::text, b.frais_accessoires::text, b.valeur_origine::text, b.piece_entree_id,
              b.localisation_id, loc.code AS localisation_code, loc.libelle AS localisation_libelle,
              b.structure_id, st.code AS structure_code, st.libelle AS structure_libelle,
              b.detenteur_agent_id, b.detenteur_structure_id,
              CASE
                WHEN ag.id IS NOT NULL THEN trim(coalesce(ag.prenoms, '') || ' ' || coalesce(ag.nom, ''))
                WHEN st_det.id IS NOT NULL THEN st_det.libelle
                ELSE NULL
              END AS detenteur_libelle,
              b.site_id, b.bien_parent_id, b.type_lien_parent, b.verrou_comptable,
              c.type_etiquette, b.version, b.cree_le, b.cree_par, b.modifie_le, b.modifie_par,
              coalesce(b.attributs, '{}'::jsonb) AS attributs,
              b.domaine, b.declassement_acte, b.declassement_date::text, b.declassement_motif, b.declasse_le,
              b.regime_detention, b.option_levee_le::text, b.option_levee_reference, b.option_levee_prix::text
       FROM patrimoine.bien b
       JOIN referentiel.entite e ON e.id = b.entite_id
       JOIN referentiel.categorie c ON c.id = b.categorie_id
       LEFT JOIN referentiel.localisation loc ON loc.id = b.localisation_id
       LEFT JOIN referentiel.structure st ON st.id = b.structure_id
       LEFT JOIN referentiel.agent ag ON ag.id = b.detenteur_agent_id
       LEFT JOIN referentiel.structure st_det ON st_det.id = b.detenteur_structure_id
       LEFT JOIN referentiel.marque mq ON mq.id = b.marque_id
       LEFT JOIN referentiel.modele md ON md.id = b.modele_id
       WHERE b.entite_id = $1 AND b.id = $2`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable.');
    return r.rows[0]!;
  }

  private async debutIdempotence(
    client: PoolClient,
    utilisateurId: string,
    cle: string,
    entiteId: string,
    route: string,
    empreinte: string,
  ): Promise<unknown | null> {
    const existante = await client.query<{
      empreinte_requete: string;
      statut: string;
      reponse: unknown;
    }>(
      `SELECT empreinte_requete, statut, reponse FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`,
      [utilisateurId, cle],
    );
    if (existante.rows[0]) {
      const ligne = existante.rows[0]!;
      if (ligne.empreinte_requete !== empreinte) {
        throw new ErreurMetier(
          'CLE_IDEMPOTENCE_REUTILISEE',
          'Cette clé d’idempotence a déjà servi pour une autre requête.',
        );
      }
      if (ligne.statut === 'EN_COURS') {
        throw new ErreurMetier('REQUETE_IDEMPOTENTE_EN_COURS', 'La requête idempotente est encore en cours.');
      }
      return ligne.reponse;
    }
    await client.query(
      `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
       VALUES ($1,$2,$3,'POST',$4,$5)`,
      [cle, utilisateurId, entiteId, route, empreinte],
    );
    return null;
  }

  private async terminerIdempotence(
    client: PoolClient,
    utilisateurId: string,
    cle: string,
    codeHttp: number,
    reponse: unknown,
  ): Promise<void> {
    await client.query(
      `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = $3, reponse = $4::jsonb
       WHERE utilisateur_id = $1 AND cle = $2`,
      [utilisateurId, cle, codeHttp, JSON.stringify(reponse)],
    );
  }

  /** Historique reconstituté (US-044 T1). */
  async historique(
    entiteId: string,
    bienId: string,
    page: number,
    taille: number,
    filtres: { types?: string[]; du?: string; au?: string } = {},
  ): Promise<PageEvenementHistorique> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.chargerSansVerrou(client, entiteId, bienId);
      const evenements: EvenementHistorique[] = [];

      const mvt = await client.query<{
        id: string;
        piece_id: string;
        type_piece: string;
        numero: string | null;
        date_effet: string;
        statut: string;
        cree_le: Date;
        initie_par: string;
        acteur_nom: string | null;
      }>(
        `SELECT lm.id::text, lm.piece_id, pm.type_piece, pm.numero, lm.date_effet::text, pm.statut,
                pm.cree_le, pm.initie_par,
                coalesce(ag.prenoms || ' ' || ag.nom, u.identifiant_externe, u.email) AS acteur_nom
         FROM mouvement.ligne_mouvement lm
         JOIN mouvement.piece_mouvement pm ON pm.id = lm.piece_id
         LEFT JOIN identite.utilisateur u ON u.id = pm.initie_par
         LEFT JOIN referentiel.agent ag ON ag.id = u.agent_id
         WHERE lm.bien_id = $1
         ORDER BY lm.date_effet DESC, pm.cree_le DESC`,
        [bienId],
      );
      for (const r of mvt.rows) {
        const type =
          r.type_piece === 'PV_PRISE_EN_CHARGE'
            ? 'AFFECTATION'
            : r.type_piece === 'BORDEREAU_TRANSFERT'
              ? 'TRANSFERT'
              : r.type_piece === 'PV_DECHARGE'
                ? 'RESTITUTION'
                : 'MODIFICATION';
        evenements.push({
          id: r.id,
          date: r.cree_le.toISOString(),
          dateEffet: r.date_effet,
          type,
          libelle: `${r.type_piece} (${r.statut})`,
          pieceType: r.type_piece,
          pieceId: r.piece_id,
          ...(r.numero ? { numeroPiece: r.numero } : {}),
          acteurId: r.initie_par,
          ...(r.acteur_nom ? { acteurNom: r.acteur_nom } : {}),
        });
      }

      const audit = await client.query<{
        id: string;
        horodatage: Date;
        action: string;
        objet_type: string;
        motif: string | null;
        utilisateur_id: string;
        acteur_nom: string | null;
        valeur_avant: unknown;
        valeur_apres: unknown;
      }>(
        `SELECT j.id::text, j.horodatage, j.action, j.objet_type, j.motif, j.utilisateur_id,
                coalesce(ag.prenoms || ' ' || ag.nom, u.identifiant_externe, u.email) AS acteur_nom,
                j.valeur_avant, j.valeur_apres
         FROM audit.journal_audit j
         LEFT JOIN identite.utilisateur u ON u.id = j.utilisateur_id
         LEFT JOIN referentiel.agent ag ON ag.id = u.agent_id
         WHERE j.entite_id = $1 AND j.objet_id = $2
           AND j.objet_type IN ('bien', 'piece_mouvement', 'correction_acquisition', 'piece_decomposition')
         ORDER BY j.horodatage DESC
         LIMIT 500`,
        [entiteId, bienId],
      );
      for (const r of audit.rows) {
        const type =
          r.action === 'CREATION'
            ? 'ENTREE'
            : r.objet_type === 'correction_acquisition'
              ? 'CORRECTION'
              : r.motif?.toLowerCase().includes('étiquette')
                ? 'ETIQUETAGE'
                : 'MODIFICATION';
        evenements.push({
          id: `audit-${r.id}`,
          date: r.horodatage.toISOString(),
          type,
          libelle: r.motif ?? `${r.action} ${r.objet_type}`,
          acteurId: r.utilisateur_id,
          ...(r.acteur_nom ? { acteurNom: r.acteur_nom } : {}),
          ...(r.valeur_avant ? { avant: r.valeur_avant as Record<string, unknown> } : {}),
          ...(r.valeur_apres ? { apres: r.valeur_apres as Record<string, unknown> } : {}),
        });
      }

      evenements.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
      let filtrés = evenements;
      if (filtres.types?.length) {
        const set = new Set(filtres.types);
        filtrés = filtrés.filter((e) => set.has(e.type));
      }
      if (filtres.du) {
        filtrés = filtrés.filter((e) => (e.dateEffet ?? e.date.slice(0, 10)) >= filtres.du!);
      }
      if (filtres.au) {
        filtrés = filtrés.filter((e) => (e.dateEffet ?? e.date.slice(0, 10)) <= filtres.au!);
      }
      const total = filtrés.length;
      const debut = (page - 1) * taille;
      return {
        donnees: filtrés.slice(debut, debut + taille),
        page,
        taille,
        total,
      };
    });
  }

  async situation(entiteId: string, bienId: string, date: string): Promise<SituationBien> {
    return this.base.avecEntites([entiteId], async (client) => {
      const bien = await this.charger(client, entiteId, bienId);
      const aff = await client.query<{
        detenteur_agent_id: string | null;
        detenteur_structure_id: string | null;
        agent_libelle: string | null;
        structure_libelle: string | null;
        localisation_id: string | null;
        localisation_libelle: string | null;
        structure_id: string | null;
        structure_code: string | null;
      }>(
        `SELECT a.detenteur_agent_id, a.detenteur_structure_id, a.localisation_id, a.structure_id,
                CASE WHEN ag.id IS NOT NULL THEN ag.prenoms || ' ' || ag.nom END AS agent_libelle,
                st.libelle AS structure_libelle,
                l.libelle AS localisation_libelle,
                s.code AS structure_code
         FROM mouvement.affectation a
         LEFT JOIN referentiel.agent ag ON ag.id = a.detenteur_agent_id
         LEFT JOIN referentiel.structure st ON st.id = a.detenteur_structure_id
         LEFT JOIN referentiel.localisation l ON l.id = a.localisation_id
         LEFT JOIN referentiel.structure s ON s.id = a.structure_id
         WHERE a.bien_id = $1
           AND a.date_debut <= $2::date
           AND (a.date_fin IS NULL OR a.date_fin >= $2::date)
         ORDER BY a.date_debut DESC
         LIMIT 1`,
        [bienId, date],
      );
      const a = aff.rows[0];
      return {
        bienId,
        date,
        statut: bien.statut as SituationBien['statut'],
        ...(a?.localisation_id
          ? {
              localisation: {
                id: a.localisation_id,
                ...(a.localisation_libelle ? { libelle: a.localisation_libelle } : {}),
              },
            }
          : bien.localisation_id
            ? { localisation: { id: bien.localisation_id } }
            : { localisation: null }),
        ...(a?.structure_id
          ? {
              structure: {
                id: a.structure_id,
                ...(a.structure_code ? { code: a.structure_code } : {}),
                ...(a.structure_libelle ? { libelle: a.structure_libelle } : {}),
              },
            }
          : { structure: null }),
        detenteur: a?.detenteur_agent_id
          ? {
              type: 'AGENT',
              id: a.detenteur_agent_id,
              ...(a.agent_libelle ? { libelle: a.agent_libelle } : {}),
            }
          : a?.detenteur_structure_id
            ? {
                type: 'STRUCTURE',
                id: a.detenteur_structure_id,
                ...(a.structure_libelle ? { libelle: a.structure_libelle } : {}),
              }
            : null,
      };
    });
  }
}

function normaliserScan(valeur: string): string {
  const t = valeur.trim();
  const prefixe = t.match(/^SIGP:(.+)$/i);
  return (prefixe?.[1] ?? t).toUpperCase();
}
