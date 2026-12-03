import { Inject, Injectable } from '@nestjs/common';
import type { CreationFournisseur, DemandeFusion, Fournisseur, PageFournisseur } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';

interface LigneFournisseur {
  id: string;
  groupe_id: string;
  code: string;
  raison_sociale: string;
  identifiant_fiscal: string | null;
  rccm: string | null;
  adresse: string | null;
  telephone: string | null;
  email: string | null;
  contact: string | null;
  code_tiers_erp: string | null;
  statut: 'ACTIF' | 'INACTIF';
  fusionne_dans_id: string | null;
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
}

const SELECT = `SELECT id, groupe_id, code, raison_sociale, identifiant_fiscal, rccm, adresse, telephone, email,
       contact, code_tiers_erp, statut, fusionne_dans_id, version, cree_le, cree_par, modifie_le, modifie_par
FROM referentiel.fournisseur`;

/** Fournisseurs du groupe (US-014, Q-43). */
@Injectable()
export class FournisseursService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async lister(
    entiteId: string,
    filtres: { page: number; taille: number; q?: string; statut?: string },
  ): Promise<PageFournisseur> {
    return this.base.avecEntites([entiteId], async (client) => {
      const groupeId = await this.groupeDe(client, entiteId);
      const clauses = ['groupe_id = $1'];
      const valeurs: unknown[] = [groupeId];
      if (filtres.statut) {
        valeurs.push(filtres.statut);
        clauses.push(`statut = $${valeurs.length}`);
      }
      if (filtres.q) {
        valeurs.push(`%${filtres.q}%`);
        clauses.push(
          `(code ILIKE $${valeurs.length} OR raison_sociale ILIKE $${valeurs.length} OR coalesce(identifiant_fiscal,'') ILIKE $${valeurs.length})`,
        );
      }
      const where = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM referentiel.fournisseur WHERE ${where}`,
        valeurs,
      );
      valeurs.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const lignes = await client.query<LigneFournisseur>(
        `${SELECT} WHERE ${where} ORDER BY raison_sociale LIMIT $${valeurs.length - 1} OFFSET $${valeurs.length}`,
        valeurs,
      );
      return {
        donnees: lignes.rows.map(versFournisseur),
        page: filtres.page,
        taille: filtres.taille,
        total: Number(total.rows[0]?.n ?? 0),
      };
    });
  }

  async lire(entiteId: string, id: string): Promise<Fournisseur> {
    return this.base.avecEntites([entiteId], async (client) =>
      versFournisseur(await this.charger(client, entiteId, id)),
    );
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    corps: CreationFournisseur,
    contexte: ContexteTrace,
    confirmerSimilaire = false,
  ): Promise<Fournisseur> {
    return this.base.avecEntites([entiteId], async (client) => {
      const groupeId = await this.groupeDe(client, entiteId);
      const code = corps.code.trim().toUpperCase().slice(0, 20);
      const raisonSociale = corps.raisonSociale.trim().slice(0, 200);
      const nif = corps.identifiantFiscal?.trim().slice(0, 30) || null;

      if (nif) {
        const existant = await client.query<{ id: string; raison_sociale: string }>(
          `SELECT id, raison_sociale FROM referentiel.fournisseur
           WHERE groupe_id = $1 AND identifiant_fiscal = $2 AND statut = 'ACTIF'`,
          [groupeId, nif],
        );
        if (existant.rows[0]) {
          throw new ErreurMetier('DOUBLON', 'Un fournisseur existe déjà avec cet identifiant fiscal.', {
            complements: {
              fournisseurId: existant.rows[0].id,
              raisonSociale: existant.rows[0].raison_sociale,
            },
          });
        }
      } else if (!confirmerSimilaire) {
        const proches = await client.query<{ id: string; raison_sociale: string; score: number }>(
          `SELECT id, raison_sociale, similarity(socle.f_sans_accent(raison_sociale), socle.f_sans_accent($2)) AS score
           FROM referentiel.fournisseur
           WHERE groupe_id = $1 AND statut = 'ACTIF'
             AND similarity(socle.f_sans_accent(raison_sociale), socle.f_sans_accent($2)) >= 0.45
           ORDER BY score DESC LIMIT 5`,
          [groupeId, raisonSociale],
        );
        if (proches.rows[0]) {
          throw new ErreurMetier('DOUBLON', `Fournisseur similaire : ${proches.rows[0].raison_sociale}`, {
            complements: {
              confirmationRequise: true,
              similaires: proches.rows.map((r) => ({
                id: r.id,
                raisonSociale: r.raison_sociale,
                score: r.score,
              })),
            },
          });
        }
      }

      let creee: LigneFournisseur;
      try {
        const resultat = await client.query<LigneFournisseur>(
          `INSERT INTO referentiel.fournisseur
             (groupe_id, code, raison_sociale, identifiant_fiscal, rccm, adresse, telephone, email, contact, code_tiers_erp, cree_par)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
          [
            groupeId,
            code,
            raisonSociale,
            nif,
            corps.rccm?.trim().slice(0, 40) || null,
            corps.adresse?.trim().slice(0, 300) || null,
            corps.telephone?.trim().slice(0, 30) || null,
            corps.email?.trim().slice(0, 200) || null,
            corps.contact?.trim().slice(0, 150) || null,
            corps.codeTiersErp?.trim().slice(0, 40) || null,
            utilisateurId,
          ],
        );
        creee = resultat.rows[0]!;
      } catch (erreur) {
        if (erreur instanceof Error && 'code' in erreur && erreur.code === '23505') {
          throw new ErreurMetier('DOUBLON', 'Ce code fournisseur existe déjà dans le groupe.');
        }
        throw erreur;
      }
      const dto = versFournisseur(creee);
      await this.journal.insererCreation(
        client,
        entiteId,
        utilisateurId,
        'fournisseur',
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
    patch: CreationFournisseur,
    contexte: ContexteTrace,
  ): Promise<Fournisseur> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'ACTIF') {
        throw new ErreurMetier('STATUT_NON_MODIFIABLE', 'Un fournisseur inactif ne peut pas être modifié.');
      }
      await client.query(
        `UPDATE referentiel.fournisseur SET
           raison_sociale = coalesce($2, raison_sociale),
           identifiant_fiscal = CASE WHEN $3::boolean THEN $4 ELSE identifiant_fiscal END,
           rccm = CASE WHEN $5::boolean THEN $6 ELSE rccm END,
           adresse = CASE WHEN $7::boolean THEN $8 ELSE adresse END,
           telephone = CASE WHEN $9::boolean THEN $10 ELSE telephone END,
           email = CASE WHEN $11::boolean THEN $12 ELSE email END,
           contact = CASE WHEN $13::boolean THEN $14 ELSE contact END,
           code_tiers_erp = CASE WHEN $15::boolean THEN $16 ELSE code_tiers_erp END,
           modifie_le = clock_timestamp(), modifie_par = $17, version = version + 1
         WHERE id = $1`,
        [
          id,
          patch.raisonSociale?.trim().slice(0, 200) ?? null,
          patch.identifiantFiscal !== undefined,
          patch.identifiantFiscal?.trim().slice(0, 30) || null,
          patch.rccm !== undefined,
          patch.rccm?.trim().slice(0, 40) || null,
          patch.adresse !== undefined,
          patch.adresse?.trim().slice(0, 300) || null,
          patch.telephone !== undefined,
          patch.telephone?.trim().slice(0, 30) || null,
          patch.email !== undefined,
          patch.email?.trim().slice(0, 200) || null,
          patch.contact !== undefined,
          patch.contact?.trim().slice(0, 150) || null,
          patch.codeTiersErp !== undefined,
          patch.codeTiersErp?.trim().slice(0, 40) || null,
          utilisateurId,
        ],
      );
      const apres = await this.charger(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'fournisseur',
        id,
        versFournisseur(avant),
        versFournisseur(apres),
        contexte,
      );
      return versFournisseur(apres);
    });
  }

  async desactiver(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    motif: string,
    contexte: ContexteTrace,
  ): Promise<Fournisseur> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'ACTIF') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Ce fournisseur est déjà inactif.');
      }
      await client.query(
        `UPDATE referentiel.fournisseur
         SET statut = 'INACTIF', modifie_le = clock_timestamp(), modifie_par = $2, version = version + 1
         WHERE id = $1`,
        [id, utilisateurId],
      );
      const apres = await this.charger(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'fournisseur',
        id,
        versFournisseur(avant),
        versFournisseur(apres),
        contexte,
        motif,
      );
      return versFournisseur(apres);
    });
  }

  async fusionner(
    entiteId: string,
    cibleId: string,
    versionAttendue: number,
    utilisateurId: string,
    demande: DemandeFusion,
    contexte: ContexteTrace,
  ): Promise<Fournisseur> {
    return this.base.avecEntites([entiteId], async (client) => {
      const cible = await this.verrouiller(client, entiteId, cibleId, versionAttendue);
      if (cible.statut !== 'ACTIF') {
        throw new ErreurMetier('STATUT_NON_MODIFIABLE', 'La cible de fusion doit être active.');
      }
      const references: string[] = [];
      for (const doublonId of demande.doublonIds) {
        if (doublonId === cibleId) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'Un doublon ne peut pas être la cible elle-même.');
        }
        const doublon = await this.charger(client, entiteId, doublonId, true);
        if (doublon.groupe_id !== cible.groupe_id) {
          throw new ErreurMetier(
            'REQUETE_INVALIDE',
            'Les fournisseurs à fusionner doivent appartenir au même groupe.',
          );
        }
        await this.reporterReferences(client, doublonId, cibleId, references);
        await client.query(
          `UPDATE referentiel.fournisseur SET
             statut = 'INACTIF',
             fusionne_dans_id = $2,
             code = left(code || '-FUS-' || replace($1::text, '-', ''), 20),
             identifiant_fiscal = NULL,
             modifie_le = clock_timestamp(), modifie_par = $3, version = version + 1
           WHERE id = $1`,
          [doublonId, cibleId, utilisateurId],
        );
      }
      await client.query(
        `UPDATE referentiel.fournisseur SET modifie_le = clock_timestamp(), modifie_par = $2, version = version + 1 WHERE id = $1`,
        [cibleId, utilisateurId],
      );
      const apres = await this.charger(client, entiteId, cibleId);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'fournisseur',
        cibleId,
        versFournisseur(cible),
        { ...versFournisseur(apres), referencesFusion: references },
        contexte,
        demande.motif,
      );
      return versFournisseur(apres);
    });
  }

  private async reporterReferences(
    client: PoolClient,
    depuis: string,
    vers: string,
    references: string[],
  ): Promise<void> {
    const tables: { sql: string; libelle: string }[] = [
      {
        sql: `UPDATE referentiel.contrat SET fournisseur_id = $2 WHERE fournisseur_id = $1`,
        libelle: 'contrat',
      },
      { sql: `UPDATE patrimoine.bien SET fournisseur_id = $2 WHERE fournisseur_id = $1`, libelle: 'bien' },
      {
        sql: `UPDATE acquisition.commande SET fournisseur_id = $2 WHERE fournisseur_id = $1`,
        libelle: 'commande',
      },
      {
        sql: `UPDATE acquisition.piece_entree SET fournisseur_id = $2 WHERE fournisseur_id = $1`,
        libelle: 'piece_entree',
      },
    ];
    for (const table of tables) {
      const r = await client.query(table.sql, [depuis, vers]);
      if (r.rowCount) references.push(`${table.libelle}:${r.rowCount}`);
    }
  }

  private async groupeDe(client: PoolClient, entiteId: string): Promise<string> {
    const r = await client.query<{ groupe_id: string }>(
      `SELECT groupe_id FROM referentiel.entite WHERE id = $1`,
      [entiteId],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Entité introuvable.');
    return r.rows[0].groupe_id;
  }

  private async verrouiller(
    client: PoolClient,
    entiteId: string,
    id: string,
    version: number,
  ): Promise<LigneFournisseur> {
    const ligne = await this.charger(client, entiteId, id, true);
    if (ligne.version !== version) {
      throw new ErreurMetier('VERSION_PERIMEE', 'Cet élément a été modifié entre-temps. Rechargez-le.');
    }
    return ligne;
  }

  private async charger(
    client: PoolClient,
    entiteId: string,
    id: string,
    pourMiseAJour = false,
  ): Promise<LigneFournisseur> {
    const groupeId = await this.groupeDe(client, entiteId);
    const r = await client.query<LigneFournisseur>(
      `${SELECT} WHERE id = $1 AND groupe_id = $2${pourMiseAJour ? ' FOR UPDATE' : ''}`,
      [id, groupeId],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Fournisseur introuvable.');
    return r.rows[0];
  }
}

function versFournisseur(ligne: LigneFournisseur): Fournisseur {
  return {
    id: ligne.id,
    groupeId: ligne.groupe_id,
    code: ligne.code,
    raisonSociale: ligne.raison_sociale,
    ...(ligne.identifiant_fiscal ? { identifiantFiscal: ligne.identifiant_fiscal } : {}),
    ...(ligne.rccm ? { rccm: ligne.rccm } : {}),
    ...(ligne.adresse ? { adresse: ligne.adresse } : {}),
    ...(ligne.telephone ? { telephone: ligne.telephone } : {}),
    ...(ligne.email ? { email: ligne.email } : {}),
    ...(ligne.contact ? { contact: ligne.contact } : {}),
    ...(ligne.code_tiers_erp ? { codeTiersErp: ligne.code_tiers_erp } : {}),
    statut: ligne.statut,
    fusionneDansId: ligne.fusionne_dans_id,
    version: ligne.version,
    creeLe: ligne.cree_le.toISOString(),
    creePar: ligne.cree_par,
    ...(ligne.modifie_le ? { modifieLe: ligne.modifie_le.toISOString() } : {}),
    ...(ligne.modifie_par ? { modifiePar: ligne.modifie_par } : {}),
  };
}
