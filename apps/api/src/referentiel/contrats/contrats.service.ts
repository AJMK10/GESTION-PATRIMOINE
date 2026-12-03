import { Inject, Injectable } from '@nestjs/common';
import type { Contrat, CreationContrat, PageContrat, RattachementBiens } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';

type TypeContrat = 'GARANTIE' | 'MAINTENANCE' | 'ASSURANCE' | 'BAIL' | 'AUTRE';

interface LigneContrat {
  id: string;
  entite_id: string;
  numero: string;
  type_contrat: TypeContrat;
  fournisseur_id: string;
  objet: string | null;
  date_debut: string;
  date_fin: string;
  montant: string | null;
  devise: string | null;
  date_resiliation: string | null;
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
  nombre_biens: string;
}

const SELECT = `SELECT c.id, c.entite_id, c.numero, c.type_contrat, c.fournisseur_id, c.objet,
       c.date_debut::text, c.date_fin::text, c.montant::text, c.devise,
       c.date_resiliation::text, c.version, c.cree_le, c.cree_par, c.modifie_le, c.modifie_par,
       (SELECT count(*)::text FROM patrimoine.contrat_bien cb WHERE cb.contrat_id = c.id) AS nombre_biens
FROM referentiel.contrat c`;

/** Contrats et rattachement aux biens (US-015). */
@Injectable()
export class ContratsService {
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
      type?: string;
      bienId?: string;
      fournisseurId?: string;
      echeanceAvant?: string;
    },
  ): Promise<PageContrat> {
    return this.base.avecEntites([entiteId], async (client) => {
      const clauses = ['c.entite_id = $1'];
      const valeurs: unknown[] = [entiteId];
      if (filtres.type) {
        valeurs.push(filtres.type);
        clauses.push(`c.type_contrat = $${valeurs.length}`);
      }
      if (filtres.q) {
        valeurs.push(`%${filtres.q}%`);
        clauses.push(`(c.numero ILIKE $${valeurs.length} OR coalesce(c.objet,'') ILIKE $${valeurs.length})`);
      }
      if (filtres.bienId) {
        valeurs.push(filtres.bienId);
        clauses.push(
          `EXISTS (SELECT 1 FROM patrimoine.contrat_bien cb WHERE cb.contrat_id = c.id AND cb.bien_id = $${valeurs.length})`,
        );
      }
      if (filtres.fournisseurId) {
        valeurs.push(filtres.fournisseurId);
        clauses.push(`c.fournisseur_id = $${valeurs.length}`);
      }
      if (filtres.echeanceAvant) {
        valeurs.push(filtres.echeanceAvant);
        clauses.push(`c.date_fin <= $${valeurs.length}::date AND c.date_resiliation IS NULL`);
      }
      const where = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM referentiel.contrat c WHERE ${where}`,
        valeurs,
      );
      valeurs.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const lignes = await client.query<LigneContrat>(
        `${SELECT} WHERE ${where} ORDER BY c.date_fin, c.numero LIMIT $${valeurs.length - 1} OFFSET $${valeurs.length}`,
        valeurs,
      );
      return {
        donnees: lignes.rows.map(versContrat),
        page: filtres.page,
        taille: filtres.taille,
        total: Number(total.rows[0]?.n ?? 0),
      };
    });
  }

  async lire(entiteId: string, id: string): Promise<Contrat> {
    return this.base.avecEntites([entiteId], async (client) =>
      versContrat(await this.charger(client, entiteId, id)),
    );
  }

  /** Biens couverts par le contrat (fiche US-015). */
  async listerBiens(
    entiteId: string,
    contratId: string,
  ): Promise<{ id: string; codeBien: string; libelle: string; statut: string }[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.charger(client, entiteId, contratId);
      const r = await client.query<{ id: string; code_bien: string; libelle: string; statut: string }>(
        `SELECT b.id, b.code_bien, b.libelle, b.statut
         FROM patrimoine.contrat_bien cb
         JOIN patrimoine.bien b ON b.id = cb.bien_id
         WHERE cb.contrat_id = $1 AND cb.entite_id = $2
         ORDER BY b.code_bien`,
        [contratId, entiteId],
      );
      return r.rows.map((b) => ({
        id: b.id,
        codeBien: b.code_bien,
        libelle: b.libelle,
        statut: b.statut,
      }));
    });
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    corps: CreationContrat,
    contexte: ContexteTrace,
  ): Promise<Contrat> {
    return this.base.avecEntites([entiteId], async (client) => {
      this.controlerDates(corps.dateDebut, corps.dateFin);
      if (!corps.fournisseurId) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Le fournisseur (tiers) est obligatoire.');
      }
      await this.assurerFournisseur(client, entiteId, corps.fournisseurId);
      let creee: LigneContrat;
      try {
        const r = await client.query<LigneContrat>(
          `WITH ins AS (
             INSERT INTO referentiel.contrat
               (entite_id, numero, type_contrat, fournisseur_id, objet, date_debut, date_fin, montant, devise, cree_par)
             VALUES ($1,$2,$3,$4,$5,$6::date,$7::date,$8,$9,$10)
             RETURNING *
           )
           SELECT i.id, i.entite_id, i.numero, i.type_contrat, i.fournisseur_id, i.objet,
                  i.date_debut::text, i.date_fin::text, i.montant::text, i.devise,
                  i.date_resiliation::text, i.version, i.cree_le, i.cree_par, i.modifie_le, i.modifie_par,
                  '0' AS nombre_biens
           FROM ins i`,
          [
            entiteId,
            corps.numero.trim().slice(0, 40),
            corps.type,
            corps.fournisseurId,
            corps.conditions?.trim().slice(0, 4000) || null,
            corps.dateDebut,
            corps.dateFin,
            corps.montant ?? null,
            corps.devise ?? null,
            utilisateurId,
          ],
        );
        creee = r.rows[0]!;
      } catch (erreur) {
        if (erreur instanceof Error && 'code' in erreur && erreur.code === '23505') {
          throw new ErreurMetier('DOUBLON', 'Ce numéro de contrat existe déjà.');
        }
        if (erreur instanceof Error && 'code' in erreur && erreur.code === '23514') {
          throw new ErreurMetier(
            'REQUETE_INVALIDE',
            'La date de fin doit être postérieure à la date de début.',
          );
        }
        throw erreur;
      }
      const dto = versContrat(creee);
      await this.journal.insererCreation(client, entiteId, utilisateurId, 'contrat', creee.id, dto, contexte);
      return dto;
    });
  }

  /** Résiliation anticipée (US-015). */
  async resilier(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    dateResiliation: string,
    contexte: ContexteTrace,
  ): Promise<Contrat> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.date_resiliation) {
        throw new ErreurMetier('STATUT_NON_MODIFIABLE', 'Ce contrat est déjà résilié.');
      }
      await client.query(
        `UPDATE referentiel.contrat SET
           date_resiliation = $2::date,
           modifie_le = clock_timestamp(), modifie_par = $3, version = version + 1
         WHERE id = $1`,
        [id, dateResiliation, utilisateurId],
      );
      const apres = await this.charger(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'contrat',
        id,
        versContrat(avant),
        versContrat(apres),
        contexte,
        'Résiliation du contrat',
      );
      return versContrat(apres);
    });
  }

  async modifier(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    patch: CreationContrat,
    contexte: ContexteTrace,
  ): Promise<Contrat> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      const dateDebut = patch.dateDebut ?? avant.date_debut;
      const dateFin = patch.dateFin ?? avant.date_fin;
      this.controlerDates(dateDebut, dateFin);
      if (patch.fournisseurId) await this.assurerFournisseur(client, entiteId, patch.fournisseurId);
      await client.query(
        `UPDATE referentiel.contrat SET
           type_contrat = coalesce($2, type_contrat),
           numero = coalesce($3, numero),
           fournisseur_id = coalesce($4::uuid, fournisseur_id),
           objet = CASE WHEN $5::boolean THEN $6 ELSE objet END,
           date_debut = coalesce($7::date, date_debut),
           date_fin = coalesce($8::date, date_fin),
           montant = CASE WHEN $9::boolean THEN $10 ELSE montant END,
           devise = CASE WHEN $11::boolean THEN $12 ELSE devise END,
           modifie_le = clock_timestamp(), modifie_par = $13, version = version + 1
         WHERE id = $1`,
        [
          id,
          patch.type ?? null,
          patch.numero?.trim().slice(0, 40) ?? null,
          patch.fournisseurId ?? null,
          patch.conditions !== undefined,
          patch.conditions?.trim().slice(0, 4000) || null,
          patch.dateDebut ?? null,
          patch.dateFin ?? null,
          patch.montant !== undefined,
          patch.montant ?? null,
          patch.devise !== undefined,
          patch.devise ?? null,
          utilisateurId,
        ],
      );
      const apres = await this.charger(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'contrat',
        id,
        versContrat(avant),
        versContrat(apres),
        contexte,
      );
      return versContrat(apres);
    });
  }

  async rattacherBiens(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    corps: RattachementBiens,
    contexte: ContexteTrace,
  ): Promise<Contrat> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      for (const bienId of corps.bienIds) {
        const bien = await client.query(`SELECT 1 FROM patrimoine.bien WHERE id = $1 AND entite_id = $2`, [
          bienId,
          entiteId,
        ]);
        if (!bien.rowCount) throw new ErreurMetier('RESSOURCE_INTROUVABLE', `Bien ${bienId} introuvable.`);
        await client.query(
          `INSERT INTO patrimoine.contrat_bien (entite_id, contrat_id, bien_id, cree_par)
           VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
          [entiteId, id, bienId, utilisateurId],
        );
      }
      await client.query(
        `UPDATE referentiel.contrat SET modifie_le = clock_timestamp(), modifie_par = $2, version = version + 1 WHERE id = $1`,
        [id, utilisateurId],
      );
      const apres = await this.charger(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'contrat',
        id,
        versContrat(avant),
        versContrat(apres),
        contexte,
        'Rattachement de biens',
      );
      return versContrat(apres);
    });
  }

  private controlerDates(debut: string, fin: string): void {
    if (fin < debut) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'La date de fin doit être postérieure à la date de début.');
    }
  }

  private async assurerFournisseur(
    client: PoolClient,
    entiteId: string,
    fournisseurId: string,
  ): Promise<void> {
    const r = await client.query(
      `SELECT 1 FROM referentiel.fournisseur f
       JOIN referentiel.entite e ON e.groupe_id = f.groupe_id
       WHERE f.id = $1 AND e.id = $2 AND f.statut = 'ACTIF'`,
      [fournisseurId, entiteId],
    );
    if (!r.rowCount) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Fournisseur introuvable.');
  }

  private async verrouiller(
    client: PoolClient,
    entiteId: string,
    id: string,
    version: number,
  ): Promise<LigneContrat> {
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
  ): Promise<LigneContrat> {
    const r = await client.query<LigneContrat>(
      `${SELECT} WHERE c.id = $1 AND c.entite_id = $2${pourMiseAJour ? ' FOR UPDATE OF c' : ''}`,
      [id, entiteId],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Contrat introuvable.');
    return r.rows[0];
  }
}

function versContrat(ligne: LigneContrat): Contrat {
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const statut: Contrat['statut'] = ligne.date_resiliation
    ? 'RESILIE'
    : ligne.date_fin < aujourdhui
      ? 'ECHU'
      : 'EN_COURS';
  return {
    id: ligne.id,
    entiteId: ligne.entite_id,
    type: ligne.type_contrat,
    numero: ligne.numero,
    fournisseurId: ligne.fournisseur_id,
    dateDebut: ligne.date_debut,
    dateFin: ligne.date_fin,
    ...(ligne.montant ? { montant: ligne.montant } : {}),
    ...(ligne.devise ? { devise: ligne.devise as Contrat['devise'] } : {}),
    ...(ligne.objet ? { conditions: ligne.objet } : {}),
    nombreBiens: Number(ligne.nombre_biens),
    statut,
    version: ligne.version,
    creeLe: ligne.cree_le.toISOString(),
    creePar: ligne.cree_par,
    ...(ligne.modifie_le ? { modifieLe: ligne.modifie_le.toISOString() } : {}),
    ...(ligne.modifie_par ? { modifiePar: ligne.modifie_par } : {}),
  };
}
