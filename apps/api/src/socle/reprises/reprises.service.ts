import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type { PageReprise, Reprise, TacheAsynchrone } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { BaseDeDonnees } from '../base-de-donnees.service.js';
import { NumerotationService } from '../numerotation/numerotation.service.js';
import type { ContexteTrace } from '../audit/journal.service.js';
import { estEnValidationSimple } from '../validation-simple.js';
import { trouverCategorie, trouverLieu, type CategorieConnue, type LieuConnu } from './correspondances.js';
import { lireFichierReprise, normaliser, normaliserDate, normaliserMontant } from './lecture-fichier.js';
import { normaliserCodeClient } from '../../referentiel/parametres/masque-code.service.js';

const NOMS_CHAMPS: Record<string, string> = {
  libelle: 'Nom',
  categorie: 'Catégorie',
  localisation: 'Lieu',
  ancienCode: 'Code',
  dateAcquisition: 'Date d’achat',
  valeur: 'Valeur',
  cumul: 'Amortissements cumulés',
  duree: 'Durée restante',
  statut: 'Statut',
};

/** Crée un lieu d'un simple nom (service du module « démarrage », résolu à l'exécution). */
interface CreateurDeLieu {
  ajouterLieu(
    entiteId: string,
    utilisateurId: string,
    libelle: string,
    contexte: ContexteTrace,
  ): Promise<{ id: string; code: string }>;
}

type StatutApi = Reprise['statut'];

const STATUT_API: Record<string, StatutApi> = {
  TELEVERSE: 'DEPOSEE',
  CONTROLE: 'CONTROLEE',
  EN_VALIDATION: 'RAPPROCHEE',
  VALIDE: 'TOTAUX_VALIDES',
  INTEGRE: 'CHARGEE',
  REJETE: 'ECHOUEE',
  ANNULE: 'ECHOUEE',
};

