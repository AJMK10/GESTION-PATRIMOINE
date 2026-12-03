import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type {
  Commande,
  CreationCommande,
  CreationLigneCommande,
  LigneCommande,
  ModificationCommande,
  PageCommande,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';

type StatutCommande = Commande['statut'];

interface LigneCmdDb {
  id: string;
  designation: string;
  categorie_id: string;
  quantite_commandee: string;
  prix_unitaire_ht: string;
  quantite_acceptee: string;
  soldee: boolean;
  motif_solde: string | null;
  mode_gestion: string;
}

interface CmdDb {
  id: string;
  entite_id: string;
  type_engagement: string;
  numero: string;
  date_commande: string;
  fournisseur_id: string;
  devise: string;
  centre_cout: string | null;
  projet_id: string | null;
  source_financement: string | null;
  statut: StatutCommande;
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
}

const SELECT_CMD = `SELECT c.id, c.entite_id, te.code AS type_engagement, c.numero, c.date_commande::text,
       c.fournisseur_id, c.devise, cc.code AS centre_cout, c.projet_id,
       sf.code AS source_financement, c.statut, c.version, c.cree_le, c.cree_par, c.modifie_le, c.modifie_par
FROM acquisition.commande c
JOIN referentiel.valeur_referentiel te ON te.id = c.type_engagement_id
LEFT JOIN referentiel.centre_cout cc ON cc.id = c.centre_cout_id
LEFT JOIN referentiel.valeur_referentiel sf ON sf.id = c.source_financement_id`;

/** Commandes et marchés (US-020, EF-ACQ-02). */
@Injectable()
export class CommandesService {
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
      statut?: string[];
      fournisseurId?: string;
      categorieId?: string;
      avecReliquat?: boolean;
      du?: string;
      au?: string;
    },
  ): Promise<PageCommande> {
    return this.base.avecEntites([entiteId], async (client) => {
      const clauses = ['c.entite_id = $1'];
      const valeurs: unknown[] = [entiteId];
      if (filtres.statut?.length) {
        valeurs.push(filtres.statut);
        clauses.push(`c.statut = ANY($${valeurs.length}::text[])`);
      }
      if (filtres.fournisseurId) {
        valeurs.push(filtres.fournisseurId);
        clauses.push(`c.fournisseur_id = $${valeurs.length}`);
      }
      if (filtres.du) {
        valeurs.push(filtres.du);
        clauses.push(`c.date_commande >= $${valeurs.length}::date`);
      }
      if (filtres.au) {
        valeurs.push(filtres.au);
        clauses.push(`c.date_commande <= $${valeurs.length}::date`);
      }
      if (filtres.q) {
        valeurs.push(`%${filtres.q}%`);
        clauses.push(`c.numero ILIKE $${valeurs.length}`);
      }
      if (filtres.categorieId) {
        valeurs.push(filtres.categorieId);
        clauses.push(
          `EXISTS (SELECT 1 FROM acquisition.ligne_commande l WHERE l.commande_id = c.id AND l.categorie_id = $${valeurs.length})`,
        );
      }
      if (filtres.avecReliquat === true) {
        clauses.push(`EXISTS (
          SELECT 1 FROM acquisition.ligne_commande l
          WHERE l.commande_id = c.id AND NOT l.soldee AND l.quantite_acceptee < l.quantite_commandee)`);
      }
      const where = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM acquisition.commande c WHERE ${where}`,
        valeurs,
      );
      valeurs.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const ids = await client.query<{ id: string }>(
        `SELECT c.id FROM acquisition.commande c WHERE ${where}
         ORDER BY c.date_commande DESC, c.numero
         LIMIT $${valeurs.length - 1} OFFSET $${valeurs.length}`,
        valeurs,
      );
      const donnees: Commande[] = [];
      for (const row of ids.rows) {
        donnees.push(await this.vue(client, entiteId, row.id));
      }
      return { donnees, page: filtres.page, taille: filtres.taille, total: Number(total.rows[0]?.n ?? 0) };
    });
  }

  async lire(entiteId: string, id: string): Promise<Commande> {
    return this.base.avecEntites([entiteId], async (client) => this.vue(client, entiteId, id));
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    corps: CreationCommande,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ commande: Commande; rejouee: boolean }> {
    const empreinte = createHash('sha256').update(JSON.stringify(corps)).digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const rejouee = await this.debutIdempotence(
        client,
        utilisateurId,
        cleIdempotence,
        entiteId,
        'POST /api/v1/commandes',
        empreinte,
      );
      if (rejouee) return { commande: rejouee as Commande, rejouee: true };

      try {
        if (!corps.lignes?.length) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'Au moins une ligne est obligatoire.');
        }
        const typeId = await this.resoudreEngagement(client, corps.typeEngagement);
        await this.assurerFournisseur(client, corps.fournisseurId);
        await this.assurerDevise(client, corps.devise);
        const centreCoutId = corps.centreCout
          ? await this.assurerCentreCout(client, entiteId, corps.centreCout, utilisateurId)
          : null;
        const sourceId = corps.sourceFinancement
          ? await this.resoudreListe(client, 'SOURCE_FINANCEMENT', corps.sourceFinancement, false)
          : null;

        let creee: { id: string };
        await client.query('SAVEPOINT sp_commande');
        try {
          const r = await client.query<{ id: string }>(
            `INSERT INTO acquisition.commande
               (entite_id, type_engagement_id, numero, date_commande, fournisseur_id, devise,
                centre_cout_id, projet_id, source_financement_id, origine, statut, cree_par)
             VALUES ($1,$2,$3,$4::date,$5,$6,$7,$8,$9,'SAISIE','OUVERTE',$10)
             RETURNING id`,
            [
              entiteId,
              typeId,
              corps.numero.trim().slice(0, 40),
              corps.date,
              corps.fournisseurId,
              corps.devise,
              centreCoutId,
              corps.projetId ?? null,
              sourceId,
              utilisateurId,
            ],
          );
          creee = r.rows[0]!;
          await client.query('RELEASE SAVEPOINT sp_commande');
        } catch (erreur) {
          await client.query('ROLLBACK TO SAVEPOINT sp_commande');
          if (estViolationUnique(erreur)) {
            throw new ErreurMetier('DOUBLON', 'Cette commande existe déjà pour ce fournisseur.');
          }
          throw erreur;
        }

        let rang = 1;
        for (const ligne of corps.lignes) {
          await this.insererLigne(client, entiteId, creee.id, rang, ligne, utilisateurId);
          rang += 1;
        }

        const dto = await this.vue(client, entiteId, creee.id);
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'commande',
          creee.id,
          dto,
          contexte,
        );
        await this.terminerIdempotence(client, utilisateurId, cleIdempotence, 201, dto);
        return { commande: dto, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async modifier(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    patch: ModificationCommande,
    contexte: ContexteTrace,
  ): Promise<Commande> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut === 'ANNULEE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Une commande annulée n’est pas modifiable.');
      }
      if (patch.date !== undefined) {
        await client.query(`UPDATE acquisition.commande SET date_commande = $2::date WHERE id = $1`, [
          id,
          patch.date,
        ]);
      }
      if (patch.centreCout !== undefined) {
        const centreId = patch.centreCout
          ? await this.assurerCentreCout(client, entiteId, patch.centreCout, utilisateurId)
          : null;
        await client.query(`UPDATE acquisition.commande SET centre_cout_id = $2 WHERE id = $1`, [
          id,
          centreId,
        ]);
      }
      if (patch.projetId !== undefined) {
        await client.query(`UPDATE acquisition.commande SET projet_id = $2 WHERE id = $1`, [
          id,
          patch.projetId,
        ]);
      }
      if (patch.sourceFinancement !== undefined) {
        const sourceId = patch.sourceFinancement
          ? await this.resoudreListe(client, 'SOURCE_FINANCEMENT', patch.sourceFinancement, false)
          : null;
        await client.query(`UPDATE acquisition.commande SET source_financement_id = $2 WHERE id = $1`, [
          id,
          sourceId,
        ]);
      }
      if (patch.lignes?.length) {
        for (const ligne of patch.lignes) {
          await this.modifierLigne(client, entiteId, id, ligne);
        }
      }
      await this.recalculerStatut(client, id);
      await client.query(
        `UPDATE acquisition.commande SET modifie_par = $2, modifie_le = now(), version = version + 1 WHERE id = $1`,
        [id, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'commande',
        id,
        avant,
        apres,
        contexte,
      );
      return apres;
    });
  }

  async ajouterLigne(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    ligne: CreationLigneCommande,
    contexte: ContexteTrace,
  ): Promise<Commande> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut === 'ANNULEE') {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Impossible d’ajouter une ligne sur une commande annulée.',
        );
      }
      const max = await client.query<{ m: string }>(
        `SELECT coalesce(max(rang), 0)::text AS m FROM acquisition.ligne_commande WHERE commande_id = $1`,
        [id],
      );
      await this.insererLigne(client, entiteId, id, Number(max.rows[0]!.m) + 1, ligne, utilisateurId);
      await this.recalculerStatut(client, id);
      await client.query(
        `UPDATE acquisition.commande SET modifie_par = $2, modifie_le = now(), version = version + 1 WHERE id = $1`,
        [id, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'commande',
        id,
        avant,
        apres,
        contexte,
      );
      return apres;
    });
  }

  async solderLigne(
    entiteId: string,
    id: string,
    ligneId: string,
    versionAttendue: number,
    utilisateurId: string,
    motifSolde: string,
    contexte: ContexteTrace,
  ): Promise<Commande> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut === 'ANNULEE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Commande annulée.');
      }
      const ligne = await client.query<LigneCmdDb>(
        `SELECT l.id, l.designation, l.categorie_id, l.quantite_commandee::text, l.prix_unitaire_ht::text,
                l.quantite_acceptee::text, l.soldee, l.motif_solde, c.mode_gestion
         FROM acquisition.ligne_commande l
         JOIN referentiel.categorie c ON c.id = l.categorie_id
         WHERE l.commande_id = $1 AND l.id = $2 AND l.entite_id = $3`,
        [id, ligneId, entiteId],
      );
      if (!ligne.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Ligne de commande introuvable.');
      if (ligne.rows[0]!.soldee) {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Cette ligne est déjà soldée.');
      }
      if (Number(ligne.rows[0]!.quantite_acceptee) >= Number(ligne.rows[0]!.quantite_commandee)) {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Aucun reliquat à solder.');
      }
      await client.query(
        `UPDATE acquisition.ligne_commande
         SET soldee = true, motif_solde = $2, modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [ligneId, motifSolde, utilisateurId],
      );
      await this.recalculerStatut(client, id);
      await client.query(
        `UPDATE acquisition.commande SET modifie_par = $2, modifie_le = now(), version = version + 1 WHERE id = $1`,
        [id, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'commande',
        id,
        avant,
        apres,
        contexte,
        motifSolde,
      );
      return apres;
    });
  }

  async annuler(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    motifAnnulation: string,
    contexte: ContexteTrace,
  ): Promise<Commande> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut === 'ANNULEE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Commande déjà annulée.');
      }
      const acceptees = await client.query<{ n: string }>(
        `SELECT coalesce(sum(quantite_acceptee), 0)::text AS n FROM acquisition.ligne_commande WHERE commande_id = $1`,
        [id],
      );
      if (Number(acceptees.rows[0]!.n) > 0) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Une commande déjà réceptionnée ne peut pas être annulée.',
        );
      }
      await client.query(
        `UPDATE acquisition.commande
         SET statut = 'ANNULEE', motif_statut = $2, modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, motifAnnulation, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'commande',
        id,
        avant,
        apres,
        contexte,
        motifAnnulation,
      );
      return apres;
    });
  }

  private async insererLigne(
    client: PoolClient,
    entiteId: string,
    commandeId: string,
    rang: number,
    ligne: CreationLigneCommande,
    utilisateurId: string,
  ): Promise<void> {
    await this.assurerCategorieUtilisable(client, entiteId, ligne.categorieId);
    const cat = await client.query<{ mode_gestion: string }>(
      `SELECT mode_gestion FROM referentiel.categorie WHERE id = $1 AND entite_id = $2`,
      [ligne.categorieId, entiteId],
    );
    if (cat.rows[0]?.mode_gestion === 'UNITE' && Number(ligne.quantiteCommandee) % 1 !== 0) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'La quantité doit être entière pour une catégorie gérée à l’unité.',
      );
    }
    await client.query(
      `INSERT INTO acquisition.ligne_commande
         (entite_id, commande_id, rang, designation, categorie_id, quantite_commandee, prix_unitaire_ht, cree_par)
       VALUES ($1,$2,$3,$4,$5,$6::numeric,$7::numeric,$8)`,
      [
        entiteId,
        commandeId,
        rang,
        ligne.designation.trim().slice(0, 150),
        ligne.categorieId,
        ligne.quantiteCommandee,
        ligne.prixUnitaireHt,
        utilisateurId,
      ],
    );
  }

  private async modifierLigne(
    client: PoolClient,
    entiteId: string,
    commandeId: string,
    ligne: { id: string; quantiteCommandee?: string; prixUnitaireHt?: string; designation?: string },
  ): Promise<void> {
    const existante = await client.query<LigneCmdDb>(
      `SELECT l.id, l.designation, l.categorie_id, l.quantite_commandee::text, l.prix_unitaire_ht::text,
              l.quantite_acceptee::text, l.soldee, l.motif_solde, c.mode_gestion
       FROM acquisition.ligne_commande l
       JOIN referentiel.categorie c ON c.id = l.categorie_id
       WHERE l.commande_id = $1 AND l.id = $2 AND l.entite_id = $3`,
      [commandeId, ligne.id, entiteId],
    );
    if (!existante.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Ligne de commande introuvable.');
    const row = existante.rows[0]!;
    if (row.soldee) throw new ErreurMetier('TRANSITION_INTERDITE', 'Une ligne soldée n’est pas modifiable.');
    if (ligne.quantiteCommandee !== undefined) {
      if (Number(ligne.quantiteCommandee) < Number(row.quantite_acceptee)) {
        throw new ErreurMetier(
          'QUANTITE_INFERIEURE_A_RECUE',
          `La quantité ne peut être inférieure à la quantité déjà reçue (${row.quantite_acceptee}).`,
          { regle: 'US-020' },
        );
      }
      if (row.mode_gestion === 'UNITE' && Number(ligne.quantiteCommandee) % 1 !== 0) {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          'La quantité doit être entière pour une catégorie gérée à l’unité.',
        );
      }
    }
    await client.query(
      `UPDATE acquisition.ligne_commande
       SET designation = CASE WHEN $2::boolean THEN $3 ELSE designation END,
           quantite_commandee = CASE WHEN $4::boolean THEN $5::numeric ELSE quantite_commandee END,
           prix_unitaire_ht = CASE WHEN $6::boolean THEN $7::numeric ELSE prix_unitaire_ht END,
           modifie_le = now(), version = version + 1
       WHERE id = $1`,
      [
        ligne.id,
        ligne.designation !== undefined,
        ligne.designation?.trim().slice(0, 150) ?? null,
        ligne.quantiteCommandee !== undefined,
        ligne.quantiteCommandee ?? null,
        ligne.prixUnitaireHt !== undefined,
        ligne.prixUnitaireHt ?? null,
      ],
    );
  }

  private async recalculerStatut(client: PoolClient, commandeId: string): Promise<void> {
    const lignes = await client.query<{
      quantite_commandee: string;
      quantite_acceptee: string;
      soldee: boolean;
    }>(
      `SELECT quantite_commandee::text, quantite_acceptee::text, soldee
       FROM acquisition.ligne_commande WHERE commande_id = $1`,
      [commandeId],
    );
    const actuel = await client.query<{ statut: string }>(
      `SELECT statut FROM acquisition.commande WHERE id = $1`,
      [commandeId],
    );
    if (actuel.rows[0]?.statut === 'ANNULEE') return;

    let statut: StatutCommande = 'OUVERTE';
    const rows = lignes.rows;
    if (rows.length === 0) statut = 'OUVERTE';
    else {
      const toutesCloses = rows.every(
        (l) => l.soldee || Number(l.quantite_acceptee) >= Number(l.quantite_commandee),
      );
      const uneAcceptee = rows.some((l) => Number(l.quantite_acceptee) > 0);
      const uneSoldee = rows.some((l) => l.soldee);
      const toutesRecues = rows.every((l) => Number(l.quantite_acceptee) >= Number(l.quantite_commandee));
      if (toutesCloses && uneSoldee) statut = 'SOLDEE';
      else if (toutesRecues) statut = 'RECEPTIONNEE';
      else if (uneAcceptee) statut = 'PARTIELLEMENT_RECEPTIONNEE';
      else statut = 'OUVERTE';
    }
    await client.query(`UPDATE acquisition.commande SET statut = $2 WHERE id = $1`, [commandeId, statut]);
  }

  private async assurerCategorieUtilisable(
    client: PoolClient,
    entiteId: string,
    categorieId: string,
  ): Promise<void> {
    const cat = await client.query<{ id: string; actif: boolean }>(
      `SELECT id, actif FROM referentiel.categorie WHERE id = $1 AND entite_id = $2`,
      [categorieId, entiteId],
    );
    if (!cat.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Catégorie introuvable.');
    if (!cat.rows[0]!.actif) throw new ErreurMetier('CATEGORIE_NON_UTILISABLE', 'Catégorie inactive.');
    const param = await client.query<{ id: string }>(
      `SELECT id FROM referentiel.parametre_comptable_categorie
       WHERE categorie_id = $1 AND statut = 'VALIDE'
         AND date_effet <= current_date
       ORDER BY date_effet DESC LIMIT 1`,
      [categorieId],
    );
    if (!param.rows[0]) {
      throw new ErreurMetier(
        'CATEGORIE_NON_UTILISABLE',
        'Les paramètres comptables de la catégorie ne sont pas validés.',
        { regle: 'US-012' },
      );
    }
  }

  private async resoudreEngagement(client: PoolClient, code: string): Promise<string> {
    return this.resoudreListe(client, 'TYPE_ENGAGEMENT', code, true);
  }

  private async resoudreListe(
    client: PoolClient,
    type: string,
    code: string,
    obligatoire: boolean,
  ): Promise<string> {
    const r = await client.query<{ id: string }>(
      `SELECT id FROM referentiel.valeur_referentiel
       WHERE type_referentiel = $1 AND upper(code) = upper($2) AND actif AND entite_id IS NULL
       LIMIT 1`,
      [type, code.trim()],
    );
    if (!r.rows[0]) {
      throw new ErreurMetier(
        obligatoire ? 'REQUETE_INVALIDE' : 'RESSOURCE_INTROUVABLE',
        `Valeur « ${code} » introuvable pour ${type}.`,
      );
    }
    return r.rows[0]!.id;
  }

  private async assurerFournisseur(client: PoolClient, id: string): Promise<void> {
    const r = await client.query<{ statut: string }>(
      `SELECT statut FROM referentiel.fournisseur WHERE id = $1`,
      [id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Fournisseur introuvable.');
    if (r.rows[0]!.statut !== 'ACTIF')
      throw new ErreurMetier('REQUETE_INVALIDE', 'Le fournisseur doit être actif.');
  }

  private async assurerDevise(client: PoolClient, code: string): Promise<void> {
    const r = await client.query<{ code: string }>(
      `SELECT code FROM referentiel.devise WHERE code = $1 AND actif`,
      [code],
    );
    if (!r.rows[0]) throw new ErreurMetier('REQUETE_INVALIDE', `Devise « ${code} » inactive ou inconnue.`);
  }

  private async assurerCentreCout(
    client: PoolClient,
    entiteId: string,
    code: string,
    utilisateurId: string,
  ): Promise<string> {
    const existant = await client.query<{ id: string }>(
      `SELECT id FROM referentiel.centre_cout WHERE entite_id = $1 AND code = $2`,
      [entiteId, code],
    );
    if (existant.rows[0]) return existant.rows[0]!.id;
    const cree = await client.query<{ id: string }>(
      `INSERT INTO referentiel.centre_cout (entite_id, code, libelle, cree_par)
       VALUES ($1, $2, $2, $3) RETURNING id`,
      [entiteId, code.trim().slice(0, 30), utilisateurId],
    );
    return cree.rows[0]!.id;
  }

  private async verrouiller(
    client: PoolClient,
    entiteId: string,
    id: string,
    version: number,
  ): Promise<Commande> {
    const r = await client.query<{ version: number }>(
      `SELECT version FROM acquisition.commande WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Commande introuvable.');
    if (r.rows[0]!.version !== version) {
      throw new ErreurMetier('CONFLIT_DE_VERSION', 'La commande a été modifiée entre-temps.');
    }
    return this.vue(client, entiteId, id);
  }

  private async vue(client: PoolClient, entiteId: string, id: string): Promise<Commande> {
    const cmd = await client.query<CmdDb>(`${SELECT_CMD} WHERE c.entite_id = $1 AND c.id = $2`, [
      entiteId,
      id,
    ]);
    if (!cmd.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Commande introuvable.');
    const lignes = await client.query<LigneCmdDb>(
      `SELECT l.id, l.designation, l.categorie_id, l.quantite_commandee::text, l.prix_unitaire_ht::text,
              l.quantite_acceptee::text, l.soldee, l.motif_solde, c.mode_gestion
       FROM acquisition.ligne_commande l
       JOIN referentiel.categorie c ON c.id = l.categorie_id
       WHERE l.commande_id = $1 ORDER BY l.rang`,
      [id],
    );
    return versCommande(cmd.rows[0]!, lignes.rows.map(versLigne));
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
       VALUES ($1, $2, $3, 'POST', $4, $5)`,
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
      `UPDATE socle.cle_idempotence
       SET statut = 'TERMINE', code_http = $3, reponse = $4::jsonb
       WHERE utilisateur_id = $1 AND cle = $2`,
      [utilisateurId, cle, codeHttp, JSON.stringify(reponse)],
    );
  }
}

function estViolationUnique(erreur: unknown): boolean {
  if (typeof erreur !== 'object' || erreur === null) return false;
  const code = 'code' in erreur ? String((erreur as { code: unknown }).code) : '';
  return code === '23505';
}

/** Quantité métier affichée en entier quand la valeur est entière (ex. 2 et non 2.000). */
function quantiteEntiere(valeur: string | number): string {
  const n = Number(valeur);
  if (!Number.isFinite(n)) return String(valeur);
  return Number.isInteger(n) ? String(n) : String(n);
}

function versLigne(l: LigneCmdDb): LigneCommande {
  const commandee = Number(l.quantite_commandee);
  const acceptee = Number(l.quantite_acceptee);
  const reliquat = l.soldee ? 0 : Math.max(0, commandee - acceptee);
  return {
    id: l.id,
    designation: l.designation,
    categorieId: l.categorie_id,
    quantiteCommandee: quantiteEntiere(l.quantite_commandee),
    prixUnitaireHt: l.prix_unitaire_ht,
    quantiteAcceptee: quantiteEntiere(l.quantite_acceptee),
    reliquat: quantiteEntiere(reliquat),
    soldee: l.soldee,
    motifSolde: l.motif_solde,
  };
}

function versCommande(c: CmdDb, lignes: LigneCommande[]): Commande {
  const total = lignes.reduce((acc, l) => acc + Number(l.quantiteCommandee) * Number(l.prixUnitaireHt), 0);
  return {
    id: c.id,
    entiteId: c.entite_id,
    typeEngagement: c.type_engagement,
    numero: c.numero,
    date: c.date_commande,
    fournisseurId: c.fournisseur_id,
    devise: c.devise as Commande['devise'],
    ...(c.centre_cout ? { centreCout: c.centre_cout } : {}),
    projetId: c.projet_id,
    ...(c.source_financement ? { sourceFinancement: c.source_financement } : {}),
    lignes,
    statut: c.statut,
    montantTotalHt: total.toFixed(c.devise === 'XOF' ? 0 : 2),
    version: c.version,
    creeLe: c.cree_le.toISOString(),
    creePar: c.cree_par,
    ...(c.modifie_le ? { modifieLe: c.modifie_le.toISOString() } : {}),
    ...(c.modifie_par ? { modifiePar: c.modifie_par } : {}),
  };
}
