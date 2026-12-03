import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { PageReprise, Reprise, TacheAsynchrone } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { BaseDeDonnees } from '../base-de-donnees.service.js';
import { NumerotationService } from '../numerotation/numerotation.service.js';
import { analyserCsv, champ } from '../imports/csv.js';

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
  ): Promise<{ lignesValides: number; rejets: { ligne: number; colonne?: string; message: string }[] }> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.lot(client, entiteId, id);
      const stats = await client.query<{ valides: string; rejets: string }>(
        `SELECT
           count(*) FILTER (WHERE statut = 'VALIDE')::text AS valides,
           count(*) FILTER (WHERE statut = 'REJETE')::text AS rejets
         FROM socle.import_bien WHERE lot_id = $1`,
        [id],
      );
      const lignes = await client.query<{
        numero_ligne: number;
        libelle: string | null;
        ancien_code: string | null;
        code_categorie: string | null;
        code_localisation: string | null;
      }>(
        `SELECT numero_ligne, libelle, ancien_code, code_categorie, code_localisation
         FROM socle.import_bien
         WHERE lot_id = $1 AND statut = 'REJETE'
         ORDER BY numero_ligne
         LIMIT 100`,
        [id],
      );
      return {
        lignesValides: Number(stats.rows[0]?.valides ?? 0),
        rejets: lignes.rows.map((l) => ({
          ligne: l.numero_ligne,
          colonne: l.code_categorie ? 'categorie' : l.code_localisation ? 'localisation' : 'ligne',
          message: `Ligne rejetée${l.libelle ? ` — ${l.libelle}` : ''}${l.ancien_code ? ` [${l.ancien_code}]` : ''}`,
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
    if (!depot.nomFichier.toLowerCase().endsWith('.csv')) {
      throw new ErreurMetier('FICHIER_REFUSE', 'Seuls les fichiers CSV sont acceptés.');
    }
    const empreinte = createHash('sha256').update(depot.fichier).digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const texte = depot.fichier.toString('utf8');
      const { lignes } = analyserCsv(texte);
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
        const libelle = champ(ligne.valeurs, 'libelle', 'designation', 'intitule');
        const codeCat = champ(ligne.valeurs, 'code_categorie', 'categorie', 'codecategorie');
        const codeLoc = champ(ligne.valeurs, 'code_localisation', 'localisation', 'codelocalisation');
        const ancien = champ(ligne.valeurs, 'ancien_code', 'anciencode', 'code');
        const dateAcq =
          champ(ligne.valeurs, 'date_acquisition', 'dateacquisition', 'date_acq') || depot.dateReprise;
        const valeur = champ(ligne.valeurs, 'valeur_origine', 'valeur', 'valeurorigine') || null;
        const cumul = champ(ligne.valeurs, 'cumul_amortissements', 'cumul') || null;
        const duree = champ(ligne.valeurs, 'duree_restante_mois', 'duree') || null;
        const statutCible = (champ(ligne.valeurs, 'statut_cible', 'statut') || 'EN_SERVICE').toUpperCase();
        await client.query(
          `INSERT INTO socle.import_bien
             (entite_id, lot_id, numero_ligne, ancien_code, libelle, code_categorie, code_localisation,
              date_acquisition, valeur_origine, cumul_amortissements, duree_restante_mois, statut_cible, statut)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8::date,$9::numeric,$10::numeric,$11::int,$12,'A_CONTROLER')`,
          [
            entiteId,
            lotId,
            ligne.numero,
            ancien || null,
            libelle || null,
            codeCat || null,
            codeLoc || null,
            dateAcq,
            valeur,
            cumul,
            duree ? Number(duree) : null,
            statutCible === 'EN_STOCK' ? 'EN_STOCK' : 'EN_SERVICE',
          ],
        );
      }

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
          JSON.stringify({ message: 'Dépôt terminé', ressourceType: 'Reprise', ressourceId: lotId }),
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
      let valides = 0;
      let rejets = 0;
      for (const l of lignes.rows) {
        const erreurs: string[] = [];
        if (!l['libelle']) erreurs.push('libelle manquant');
        if (!l['code_categorie']) erreurs.push('catégorie manquante');
        else {
          const cat = await client.query(
            `SELECT id FROM referentiel.categorie WHERE entite_id = $1 AND code = $2 AND actif`,
            [entiteId, l['code_categorie']],
          );
          if (!cat.rows[0]) erreurs.push('catégorie inconnue');
        }
        if (l['code_localisation']) {
          const loc = await client.query(
            `SELECT id FROM referentiel.localisation WHERE entite_id = $1 AND code = $2 AND statut = 'ACTIF'`,
            [entiteId, l['code_localisation']],
          );
          if (!loc.rows[0]) erreurs.push('localisation inconnue');
        }
        if (!l['date_acquisition']) erreurs.push('date acquisition manquante');
        const ok = erreurs.length === 0;
        if (ok) valides += 1;
        else rejets += 1;
        await client.query(`UPDATE socle.import_bien SET statut = $2 WHERE id = $1`, [
          l['id'],
          ok ? 'VALIDE' : 'REJETE',
        ]);
        if (!ok) {
          await client.query(
            `INSERT INTO socle.import_rejet (entite_id, lot_id, numero_ligne, colonne, code_erreur, message)
             VALUES ($1,$2,$3,NULL,'CONTROLE',$4)`,
            [entiteId, id, l['numero_ligne'], erreurs.join('; ')],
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
            message: `Contrôle : ${valides} valides, ${rejets} rejets`,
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
      if (String(lot['initie_par']) === utilisateurId) {
        throw new ErreurMetier(
          'SEPARATION_DES_FONCTIONS',
          'Le déposant ne peut pas valider les totaux (SoD).',
        );
      }
      if (Number(lot['nb_valides']) < 1) {
        throw new ErreurMetier('REGLE_VIOLEE', 'Aucune ligne valide à charger.');
      }
      // Double validation SoD : initiateur ≠ métier ≠ comptable
      const second = await client.query<{ id: string }>(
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
      );
      if (!second.rows[0]) {
        throw new ErreurMetier(
          'SEPARATION_DES_FONCTIONS',
          'Un second valideur (DAF/comptable/DPAT) est requis pour clôturer la double validation.',
        );
      }
      const numero = await this.numeros.prochain(client, entiteId, 'REP', String(new Date().getFullYear()));
      await client.query(
        `UPDATE socle.import_lot
         SET statut = 'VALIDE',
             totaux_controle = totaux_controle || $2::jsonb,
             valide_metier_par = $3,
             valide_comptable_par = $4,
             valide_le = now(),
             modifie_le = now(), modifie_par = $3, version = version + 1
         WHERE id = $1`,
        [id, JSON.stringify({ numero: `REP-${numero}` }), utilisateurId, second.rows[0].id],
      );
      return this.map((await this.lot(client, entiteId, id)) as Record<string, unknown>);
    });
  }

  async charger(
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
      if (String(lot['statut']) !== 'VALIDE') {
        throw new ErreurMetier('TRANSITION_INVALIDE', 'Chargement après validation des totaux.');
      }
      const totaux = (lot['totaux_controle'] ?? {}) as Record<string, unknown>;
      const dateReprise = String(totaux['dateReprise'] ?? new Date().toISOString().slice(0, 10));

      const lignes = await client.query<Record<string, unknown>>(
        `SELECT * FROM socle.import_bien WHERE lot_id = $1 AND statut = 'VALIDE' ORDER BY numero_ligne`,
        [id],
      );
      let crees = 0;
      for (const l of lignes.rows) {
        const cat = await client.query<{ id: string; nature_defaut: string }>(
          `SELECT id, nature_defaut FROM referentiel.categorie WHERE entite_id = $1 AND code = $2`,
          [entiteId, l['code_categorie']],
        );
        if (!cat.rows[0]) continue;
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
        const codeBien =
          (l['ancien_code'] ? String(l['ancien_code']) : null) ??
          `REP-${String(l['numero_ligne']).padStart(5, '0')}-${randomUUID().slice(0, 4)}`;
        const valeur = l['valeur_origine'] != null ? String(l['valeur_origine']) : '0';
        const aValoriser = Number(valeur) <= 0;
        const statut = String(l['statut_cible'] ?? 'EN_SERVICE');
        const bien = await client.query<{ id: string }>(
          `INSERT INTO patrimoine.bien
             (entite_id, code_bien, ancien_code, libelle, categorie_id, nature, origine_creation, mode_entree,
              statut, date_acquisition, date_mise_en_service, valeur_origine, valeur_acquisition_ht,
              a_valoriser, localisation_id, site_id, cree_par)
           VALUES ($1,$2,$3,$4,$5,$6,'REPRISE_INITIALE','REPRISE_INITIALE',$7,$8::date,$8::date,$9::numeric,$9::numeric,
                   $10,$11,$12,$13)
           ON CONFLICT (entite_id, code_bien) DO NOTHING
           RETURNING id`,
          [
            entiteId,
            codeBien,
            l['ancien_code'] ? String(l['ancien_code']) : null,
            String(l['libelle']),
            cat.rows[0].id,
            cat.rows[0].nature_defaut || 'IMMOBILISATION',
            statut,
            l['date_acquisition'] instanceof Date
              ? l['date_acquisition'].toISOString().slice(0, 10)
              : String(l['date_acquisition'] ?? dateReprise).slice(0, 10),
            valeur,
            aValoriser,
            localisationId,
            siteId,
            utilisateurId,
          ],
        );
        if (bien.rows[0]) {
          crees += 1;
          await client.query(
            `UPDATE socle.import_bien SET statut = 'INTEGRE', bien_cree_id = $2 WHERE id = $1`,
            [l['id'], bien.rows[0].id],
          );
        }
      }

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
            message: `${crees} bien(s) créé(s)`,
            ressourceType: 'Reprise',
            ressourceId: id,
          }),
        ],
      );
      return mapTache(tache.rows[0]!);
    });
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