/** Reprise patrimoniale (US-031 T1). */
@Injectable()
export class ReprisesService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
    @Inject(ModuleRef) private readonly modules: ModuleRef,
  ) {}

  async lister(entiteId: string, page: number, taille: number): Promise<PageReprise> {
    return this.base.avecEntites([entiteId], async (client) => {
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM socle.import_lot
         WHERE entite_id = $1 AND type_import = 'BIEN_REPRISE'`,
        [entiteId],
      );
      const rows = await client.query(
        `SELECT * FROM socle.import_lot
         WHERE entite_id = $1 AND type_import = 'BIEN_REPRISE'
         ORDER BY cree_le DESC
         LIMIT $2 OFFSET $3`,
        [entiteId, taille, (page - 1) * taille],
      );
      return {
        donnees: rows.rows.map((r) => this.map(r as Record<string, unknown>)),
        page,
        taille,
        total: Number(total.rows[0]?.n ?? 0),
      };
    });
  }

  async lire(entiteId: string, id: string): Promise<Reprise> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT * FROM socle.import_lot
         WHERE entite_id = $1 AND id = $2 AND type_import = 'BIEN_REPRISE'`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Reprise introuvable.');
      return this.map(r.rows[0] as Record<string, unknown>);
    });
  }

  /** Rapport des lignes rejetées après contrôle à blanc (US-031). */
  async rapport(
    entiteId: string,
    id: string,
  ): Promise<{
    lignesValides: number;
    rejets: { ligne: number; colonne?: string; message: string }[];
    informations: { ligne: number; message: string }[];
  }> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.lot(client, entiteId, id);
      const stats = await client.query<{ valides: string; rejets: string }>(
        `SELECT
           count(*) FILTER (WHERE statut = 'VALIDE')::text AS valides,
           count(*) FILTER (WHERE statut = 'REJETE')::text AS rejets
         FROM socle.import_bien WHERE lot_id = $1`,
        [id],
      );
      const lignes = await client.query<{ numero_ligne: number; colonne: string | null; message: string }>(
        `SELECT numero_ligne, colonne, message FROM socle.import_rejet
         WHERE lot_id = $1 ORDER BY numero_ligne LIMIT 200`,
        [id],
      );
      const decisions = await client.query<{
        numero_ligne: number;
        libelle: string | null;
        fait: boolean;
        a_creer: string | null;
        modele: string | null;
        approchee: boolean;
        categorie: string | null;
        lieu: string | null;
        code_double: string | null;
      }>(
        `SELECT ib.numero_ligne, ib.libelle, ib.statut = 'INTEGRE' AS fait,
                ib.attributs->>'categorieACreer' AS a_creer,
                m.libelle AS modele,
                coalesce((ib.attributs->>'categorieApprochee')::boolean, false) AS approchee,
                c.libelle AS categorie,
                ib.attributs->>'lieuACreer' AS lieu,
                ib.attributs->>'codeEnDouble' AS code_double
         FROM socle.import_bien ib
         LEFT JOIN referentiel.categorie m ON m.entite_id = ib.entite_id AND m.code = ib.attributs->>'categorieModele'
         LEFT JOIN referentiel.categorie c ON c.entite_id = ib.entite_id AND c.code = ib.code_categorie
         WHERE ib.lot_id = $1 AND ib.statut IN ('VALIDE', 'INTEGRE')
         ORDER BY ib.numero_ligne LIMIT 500`,
        [id],
      );
      const informations: { ligne: number; message: string }[] = [];
      for (const d of decisions.rows) {
        const bien = d.libelle ? `${d.libelle} : ` : '';
        const cree = d.fait ? 'créé' : 'sera créé';
        if (d.a_creer) {
          informations.push({
            ligne: d.numero_ligne,
            message: `${bien}catégorie « ${d.a_creer} » ${cree}e avec les comptes et la durée de « ${d.modele ?? '—'} ».`,
          });
        } else if (d.approchee && d.categorie) {
          informations.push({
            ligne: d.numero_ligne,
            message: `${bien}pas de catégorie dans le fichier, classé dans « ${d.categorie} » d’après son nom.`,
          });
        }
        if (d.lieu) {
          informations.push({ ligne: d.numero_ligne, message: `${bien}lieu « ${d.lieu} » ${cree}.` });
        }
        if (d.code_double) {
          informations.push({
            ligne: d.numero_ligne,
            message: `${bien}le code « ${d.code_double} » est déjà utilisé : SIGP attribue un autre code (le vôtre reste cherchable).`,
          });
        }
      }
      return {
        lignesValides: Number(stats.rows[0]?.valides ?? 0),
        informations,
        rejets: lignes.rows.map((l) => ({
          ligne: l.numero_ligne,
          ...(l.colonne ? { colonne: l.colonne } : {}),
          message: l.message,
        })),
      };
    });
  }

  async deposer(
    entiteId: string,
    utilisateurId: string,
    depot: { fichier: Buffer; nomFichier: string; dateReprise: string; commentaire?: string },
    cleIdempotence: string,
  ): Promise<TacheAsynchrone> {
    const { lignes, colonnesReconnues } = await lireFichierReprise(depot.fichier, depot.nomFichier);
    const empreinte = createHash('sha256').update(depot.fichier).digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      if (lignes.length === 0) {
        throw new ErreurMetier('FICHIER_REFUSE', 'Le fichier ne contient aucune ligne de données.');
      }
      if (lignes.length > 100_000) {
        throw new ErreurMetier('IMPORT_TROP_VOLUMINEUX', 'La limite est de 100 000 lignes (Q-44).', {
          regle: 'Q-44',
        });
      }

      const existant = await client.query<{ id: string }>(
        `SELECT id FROM socle.import_lot
         WHERE entite_id = $1 AND type_import = 'BIEN_REPRISE' AND empreinte_sha256 = $2
           AND statut NOT IN ('REJETE', 'ANNULE')`,
        [entiteId, empreinte],
      );
      if (existant.rows[0]) {
        throw new ErreurMetier('DOUBLON', 'Ce fichier de reprise a déjà été déposé.');
      }

      const totaux = {
        dateReprise: depot.dateReprise,
        commentaire: depot.commentaire ?? null,
        cleIdempotence,
      };
      const lot = await client.query<{ id: string }>(
        `INSERT INTO socle.import_lot
           (entite_id, type_import, nom_fichier, empreinte_sha256, nb_lignes, mode, statut,
            totaux_controle, initie_par, cree_par)
         VALUES ($1, 'BIEN_REPRISE', $2, $3, $4, 'SIMULATION', 'TELEVERSE', $5::jsonb, $6, $6)
         RETURNING id`,
        [entiteId, depot.nomFichier, empreinte, lignes.length, JSON.stringify(totaux), utilisateurId],
      );
      const lotId = lot.rows[0]!.id;

      for (const ligne of lignes) {
        const c = ligne.champs;
        const duree = c.duree ? Number(normaliserMontant(c.duree)) : null;
        await client.query(
          `INSERT INTO socle.import_bien
             (entite_id, lot_id, numero_ligne, ancien_code, libelle, code_categorie, code_localisation,
              date_acquisition, valeur_origine, cumul_amortissements, duree_restante_mois, statut_cible, statut)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8::date,$9::numeric,$10::numeric,$11::int,$12,'A_CONTROLER')`,
          [
            entiteId,
            lotId,
            ligne.numero,
            c.ancienCode?.slice(0, 60) || null,
            c.libelle?.slice(0, 300) || null,
            c.categorie || null,
            c.localisation || null,
            (c.dateAcquisition && normaliserDate(c.dateAcquisition)) || depot.dateReprise,
            c.valeur ? normaliserMontant(c.valeur) : null,
            c.cumul ? normaliserMontant(c.cumul) : null,
            duree !== null && Number.isFinite(duree) ? Math.round(duree) : null,
            (c.statut ?? '').toUpperCase().replace(/\s+/g, '_') === 'EN_STOCK' ? 'EN_STOCK' : 'EN_SERVICE',
          ],
        );
      }
      const reconnues = colonnesReconnues.map((k) => NOMS_CHAMPS[k] ?? k).join(', ');

      const tache = await client.query<{
        id: string;
        entite_id: string;
        type_tache: string;
        statut: string;
        progression: number;
        resultat: unknown;
        demande_par: string;
        demande_le: Date;
        demarre_le: Date | null;
        termine_le: Date | null;
      }>(
        `INSERT INTO socle.tache_asynchrone
           (entite_id, type_tache, parametres, demande_par, statut, progression, demarre_le, termine_le, resultat)
         VALUES ($1, 'REPRISE', $2::jsonb, $3, 'TERMINEE', 100, now(), now(), $4::jsonb)
         RETURNING id, entite_id, type_tache, statut, progression, resultat, demande_par, demande_le, demarre_le, termine_le`,
        [
          entiteId,
          JSON.stringify({ repriseId: lotId }),
          utilisateurId,
          JSON.stringify({
            message: `${lignes.length} ligne(s) lue(s). Colonnes reconnues : ${reconnues}.`,
            ressourceType: 'Reprise',
            ressourceId: lotId,
          }),
        ],
      );
      await client.query(
        `UPDATE socle.import_lot
         SET totaux_controle = totaux_controle || $2::jsonb
         WHERE id = $1`,
        [lotId, JSON.stringify({ tacheId: tache.rows[0]!.id })],
      );
      return mapTache(tache.rows[0]!);
    });
  }

  async controlerABlanc(
    entiteId: string,
    utilisateurId: string,
    id: string,
    versionAttendue: number,
  ): Promise<TacheAsynchrone> {
    return this.base.avecEntites([entiteId], async (client) => {
      const lot = await this.lot(client, entiteId, id);
      if (Number(lot['version']) + 1 !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_VERSION', 'Version obsolète, relisez la reprise.');
      }
      if (String(lot['statut']) !== 'TELEVERSE' && String(lot['statut']) !== 'CONTROLE') {
        throw new ErreurMetier(
          'TRANSITION_INVALIDE',
          'Contrôle à blanc possible uniquement sur une reprise déposée.',
        );
      }

      const lignes = await client.query<Record<string, unknown>>(
        `SELECT * FROM socle.import_bien WHERE lot_id = $1 ORDER BY numero_ligne`,
        [id],
      );
      // Espace sans aucune catégorie : on installe d'abord les catégories usuelles (V092), sinon
      // aucune ligne ne trouverait de catégorie ni de modèle comptable pour en créer une.
      const kitInstalle = (
        await client.query<{ installe: boolean }>(
          `SELECT saas.assurer_categories_usuelles($1, $2) AS installe`,
          [entiteId, utilisateurId],
        )
      ).rows[0]?.installe;
      const categories = (
        await client.query<CategorieConnue>(
          `SELECT id, code, libelle FROM referentiel.categorie WHERE entite_id = $1 AND actif AND niveau = 'CATEGORIE' ORDER BY code`,
          [entiteId],
        )
      ).rows;
      const lieux = (
        await client.query<LieuConnu>(
          `SELECT id, code, libelle FROM referentiel.localisation
           WHERE entite_id = $1 AND statut = 'ACTIF'
           ORDER BY (niveau = 'LOCAL') DESC, libelle`,
          [entiteId],
        )
      ).rows;
      const codesPris = new Set(
        (
          await client.query<{ code: string }>(
            `SELECT upper(code_bien) AS code FROM patrimoine.bien WHERE entite_id = $1`,
            [entiteId],
          )
        ).rows.map((r) => r.code),
      );
      await client.query(`DELETE FROM socle.import_rejet WHERE lot_id = $1`, [id]);
      let valides = 0;
      let rejets = 0;
      for (const l of lignes.rows) {
        const attributs = (l['attributs'] ?? {}) as Record<string, unknown>;
        // Texte d'origine du fichier, conservé au 1er contrôle (le code est ensuite remplacé).
        const texteCategorie =
          (attributs['categorieTexte'] as string | undefined) ?? (l['code_categorie'] as string | null);
        const texteLieu =
          (attributs['lieuTexte'] as string | undefined) ?? (l['code_localisation'] as string | null);
        const libelle = l['libelle'] as string | null;
        const erreurs: { colonne: string; message: string }[] = [];
        if (!libelle) erreurs.push({ colonne: 'Nom', message: 'Nom du bien manquant.' });
        const { categorie, aCreer, modele, approchee } = trouverCategorie(
          categories,
          texteCategorie,
          libelle,
        );
        if (!categorie && !(aCreer && modele)) {
          erreurs.push({
            colonne: 'Catégorie',
            message: categories.length
              ? `Catégorie « ${texteCategorie ?? ''} » inconnue. Catégories possibles : ${categories
                  .map((c) => c.libelle)
                  .join(', ')}.`
              : 'Aucune catégorie active dans votre espace : créez-en une dans Nomenclature, puis recontrôlez.',
          });
        }
        const lieu = trouverLieu(lieux, texteLieu);
        const ok = erreurs.length === 0;
        // Code du client déjà utilisé (dans SIGP ou plus haut dans le fichier) : SIGP en attribuera un autre.
        const codeClient = normaliserCodeClient(l['ancien_code'] as string | null);
        let codeEnDouble: string | null = null;
        if (codeClient && ok) {
          if (codesPris.has(codeClient.toUpperCase())) codeEnDouble = codeClient;
          else codesPris.add(codeClient.toUpperCase());
        }
        if (ok) valides += 1;
        else rejets += 1;
        await client.query(
          `UPDATE socle.import_bien
           SET statut = $2, code_categorie = $3, code_localisation = $4, attributs = attributs || $5::jsonb
           WHERE id = $1`,
          [
            l['id'],
            ok ? 'VALIDE' : 'REJETE',
            categorie?.code ?? null,
            lieu?.code ?? null,
            JSON.stringify({
              categorieTexte: texteCategorie,
              lieuTexte: texteLieu,
              categorieApprochee: approchee && !!categorie,
              categorieACreer: aCreer && modele ? aCreer : null,
              categorieModele: aCreer && modele ? modele.code : null,
              lieuACreer: !lieu && texteLieu ? texteLieu : null,
              codeEnDouble,
            }),
          ],
        );
        for (const e of erreurs) {
          await client.query(
            `INSERT INTO socle.import_rejet (entite_id, lot_id, numero_ligne, colonne, code_erreur, message)
             VALUES ($1,$2,$3,$4,'CONTROLE',$5)`,
            [entiteId, id, l['numero_ligne'], e.colonne, `${libelle ? `${libelle} : ` : ''}${e.message}`],
          );
        }
      }

      await client.query(
        `UPDATE socle.import_lot
         SET statut = 'CONTROLE', nb_valides = $2, nb_rejets = $3,
             modifie_le = now(), modifie_par = $4, version = version + 1
         WHERE id = $1`,
        [id, valides, rejets, utilisateurId],
      );

      const tache = await client.query<{
        id: string;
        entite_id: string;
        type_tache: string;
        statut: string;
        progression: number;
        resultat: unknown;
        demande_par: string;
        demande_le: Date;
        demarre_le: Date | null;
        termine_le: Date | null;
      }>(
        `INSERT INTO socle.tache_asynchrone
           (entite_id, type_tache, parametres, demande_par, statut, progression, demarre_le, termine_le, resultat)
         VALUES ($1,'REPRISE',$2::jsonb,$3,'TERMINEE',100,now(),now(),$4::jsonb)
         RETURNING id, entite_id, type_tache, statut, progression, resultat, demande_par, demande_le, demarre_le, termine_le`,
        [
          entiteId,
          JSON.stringify({ repriseId: id }),
          utilisateurId,
          JSON.stringify({
            message: `Contrôle : ${valides} valides, ${rejets} rejets${
              kitInstalle
                ? '. Votre espace n’avait aucune catégorie : les catégories usuelles ont été ajoutées (comptes à faire vérifier par votre comptable, dans Nomenclature).'
                : ''
            }`,
            ressourceType: 'Reprise',
            ressourceId: id,
          }),
        ],
      );
      return mapTache(tache.rows[0]!);
    });
  }

  async validerTotaux(
    entiteId: string,
    utilisateurId: string,
    id: string,
    versionAttendue: number,
  ): Promise<Reprise> {
    return this.base.avecEntites([entiteId], async (client) => {
      const lot = await this.lot(client, entiteId, id);
      if (Number(lot['version']) + 1 !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_VERSION', 'Version obsolète, relisez la reprise.');
      }
      if (String(lot['statut']) !== 'CONTROLE' && String(lot['statut']) !== 'EN_VALIDATION') {
        throw new ErreurMetier('TRANSITION_INVALIDE', 'Validation des totaux après contrôle à blanc.');
      }
      if (Number(lot['nb_valides']) < 1) {
        throw new ErreurMetier('REGLE_VIOLEE', 'Aucune ligne valide à charger.');
      }
      // La personne qui a déposé le fichier valide elle-même ses totaux (comme en validation
      // simple) : le lot est alors marqué auto_valide, ce qui le trace dans la piste d'audit.
      const simple = await estEnValidationSimple(client, entiteId);
      const auteur = String(lot['initie_par']) === utilisateurId;
      // Sinon, double validation : initiateur ≠ métier ≠ comptable, quand un second valideur existe.
      const second =
        simple || auteur
          ? undefined
          : (
              await client.query<{ id: string }>(
                `SELECT u.id
                 FROM identite.utilisateur u
                 JOIN identite.attribution_profil a ON a.utilisateur_id = u.id AND a.statut = 'ACTIVE'
                   AND (a.date_fin IS NULL OR a.date_fin >= CURRENT_DATE)
                 JOIN identite.profil p ON p.id = a.profil_id
                 JOIN identite.perimetre_attribution pe ON pe.attribution_id = a.id AND pe.entite_id = $1
                 WHERE p.code IN ('DIRECTEUR_FINANCIER', 'COMPTABLE', 'DIRECTEUR_PATRIMOINE')
                   AND u.id <> $2::uuid AND u.id <> $3::uuid
                   AND u.statut = 'ACTIF'
                 ORDER BY CASE p.code WHEN 'DIRECTEUR_FINANCIER' THEN 0 WHEN 'COMPTABLE' THEN 1 ELSE 2 END
                 LIMIT 1`,
                [entiteId, utilisateurId, String(lot['initie_par'])],
              )
            ).rows[0];
      const autoValide = !second;
      const numero = await this.numeros.prochain(client, entiteId, 'REP', String(new Date().getFullYear()));
      await client.query(
        `UPDATE socle.import_lot
         SET statut = 'VALIDE',
             totaux_controle = totaux_controle || $2::jsonb,
             valide_metier_par = $3,
             valide_comptable_par = $4,
             auto_valide = $5,
             valide_le = now(),
             modifie_le = now(), modifie_par = $3, version = version + 1
         WHERE id = $1`,
        [
          id,
          JSON.stringify({ numero: `REP-${numero}` }),
          utilisateurId,
          second?.id ?? utilisateurId,
          autoValide,
        ],
      );
      return this.map((await this.lot(client, entiteId, id)) as Record<string, unknown>);
    });
  }

  async charger(
    entiteId: string,
    utilisateurId: string,
    id: string,
    versionAttendue: number,
    contexte: ContexteTrace,
  ): Promise<TacheAsynchrone> {
    await this.creerLieuxManquants(entiteId, utilisateurId, id, contexte);
    return this.base.avecEntites([entiteId], async (client) => {
      const lot = await this.lot(client, entiteId, id);
      if (Number(lot['version']) + 1 !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_VERSION', 'Version obsolète, relisez la reprise.');
      }
      if (String(lot['statut']) !== 'VALIDE') {
        throw new ErreurMetier('TRANSITION_INVALIDE', 'Chargement après validation des totaux.');
      }
      const totaux = (lot['totaux_controle'] ?? {}) as Record<string, unknown>;
      const dateReprise = String(totaux['dateReprise'] ?? new Date().toISOString().slice(0, 10));

      const lignes = await client.query<Record<string, unknown>>(
        `SELECT * FROM socle.import_bien WHERE lot_id = $1 AND statut = 'VALIDE' ORDER BY numero_ligne`,
        [id],
      );
      const { MasqueCodeService } = await import('../../referentiel/parametres/masque-code.service.js');
      const { PlansAmortissementService } = await import('../../comptabilite/plans-amortissement.service.js');
      const masques = this.modules.get(MasqueCodeService, { strict: false });
      const plans = this.modules.get(PlansAmortissementService, { strict: false });
      const premiereDotation = await this.premiereDotation(client, entiteId);

      // Catégories écrites dans le fichier mais absentes : créées une fois chacune.
      const categoriesCreees = new Map<string, string>();
      for (const l of lignes.rows) {
        const a = (l['attributs'] ?? {}) as Record<string, unknown>;
        const nom = a['categorieACreer'] as string | null | undefined;
        const modele = a['categorieModele'] as string | null | undefined;
        if (!nom || !modele || l['code_categorie']) continue;
        const cle = normaliser(nom);
        if (!categoriesCreees.has(cle)) {
          categoriesCreees.set(cle, await this.creerCategorie(client, entiteId, utilisateurId, nom, modele));
        }
        l['code_categorie'] = categoriesCreees.get(cle);
      }

      let crees = 0;
      let sansPlan = 0;
      let codesRepris = 0;
      let codesRemplaces = 0;
      for (const l of lignes.rows) {
        const cat = await client.query<{
          id: string;
          nature_defaut: string;
          seuil: string | null;
          duree: number | null;
          methode: string | null;
        }>(
          `SELECT c.id, c.nature_defaut, p.seuil_immobilisation::text AS seuil, pl.duree_mois AS duree, pl.methode
           FROM referentiel.categorie c
           LEFT JOIN LATERAL (
             SELECT id, seuil_immobilisation FROM referentiel.parametre_comptable_categorie
             WHERE categorie_id = c.id AND statut = 'VALIDE' ORDER BY date_effet DESC LIMIT 1
           ) p ON true
           LEFT JOIN referentiel.parametre_plan_categorie pl
             ON pl.parametre_categorie_id = p.id AND pl.type_plan = 'COMPTABLE'
           WHERE c.entite_id = $1 AND c.code = $2`,
          [entiteId, l['code_categorie']],
        );
        const c = cat.rows[0];
        if (!c) continue;
        let localisationId: string | null = null;
        let siteId: string | null = null;
        if (l['code_localisation']) {
          const loc = await client.query<{ id: string; site_id: string | null }>(
            `SELECT id, site_id FROM referentiel.localisation WHERE entite_id = $1 AND code = $2`,
            [entiteId, l['code_localisation']],
          );
          localisationId = loc.rows[0]?.id ?? null;
          siteId = loc.rows[0]?.site_id ?? localisationId;
        }
        const dateAcq =
          l['date_acquisition'] instanceof Date
            ? l['date_acquisition'].toISOString().slice(0, 10)
            : String(l['date_acquisition'] ?? dateReprise).slice(0, 10);
        const aValoriser = l['valeur_origine'] == null || Number(l['valeur_origine']) <= 0;
        const valeur = aValoriser ? '0.00' : Number(l['valeur_origine']).toFixed(2);
        // Même règle qu'un bien ajouté à la main (RG-BIEN-01) : immobilisation si la valeur atteint le
        // seuil de la catégorie et que le bien dure plus d'un an (ou n'est pas amortissable).
        const durable = c.methode === 'NON_AMORTISSABLE' || (c.duree ?? 0) > 12;
        const nature =
          c.seuil === null
            ? c.nature_defaut || 'IMMOBILISATION'
            : aValoriser || (Number(valeur) >= Number(c.seuil) && durable)
              ? 'IMMOBILISATION'
              : 'FAIBLE_VALEUR';
        // Le code du client (étiquettes déjà posées, ancien registre) devient le code du bien s'il est
        // libre ; sinon SIGP en génère un et le code du client reste cherchable comme ancien code.
        const codeClient = await masques.codeClientLibre(client, entiteId, l['ancien_code'] as string | null);
        if (codeClient) codesRepris += 1;
        else if (l['ancien_code']) codesRemplaces += 1;
        const codeBien =
          codeClient ??
          (await masques.genererCodeBien(client, entiteId, {
            categorieId: c.id,
            annee: dateAcq.slice(0, 4),
          }));
        const statut = String(l['statut_cible'] ?? 'EN_SERVICE');
        const bien = await client.query<{ id: string }>(
          `INSERT INTO patrimoine.bien
             (entite_id, code_bien, ancien_code, libelle, categorie_id, nature, origine_creation, mode_entree,
              statut, date_acquisition, date_mise_en_service, valeur_origine, valeur_acquisition_ht,
              a_valoriser, localisation_id, site_id, cree_par)
           VALUES ($1,$2,$3,$4,$5,$6,'REPRISE_INITIALE','REPRISE_INITIALE',$7,$8::date,$8::date,$9::numeric,$9::numeric,
                   $10,$11,$12,$13)
           RETURNING id`,
          [
            entiteId,
            codeBien,
            l['ancien_code'] ? String(l['ancien_code']) : null,
            String(l['libelle']),
            c.id,
            nature,
            statut,
            dateAcq,
            valeur,
            aValoriser,
            localisationId,
            siteId,
            utilisateurId,
          ],
        );
        const bienId = bien.rows[0]!.id;
        crees += 1;
        if (!aValoriser && c.seuil !== null) {
          // Plan d'amortissement de reprise : les annuités passées avant la première période ouverte
          // sont reprises en cumul ; SIGP calcule les dotations suivantes.
          await plans.creerPourMiseEnService(client, entiteId, bienId, dateAcq, utilisateurId, {
            premiereDotation,
          });
          if (l['cumul_amortissements'] != null) {
            // Cumul déjà comptabilisé, fourni par le fichier : il prime sur le cumul recalculé.
            await client.query(
              `UPDATE comptabilite.plan_amortissement
               SET cumul_initial = least($2::numeric, base_amortissable)
               WHERE bien_id = $1 AND courant AND type_plan = 'COMPTABLE'`,
              [bienId, String(l['cumul_amortissements'])],
            );
          }
        } else if (!aValoriser) {
          sansPlan += 1;
        }
        await client.query(
          `UPDATE socle.import_bien SET statut = 'INTEGRE', bien_cree_id = $2, code_categorie = $3 WHERE id = $1`,
          [l['id'], bienId, l['code_categorie']],
        );
      }
      const bilan = [
        `${crees} bien(s) créé(s)`,
        codesRepris ? `${codesRepris} avec votre propre code` : '',
        codesRemplaces ? `${codesRemplaces} code(s) déjà utilisé(s), remplacé(s) par un code SIGP` : '',
        categoriesCreees.size
          ? `${categoriesCreees.size} catégorie(s) créée(s), comptes SYSCOHADA à confirmer par le comptable`
          : '',
        sansPlan ? `${sansPlan} bien(s) sans règle d’amortissement validée` : '',
      ]
        .filter(Boolean)
        .join(' · ');

      await client.query(
        `UPDATE socle.import_lot
         SET statut = 'INTEGRE', integre_le = now(), mode = 'DEFINITIF',
             modifie_le = now(), modifie_par = $2, version = version + 1
         WHERE id = $1`,
        [id, utilisateurId],
      );

      const tache = await client.query<{
        id: string;
        entite_id: string;
        type_tache: string;
        statut: string;
        progression: number;
        resultat: unknown;
        demande_par: string;
        demande_le: Date;
        demarre_le: Date | null;
        termine_le: Date | null;
      }>(
        `INSERT INTO socle.tache_asynchrone
           (entite_id, type_tache, parametres, demande_par, statut, progression, demarre_le, termine_le, resultat)
         VALUES ($1,'REPRISE',$2::jsonb,$3,'TERMINEE',100,now(),now(),$4::jsonb)
         RETURNING id, entite_id, type_tache, statut, progression, resultat, demande_par, demande_le, demarre_le, termine_le`,
        [
          entiteId,
          JSON.stringify({ repriseId: id }),
          utilisateurId,
          JSON.stringify({
            message: bilan,
            ressourceType: 'Reprise',
            ressourceId: id,
          }),
        ],
      );
      return mapTache(tache.rows[0]!);
    });
  }

  /**
   * Nouvelle catégorie à partir du nom écrit dans le fichier. Elle reprend la famille, le type et les
   * règles comptables (comptes SYSCOHADA, seuil, durée, méthode) de la catégorie modèle la plus proche.
   * Les règles sont validées pour que le bien soit amorti tout de suite ; le motif invite le comptable
   * à les confirmer.
   */
  private async creerCategorie(
    client: PoolClient,
    entiteId: string,
    utilisateurId: string,
    libelle: string,
    codeModele: string,
  ): Promise<string> {
    const base =
      normaliser(libelle)
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 6) || 'CAT';
    let code = base;
    for (let n = 2; ; n += 1) {
      const pris = await client.query(
        `SELECT 1 FROM referentiel.categorie WHERE entite_id = $1 AND code = $2`,
        [entiteId, code],
      );
      if (!pris.rows[0]) break;
      code = `${base}${n}`.slice(0, 10);
    }
    const cree = await client.query<{ id: string }>(
      `INSERT INTO referentiel.categorie
         (entite_id, parent_id, code, libelle, niveau, type_bien, nature_defaut, mode_gestion, unite,
          type_etiquette, cree_par)
       SELECT entite_id, parent_id, $3, $4, 'CATEGORIE', type_bien, nature_defaut, mode_gestion, unite,
              type_etiquette, $5
       FROM referentiel.categorie WHERE entite_id = $1 AND code = $2
       RETURNING id`,
      [entiteId, codeModele, code, libelle, utilisateurId],
    );
    const categorieId = cree.rows[0]!.id;
    const param = await client.query<{ id: string }>(
      `INSERT INTO referentiel.parametre_comptable_categorie
         (entite_id, categorie_id, date_effet, seuil_immobilisation, compte_immobilisation,
          compte_amortissement, compte_dotation, statut, initie_par, valide_par, valide_le, motif, cree_par)
       SELECT p.entite_id, $3, p.date_effet, p.seuil_immobilisation, p.compte_immobilisation,
              p.compte_amortissement, p.compte_dotation, 'VALIDE', $4,
              '00000000-0000-0000-0000-000000000001', now(),
              'Créée par l''import des biens sur le modèle de « ' || c.libelle || ' » — à confirmer par le comptable.',
              $4
       FROM referentiel.parametre_comptable_categorie p
       JOIN referentiel.categorie c ON c.id = p.categorie_id
       WHERE p.entite_id = $1 AND c.code = $2 AND p.statut = 'VALIDE'
       ORDER BY p.date_effet DESC LIMIT 1
       RETURNING id`,
      [entiteId, codeModele, categorieId, utilisateurId],
    );
    if (param.rows[0]) {
      await client.query(
        `INSERT INTO referentiel.parametre_plan_categorie
           (entite_id, parametre_categorie_id, type_plan, methode, duree_mois, cree_par)
         SELECT pl.entite_id, $2, pl.type_plan, pl.methode, pl.duree_mois, $3
         FROM referentiel.parametre_plan_categorie pl
         WHERE pl.parametre_categorie_id = (
           SELECT p.id FROM referentiel.parametre_comptable_categorie p
           JOIN referentiel.categorie c ON c.id = p.categorie_id
           WHERE p.entite_id = $1 AND c.code = $4 AND p.statut = 'VALIDE'
           ORDER BY p.date_effet DESC LIMIT 1)`,
        [entiteId, param.rows[0].id, utilisateurId, codeModele],
      );
    }
    return code;
  }

  /** Début de la première période encore à calculer (même règle que l'ajout d'un bien). */
  private async premiereDotation(client: PoolClient, entiteId: string): Promise<string> {
    const r = await client.query<{ debut: string }>(
      `SELECT to_char(greatest(
         coalesce(
           (SELECT min(date_debut) FROM comptabilite.periode WHERE entite_id = $1 AND statut = 'OUVERTE'),
           date_trunc('year', current_date)::date
         ),
         (SELECT max(date_fin) + 1 FROM comptabilite.traitement_dotation
           WHERE entite_id = $1 AND type_plan = 'COMPTABLE' AND mode = 'DEFINITIF' AND statut = 'TERMINE')
       ), 'YYYY-MM-DD') AS debut`,
      [entiteId],
    );
    return r.rows[0]!.debut;
  }

  /** Lieux écrits dans le fichier mais absents de l'espace : créés par leur nom (niveau bureau). */
  private async creerLieuxManquants(
    entiteId: string,
    utilisateurId: string,
    id: string,
    contexte: ContexteTrace,
  ): Promise<void> {
    const noms = await this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{ nom: string }>(
        `SELECT DISTINCT attributs->>'lieuACreer' AS nom FROM socle.import_bien
         WHERE lot_id = $1 AND statut = 'VALIDE' AND code_localisation IS NULL
           AND coalesce(attributs->>'lieuACreer', '') <> ''`,
        [id],
      );
      return r.rows.map((x) => x.nom);
    });
    if (noms.length === 0) return;
    const { DemarrageService } = await import('../../demarrage/demarrage.service.js');
    const createur = this.modules.get(DemarrageService, { strict: false }) as CreateurDeLieu;
    for (const nom of noms) {
      const lieu = await createur.ajouterLieu(entiteId, utilisateurId, nom.slice(0, 150), contexte);
      await this.base.avecEntites([entiteId], (client) =>
        client.query(
          `UPDATE socle.import_bien SET code_localisation = $3
           WHERE lot_id = $1 AND statut = 'VALIDE' AND code_localisation IS NULL AND attributs->>'lieuACreer' = $2`,
          [id, nom, lieu.code],
        ),
      );
    }
  }

  private async lot(client: PoolClient, entiteId: string, id: string): Promise<Record<string, unknown>> {
    const r = await client.query(
      `SELECT * FROM socle.import_lot
       WHERE entite_id = $1 AND id = $2 AND type_import = 'BIEN_REPRISE'`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Reprise introuvable.');
    return r.rows[0] as Record<string, unknown>;
  }

  private map(r: Record<string, unknown>): Reprise {
    const totaux = (r['totaux_controle'] ?? {}) as Record<string, unknown>;
    const dateReprise =
      typeof totaux['dateReprise'] === 'string'
        ? totaux['dateReprise']
        : r['cree_le'] instanceof Date
          ? r['cree_le'].toISOString().slice(0, 10)
          : new Date().toISOString().slice(0, 10);
    return {
      id: String(r['id']),
      entiteId: String(r['entite_id']),
      numero: totaux['numero'] != null ? String(totaux['numero']) : null,
      dateReprise,
      statut: STATUT_API[String(r['statut'])] ?? 'DEPOSEE',
      nombreLignes: Number(r['nb_lignes'] ?? 0),
      lignesValides: Number(r['nb_valides'] ?? 0),
      lignesRejetees: Number(r['nb_rejets'] ?? 0),
      totaux: [],
      initiateurId: String(r['initie_par']),
      valideurTotauxId: r['valide_comptable_par'] != null ? String(r['valide_comptable_par']) : null,
      tacheAsynchroneId: totaux['tacheId'] != null ? String(totaux['tacheId']) : null,
      version: Number(r['version'] ?? 0) + 1,
    };
  }
}

function mapTache(r: {
  id: string;
  entite_id: string;
  type_tache: string;
  statut: string;
  progression: number;
  resultat: unknown;
  demande_par: string;
  demande_le: Date;
  demarre_le: Date | null;
  termine_le: Date | null;
}): TacheAsynchrone {
  const resultat = (r.resultat ?? null) as {
    message?: string;
    ressourceType?: string;
    ressourceId?: string;
  } | null;
  return {
    id: r.id,
    type: 'REPRISE',
    statut: (r.statut === 'EN_ECHEC' ? 'ECHOUEE' : r.statut) as TacheAsynchrone['statut'],
    progression: r.progression,
    ...(resultat?.message ? { message: resultat.message } : {}),
    entiteId: r.entite_id,
    demandeurId: r.demande_par,
    creeLe: r.demande_le.toISOString(),
    debuteLe: r.demarre_le?.toISOString() ?? null,
    termineLe: r.termine_le?.toISOString() ?? null,
    ...(resultat?.ressourceId
      ? {
          resultat: {
            ressourceType: resultat.ressourceType,
            ressourceId: resultat.ressourceId,
            lien: `/api/v1/reprises/${resultat.ressourceId}`,
          },
        }
      : {}),
  };
}
