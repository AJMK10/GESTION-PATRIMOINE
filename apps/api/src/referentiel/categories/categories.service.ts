import { Inject, Injectable } from '@nestjs/common';
import type {
  Categorie,
  CreationCategorie,
  ModificationCategorie,
  PageCategorie,
  ParametresComptablesCategorie,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';

type Niveau = 'FAMILLE' | 'SOUS_FAMILLE' | 'CATEGORIE';
type Methode = 'LINEAIRE' | 'DEGRESSIF' | 'UNITES_OEUVRE' | 'NON_AMORTISSABLE';

interface LigneCategorie {
  id: string;
  entite_id: string;
  parent_id: string | null;
  code: string;
  libelle: string;
  niveau: Niveau;
  type_bien: string;
  nature_defaut: string;
  mode_gestion: string;
  unite: string;
  type_etiquette: string;
  code_nomenclature_cmat: string | null;
  actif: boolean;
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
}

interface LigneParam {
  id: string;
  categorie_id: string;
  date_effet: string;
  seuil_immobilisation: string | null;
  compte_immobilisation: string | null;
  compte_amortissement: string | null;
  compte_dotation: string | null;
  compte_depreciation: string | null;
  tva_recuperable: boolean;
  statut: string;
  initie_par: string;
  methode_comptable: Methode | null;
  duree_comptable: number | null;
  methode_fiscale: Methode | null;
  duree_fiscale: number | null;
  unite_oeuvre: string | null;
  unites_totales: string | null;
}

const SELECT = `SELECT id, entite_id, parent_id, code, libelle, niveau, type_bien, nature_defaut,
       mode_gestion, unite, type_etiquette, code_nomenclature_cmat, actif, version,
       cree_le, cree_par, modifie_le, modifie_par
FROM referentiel.categorie`;

const PARENT_ATTENDU: Record<Exclude<Niveau, 'FAMILLE'>, Niveau> = {
  SOUS_FAMILLE: 'FAMILLE',
  CATEGORIE: 'SOUS_FAMILLE',
};

/** Nomenclature et paramètres comptables (US-012, RG-REF-01, RG-DRT-01). */
@Injectable()
export class CategoriesService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async lister(
    entiteId: string,
    filtres: {
      page: number;
      taille: number;
      q?: string;
      statut?: string;
      parentId?: string;
      niveau?: string;
      utilisable?: boolean;
    },
  ): Promise<PageCategorie> {
    return this.base.avecEntites([entiteId], async (client) => {
      const clauses = ['c.entite_id = $1'];
      const valeurs: unknown[] = [entiteId];
      if (filtres.statut === 'ACTIF') clauses.push('c.actif');
      if (filtres.statut === 'INACTIF') clauses.push('NOT c.actif');
      if (filtres.parentId) {
        valeurs.push(filtres.parentId);
        clauses.push(`c.parent_id = $${valeurs.length}`);
      }
      if (filtres.niveau) {
        valeurs.push(filtres.niveau);
        clauses.push(`c.niveau = $${valeurs.length}`);
      }
      if (filtres.q) {
        valeurs.push(`%${filtres.q}%`);
        clauses.push(`(c.code ILIKE $${valeurs.length} OR c.libelle ILIKE $${valeurs.length})`);
      }
      if (filtres.utilisable === true) {
        clauses.push(
          `c.actif AND EXISTS (
             SELECT 1 FROM referentiel.parametre_comptable_categorie p
             WHERE p.categorie_id = c.id AND p.statut = 'VALIDE')`,
        );
      }
      const ou = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM referentiel.categorie c WHERE ${ou}`,
        valeurs,
      );
      valeurs.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const liste = await client.query<LigneCategorie>(
        `SELECT c.id, c.entite_id, c.parent_id, c.code, c.libelle, c.niveau, c.type_bien, c.nature_defaut,
                c.mode_gestion, c.unite, c.type_etiquette, c.code_nomenclature_cmat, c.actif, c.version,
                c.cree_le, c.cree_par, c.modifie_le, c.modifie_par
         FROM referentiel.categorie c
         WHERE ${ou}
         ORDER BY c.code
         LIMIT $${valeurs.length - 1} OFFSET $${valeurs.length}`,
        valeurs,
      );
      return {
        donnees: await Promise.all(liste.rows.map((l) => this.versCategorie(client, l))),
        page: filtres.page,
        taille: filtres.taille,
        total: Number(total.rows[0]?.n ?? 0),
      };
    });
  }

  async lire(entiteId: string, id: string): Promise<Categorie> {
    return this.base.avecEntites([entiteId], async (client) =>
      this.versCategorie(client, await this.charger(client, entiteId, id)),
    );
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    corps: CreationCategorie,
    contexte: ContexteTrace,
  ): Promise<Categorie> {
    return this.base.avecEntites([entiteId], async (client) => {
      const code = corps.code.trim().toUpperCase();
      if (!/^[A-Z0-9]{1,10}$/.test(code)) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Le code catégorie doit être alphanumérique (1 à 10).');
      }
      let parent: LigneCategorie | null = null;
      if (corps.niveau === 'FAMILLE') {
        if (corps.parentId) throw new ErreurMetier('REQUETE_INVALIDE', 'Une famille n’a pas de parent.');
      } else {
        if (!corps.parentId) throw new ErreurMetier('REQUETE_INVALIDE', 'Le parent est obligatoire.');
        parent = await this.charger(client, entiteId, corps.parentId);
        if (parent.niveau !== PARENT_ATTENDU[corps.niveau]) {
          throw new ErreurMetier(
            'REQUETE_INVALIDE',
            `Une ${corps.niveau} doit être rattachée à une ${PARENT_ATTENDU[corps.niveau]}.`,
          );
        }
        if (!parent.actif) throw new ErreurMetier('REQUETE_INVALIDE', 'Le parent doit être actif.');
      }
      const typeBien = corps.typeBien ?? parent?.type_bien;
      const nature = corps.natureParDefaut ?? parent?.nature_defaut;
      if (!typeBien || !nature) {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          'typeBien et natureParDefaut sont obligatoires (ou hérités du parent).',
        );
      }
      let creee: LigneCategorie;
      try {
        const resultat = await client.query<{ id: string }>(
          `INSERT INTO referentiel.categorie
             (entite_id, parent_id, code, libelle, niveau, type_bien, nature_defaut, mode_gestion, unite, type_etiquette, cree_par)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           RETURNING id`,
          [
            entiteId,
            parent?.id ?? null,
            code,
            corps.libelle.trim(),
            corps.niveau,
            typeBien,
            nature,
            corps.gestion ?? parent?.mode_gestion ?? 'UNITE',
            corps.unite ?? parent?.unite ?? 'UNITE',
            corps.typeEtiquette ?? parent?.type_etiquette ?? 'QR',
            utilisateurId,
          ],
        );
        creee = await this.charger(client, entiteId, resultat.rows[0]!.id);
      } catch (erreur) {
        if (erreur instanceof Error && 'code' in erreur && erreur.code === '23505') {
          throw new ErreurMetier('DOUBLON', 'Ce code est déjà utilisé dans l’entité.');
        }
        throw erreur;
      }
      const dto = await this.versCategorie(client, creee);
      await this.journal.insererCreation(
        client,
        entiteId,
        utilisateurId,
        'categorie',
        creee.id,
        dto,
        contexte,
      );
      return dto;
    });
  }

  async modifier(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    patch: ModificationCategorie,
    contexte: ContexteTrace,
  ): Promise<Categorie> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      await client.query(
        `UPDATE referentiel.categorie SET
           libelle = coalesce($2, libelle),
           type_etiquette = coalesce($3, type_etiquette),
           unite = coalesce($4, unite),
           code_nomenclature_cmat = coalesce($5, code_nomenclature_cmat),
           modifie_le = clock_timestamp(), modifie_par = $6, version = version + 1
         WHERE id = $1`,
        [
          id,
          patch.libelle?.trim() ?? null,
          patch.typeEtiquette ?? null,
          patch.unite ?? null,
          patch.codeNomenclatureMatieres ?? null,
          utilisateurId,
        ],
      );
      const apres = await this.charger(client, entiteId, id);
      const avantDto = await this.versCategorie(client, avant);
      const apresDto = await this.versCategorie(client, apres);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'categorie',
        id,
        avantDto,
        apresDto,
        contexte,
      );
      return apresDto;
    });
  }

  async desactiver(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    motif: string,
    contexte: ContexteTrace,
  ): Promise<Categorie> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (!avant.actif) throw new ErreurMetier('TRANSITION_INTERDITE', 'Cette catégorie est déjà inactive.');
      const enfants = await client.query<{ code: string }>(
        `SELECT code FROM referentiel.categorie WHERE parent_id = $1 AND actif ORDER BY code`,
        [id],
      );
      if (enfants.rowCount) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          `Désactivez d’abord les nœuds enfants : ${enfants.rows.map((e) => e.code).join(', ')}`,
        );
      }
      await client.query(
        `UPDATE referentiel.categorie
         SET actif = false, modifie_le = clock_timestamp(), modifie_par = $2, version = version + 1
         WHERE id = $1`,
        [id, utilisateurId],
      );
      const apres = await this.charger(client, entiteId, id);
      const avantDto = await this.versCategorie(client, avant);
      const apresDto = await this.versCategorie(client, apres);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'categorie',
        id,
        avantDto,
        apresDto,
        contexte,
        motif,
      );
      return apresDto;
    });
  }

  async soumettreParametres(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    params: ParametresComptablesCategorie,
    contexte: ContexteTrace,
  ): Promise<Categorie> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.verrouiller(client, entiteId, id, versionAttendue);
      this.controlerComptes(params);
      this.controlerPlan(params.planComptable.methode, params.planComptable.dureeMois);
      if (params.planFiscal) this.controlerPlan(params.planFiscal.methode, params.planFiscal.dureeMois);
      const uo = await this.uniteOeuvre(client, entiteId, params);
      const dateEffet = params.dateEffet ?? new Date().toISOString().slice(0, 10);

      await client.query(
        `UPDATE referentiel.parametre_comptable_categorie
         SET statut = 'REJETE', modifie_le = clock_timestamp(), modifie_par = $2
         WHERE categorie_id = $1 AND statut = 'SOUMIS'`,
        [id, utilisateurId],
      );

      const cree = await client.query<{ id: string }>(
        `INSERT INTO referentiel.parametre_comptable_categorie
           (entite_id, categorie_id, date_effet, seuil_immobilisation, compte_immobilisation, compte_amortissement,
            compte_dotation, compte_depreciation, tva_recuperable, statut, initie_par, cree_par)
         VALUES ($1,$2,$3::date,$4::numeric,$5,$6,$7,$8,$9,'SOUMIS',$10,$10)
         RETURNING id`,
        [
          entiteId,
          id,
          dateEffet,
          params.seuilImmobilisation,
          params.compteImmobilisation ?? null,
          params.compteAmortissement ?? null,
          params.compteDotation ?? null,
          params.compteDepreciation ?? null,
          params.tvaRecuperable ?? true,
          utilisateurId,
        ],
      );
      const paramId = cree.rows[0]!.id;
      await client.query(
        `INSERT INTO referentiel.parametre_plan_categorie
           (entite_id, parametre_categorie_id, type_plan, methode, duree_mois, unite_oeuvre_id, unites_totales, cree_par)
         VALUES ($1,$2,'COMPTABLE',$3,$4,$6,$7::numeric,$5)`,
        [
          entiteId,
          paramId,
          params.planComptable.methode,
          params.planComptable.dureeMois ?? null,
          utilisateurId,
          params.planComptable.methode === 'UNITES_OEUVRE' ? uo.id : null,
          params.planComptable.methode === 'UNITES_OEUVRE' ? uo.total : null,
        ],
      );
      if (params.planFiscal) {
        await client.query(
          `INSERT INTO referentiel.parametre_plan_categorie
             (entite_id, parametre_categorie_id, type_plan, methode, duree_mois, unite_oeuvre_id, unites_totales, cree_par)
           VALUES ($1,$2,'FISCAL',$3,$4,$6,$7::numeric,$5)`,
          [
            entiteId,
            paramId,
            params.planFiscal.methode,
            params.planFiscal.dureeMois ?? null,
            utilisateurId,
            params.planFiscal.methode === 'UNITES_OEUVRE' ? uo.id : null,
            params.planFiscal.methode === 'UNITES_OEUVRE' ? uo.total : null,
          ],
        );
      }
      await client.query(
        `UPDATE referentiel.categorie
         SET modifie_le = clock_timestamp(), modifie_par = $2, version = version + 1
         WHERE id = $1`,
        [id, utilisateurId],
      );
      const apres = await this.charger(client, entiteId, id);
      const dto = await this.versCategorie(client, apres);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'categorie',
        id,
        { statutParametresComptables: 'A_SAISIR' },
        { statutParametresComptables: 'EN_ATTENTE_VALIDATION', parametres: params },
        contexte,
      );
      return dto;
    });
  }

  async validerParametres(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    commentaire: string | null,
    contexte: ContexteTrace,
  ): Promise<Categorie> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.verrouiller(client, entiteId, id, versionAttendue);
      const soumis = await client.query<LigneParam>(
        `SELECT p.id, p.categorie_id, p.date_effet::text, p.seuil_immobilisation::text, p.compte_immobilisation,
                p.compte_amortissement, p.compte_dotation, p.compte_depreciation, p.tva_recuperable, p.statut, p.initie_par,
                NULL::text AS methode_comptable, NULL::int AS duree_comptable,
                NULL::text AS methode_fiscale, NULL::int AS duree_fiscale
         FROM referentiel.parametre_comptable_categorie p
         WHERE p.categorie_id = $1 AND p.statut = 'SOUMIS'
         ORDER BY p.cree_le DESC
         LIMIT 1
         FOR UPDATE OF p`,
        [id],
      );
      const ligne = soumis.rows[0];
      if (!ligne)
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Aucun paramètre comptable en attente de validation.');
      if (ligne.initie_par === utilisateurId) {
        throw new ErreurMetier('SEPARATION_DES_TACHES', 'L’auteur des paramètres ne peut pas les valider.', {
          regle: 'RG-DRT-01',
        });
      }
      if (ligne.seuil_immobilisation === null) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Le seuil d’immobilisation est obligatoire pour valider.');
      }
      await client.query(
        `UPDATE referentiel.parametre_comptable_categorie
         SET statut = 'REMPLACE', modifie_le = clock_timestamp(), modifie_par = $2
         WHERE categorie_id = $1 AND statut = 'VALIDE'`,
        [id, utilisateurId],
      );
      await client.query(
        `UPDATE referentiel.parametre_comptable_categorie
         SET statut = 'VALIDE', valide_par = $2, valide_le = clock_timestamp(), motif = $3,
             modifie_le = clock_timestamp(), modifie_par = $2, version = version + 1
         WHERE id = $1`,
        [ligne.id, utilisateurId, commentaire],
      );
      await client.query(
        `UPDATE referentiel.categorie
         SET modifie_le = clock_timestamp(), modifie_par = $2, version = version + 1
         WHERE id = $1`,
        [id, utilisateurId],
      );
      const apres = await this.charger(client, entiteId, id);
      const dto = await this.versCategorie(client, apres);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'categorie',
        id,
        { statutParametresComptables: 'EN_ATTENTE_VALIDATION' },
        { statutParametresComptables: 'VALIDES' },
        contexte,
        commentaire,
      );
      return dto;
    });
  }

  private controlerComptes(params: ParametresComptablesCategorie): void {
    if (params.compteImmobilisation && !/^2[0-9A-Z]{0,19}$/i.test(params.compteImmobilisation)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Le compte d’immobilisation doit appartenir à la classe 2.');
    }
    if (params.compteAmortissement && !/^28[0-9A-Z]{0,18}$/i.test(params.compteAmortissement)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Le compte d’amortissement doit appartenir à la classe 28.');
    }
    if (params.compteDepreciation && !/^29[0-9A-Z]{0,18}$/i.test(params.compteDepreciation)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Le compte de dépréciation doit appartenir à la classe 29.');
    }
  }

  /** Unité d'œuvre et total attendu, obligatoires dès qu'un plan de la catégorie suit cette méthode. */
  private async uniteOeuvre(
    client: PoolClient,
    entiteId: string,
    params: ParametresComptablesCategorie,
  ): Promise<{ id: string | null; total: string | null }> {
    const utilise =
      params.planComptable.methode === 'UNITES_OEUVRE' || params.planFiscal?.methode === 'UNITES_OEUVRE';
    if (!utilise) return { id: null, total: null };
    const total = params.unitesTotales;
    if (!total || !/^\d{1,15}(\.\d{1,3})?$/.test(total) || Number(total) <= 0) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'Indiquez le nombre total d’unités attendu sur la vie d’un bien (ex. 300000 km).',
      );
    }
    const unite = await client.query<{ id: string }>(
      `SELECT id FROM referentiel.valeur_referentiel
       WHERE type_referentiel = 'UNITE_OEUVRE' AND code = $2 AND actif
         AND (entite_id IS NULL OR entite_id = $1)
       ORDER BY entite_id NULLS LAST LIMIT 1`,
      [entiteId, params.uniteOeuvre ?? ''],
    );
    if (!unite.rows[0]) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Unité d’œuvre inconnue (KM, HEURE, CYCLE ou UNITE).');
    }
    return { id: unite.rows[0].id, total };
  }

  private controlerPlan(methode: Methode, dureeMois?: number): void {
    if (methode !== 'NON_AMORTISSABLE' && (dureeMois === undefined || dureeMois <= 0)) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'La durée d’utilité est obligatoire sauf méthode non amortissable.',
      );
    }
  }

  private async chargerParam(
    client: PoolClient,
    categorieId: string,
    statut: 'VALIDE' | 'SOUMIS',
  ): Promise<LigneParam | null> {
    const resultat = await client.query<LigneParam>(
      `SELECT p.id, p.categorie_id, p.date_effet::text, p.seuil_immobilisation::text, p.compte_immobilisation,
              p.compte_amortissement, p.compte_dotation, p.compte_depreciation, p.tva_recuperable, p.statut, p.initie_par,
              pc.methode AS methode_comptable, pc.duree_mois AS duree_comptable,
              pf.methode AS methode_fiscale, pf.duree_mois AS duree_fiscale,
              (SELECT v.code FROM referentiel.valeur_referentiel v
               WHERE v.id = coalesce(pc.unite_oeuvre_id, pf.unite_oeuvre_id)) AS unite_oeuvre,
              coalesce(pc.unites_totales, pf.unites_totales)::text AS unites_totales
       FROM referentiel.parametre_comptable_categorie p
       LEFT JOIN referentiel.parametre_plan_categorie pc ON pc.parametre_categorie_id = p.id AND pc.type_plan = 'COMPTABLE'
       LEFT JOIN referentiel.parametre_plan_categorie pf ON pf.parametre_categorie_id = p.id AND pf.type_plan = 'FISCAL'
       WHERE p.categorie_id = $1 AND p.statut = $2
       ORDER BY p.date_effet DESC, p.cree_le DESC
       LIMIT 1`,
      [categorieId, statut],
    );
    return resultat.rows[0] ?? null;
  }

  private async parametresEffectifs(
    client: PoolClient,
    ligne: LigneCategorie,
  ): Promise<{
    valides: ParametresComptablesCategorie | undefined;
    proposes: ParametresComptablesCategorie | null;
    statut: 'A_SAISIR' | 'EN_ATTENTE_VALIDATION' | 'VALIDES';
    herites: boolean;
  }> {
    const proposes = await this.chargerParam(client, ligne.id, 'SOUMIS');
    let valides = await this.chargerParam(client, ligne.id, 'VALIDE');
    let herites = false;
    if (!valides && ligne.parent_id) {
      const chaine = await client.query<{ id: string }>(
        `WITH RECURSIVE ascendants AS (
           SELECT id, parent_id FROM referentiel.categorie WHERE id = $1
           UNION ALL
           SELECT c.id, c.parent_id FROM referentiel.categorie c JOIN ascendants a ON c.id = a.parent_id
         )
         SELECT id FROM ascendants`,
        [ligne.parent_id],
      );
      for (const noeud of chaine.rows) {
        valides = await this.chargerParam(client, noeud.id, 'VALIDE');
        if (valides) {
          herites = true;
          break;
        }
      }
    }
    return {
      valides: valides ? this.versParametres(valides) : undefined,
      proposes: proposes ? this.versParametres(proposes) : null,
      statut: proposes ? 'EN_ATTENTE_VALIDATION' : valides ? 'VALIDES' : 'A_SAISIR',
      herites,
    };
  }

  private versParametres(ligne: LigneParam): ParametresComptablesCategorie {
    return {
      seuilImmobilisation: ligne.seuil_immobilisation ?? '0',
      devise: 'XOF',
      ...(ligne.compte_immobilisation ? { compteImmobilisation: ligne.compte_immobilisation } : {}),
      ...(ligne.compte_amortissement ? { compteAmortissement: ligne.compte_amortissement } : {}),
      ...(ligne.compte_dotation ? { compteDotation: ligne.compte_dotation } : {}),
      ...(ligne.compte_depreciation ? { compteDepreciation: ligne.compte_depreciation } : {}),
      tvaRecuperable: ligne.tva_recuperable,
      planComptable: {
        methode: ligne.methode_comptable ?? 'LINEAIRE',
        ...(ligne.duree_comptable !== null ? { dureeMois: ligne.duree_comptable } : {}),
      },
      ...(ligne.methode_fiscale
        ? {
            planFiscal: {
              methode: ligne.methode_fiscale,
              ...(ligne.duree_fiscale !== null ? { dureeMois: ligne.duree_fiscale } : {}),
            },
          }
        : {}),
      ...(ligne.unite_oeuvre ? { uniteOeuvre: ligne.unite_oeuvre } : {}),
      ...(ligne.unites_totales ? { unitesTotales: String(Number(ligne.unites_totales)) } : {}),
      dateEffet: ligne.date_effet,
    };
  }

  private async versCategorie(client: PoolClient, ligne: LigneCategorie): Promise<Categorie> {
    const params = await this.parametresEffectifs(client, ligne);
    return {
      id: ligne.id,
      entiteId: ligne.entite_id,
      code: ligne.code,
      libelle: ligne.libelle,
      niveau: ligne.niveau,
      parentId: ligne.parent_id,
      typeBien: ligne.type_bien as Categorie['typeBien'],
      natureParDefaut: ligne.nature_defaut as Categorie['natureParDefaut'],
      gestion: ligne.mode_gestion as Categorie['gestion'],
      unite: ligne.unite,
      typeEtiquette:
        ligne.type_etiquette === 'AUCUNE' ? 'QR' : (ligne.type_etiquette as Categorie['typeEtiquette']),
      ...(ligne.code_nomenclature_cmat ? { codeNomenclatureMatieres: ligne.code_nomenclature_cmat } : {}),
      ...(params.valides?.planComptable.dureeMois !== undefined
        ? { dureeUtiliteMois: params.valides.planComptable.dureeMois }
        : {}),
      ...(params.valides ? { parametresComptables: params.valides } : {}),
      parametresComptablesProposes: params.proposes,
      statutParametresComptables: params.statut,
      // Indique si les paramètres validés viennent d'un ascendant (US-012 héritage).
      ...(params.herites ? { parametresHerites: true } : {}),
      utilisable: ligne.actif && !!params.valides,
      statut: ligne.actif ? 'ACTIF' : 'INACTIF',
      version: ligne.version,
      creeLe: ligne.cree_le.toISOString(),
      creePar: ligne.cree_par,
      ...(ligne.modifie_le ? { modifieLe: ligne.modifie_le.toISOString() } : {}),
      ...(ligne.modifie_par ? { modifiePar: ligne.modifie_par } : {}),
    };
  }

  private async verrouiller(
    client: PoolClient,
    entiteId: string,
    id: string,
    versionAttendue: number,
  ): Promise<LigneCategorie> {
    const ligne = await this.charger(client, entiteId, id, true);
    if (ligne.version !== versionAttendue) {
      throw new ErreurMetier('VERSION_PERIMEE', 'Cet élément a été modifié entre-temps. Rechargez-le.');
    }
    return ligne;
  }

  private async charger(
    client: PoolClient,
    entiteId: string,
    id: string,
    pourMiseAJour = false,
  ): Promise<LigneCategorie> {
    const resultat = await client.query<LigneCategorie>(
      `${SELECT} WHERE id = $1 AND entite_id = $2${pourMiseAJour ? ' FOR UPDATE' : ''}`,
      [id, entiteId],
    );
    const ligne = resultat.rows[0];
    if (!ligne) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Catégorie introuvable.');
    return ligne;
  }
}
