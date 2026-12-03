import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { CreationTableCoefficientsDegressifs, TableCoefficientsDegressifs } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';

type LigneCoeff = { id: string; duree_min_mois: number; duree_max_mois: number | null; coefficient: string };

/** Tables de coefficients dégressifs (US-051 / Q-05). */
@Injectable()
export class CoefficientsDegressifsService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async lister(entiteId: string, typePlan?: string): Promise<TableCoefficientsDegressifs[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query<{
        type_plan: string;
        date_effet: Date;
        statut: string;
        version: number;
        cree_le: Date;
        cree_par: string;
        modifie_le: Date | null;
        modifie_par: string | null;
        groupe: string;
      }>(
        `SELECT type_plan, date_effet, statut,
                max(version) AS version,
                min(cree_le) AS cree_le,
                min(cree_par::text)::uuid AS cree_par,
                max(modifie_le) AS modifie_le,
                max(modifie_par::text)::uuid AS modifie_par,
                (type_plan || '|' || date_effet::text || '|' || statut) AS groupe
         FROM comptabilite.coefficient_degressif
         WHERE entite_id = $1 AND ($2::text IS NULL OR type_plan = $2)
         GROUP BY type_plan, date_effet, statut
         ORDER BY date_effet DESC, type_plan`,
        [entiteId, typePlan ?? null],
      );
      const tables: TableCoefficientsDegressifs[] = [];
      for (const r of rows.rows) {
        const lignes = await this.lignesTable(client, entiteId, r.type_plan, r.date_effet, r.statut);
        if (lignes.length === 0) continue;
        tables.push(this.mapTable(entiteId, r, lignes));
      }
      return tables;
    });
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    demande: CreationTableCoefficientsDegressifs,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ table: TableCoefficientsDegressifs; rejouee: boolean }> {
    this.validerLignes(demande.lignes);
    const empreinte = createHash('sha256').update(JSON.stringify(demande)).digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const existante = await client.query<{
        empreinte_requete: string;
        statut: string;
        reponse: unknown;
      }>(
        `SELECT empreinte_requete, statut, reponse FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`,
        [utilisateurId, cleIdempotence],
      );
      if (existante.rows[0]) {
        const ligne = existante.rows[0]!;
        if (ligne.empreinte_requete !== empreinte) {
          throw new ErreurMetier('CLE_IDEMPOTENCE_REUTILISEE', 'Clé d’idempotence déjà utilisée.');
        }
        if (ligne.statut === 'EN_COURS') {
          throw new ErreurMetier('REQUETE_IDEMPOTENTE_EN_COURS', 'Requête idempotente en cours.');
        }
        return { table: ligne.reponse as TableCoefficientsDegressifs, rejouee: true };
      }
      await client.query(
        `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
         VALUES ($1,$2,$3,'POST','POST /api/v1/tables-coefficients-degressifs',$4)`,
        [cleIdempotence, utilisateurId, entiteId, empreinte],
      );
      try {
        const ids: string[] = [];
        for (const l of demande.lignes) {
          const id = randomUUID();
          ids.push(id);
          await client.query(
            `INSERT INTO comptabilite.coefficient_degressif
               (id, entite_id, type_plan, duree_min_mois, duree_max_mois, coefficient,
                date_effet, statut, initie_par, cree_par, version)
             VALUES ($1,$2,$3,$4,$5,$6::numeric,$7::date,'BROUILLON',$8,$8,1)`,
            [
              id,
              entiteId,
              demande.typePlan,
              l.dureeMinMois,
              l.dureeMaxMois,
              l.coefficient,
              demande.dateEffet,
              utilisateurId,
            ],
          );
        }
        const table = await this.lireParGroupe(
          client,
          entiteId,
          demande.typePlan,
          demande.dateEffet,
          'BROUILLON',
        );
        await client.query(
          `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 201, reponse = $3::jsonb
           WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence, JSON.stringify(table)],
        );
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'coefficient_degressif',
          ids[0]!,
          { typePlan: demande.typePlan, lignes: demande.lignes.length },
          contexte,
        );
        return { table, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async valider(
    entiteId: string,
    idLigne: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<TableCoefficientsDegressifs> {
    return this.base.avecEntites([entiteId], async (client) => {
      const pivot = await client.query<{
        type_plan: string;
        date_effet: Date;
        statut: string;
        initie_par: string;
        version: number;
      }>(
        `SELECT type_plan, date_effet, statut, initie_par, version
         FROM comptabilite.coefficient_degressif
         WHERE entite_id = $1 AND id = $2`,
        [entiteId, idLigne],
      );
      if (!pivot.rows[0])
        throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Table de coefficients introuvable.');
      const p = pivot.rows[0]!;
      if (Number(p.version) !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (p.statut !== 'BROUILLON' && p.statut !== 'SOUMIS') {
        throw new ErreurMetier('TRANSITION_INTERDITE', `Statut « ${p.statut} » non validable.`);
      }
      if (p.initie_par === utilisateurId) {
        throw new ErreurMetier('SEPARATION_DES_TACHES', 'L’initiateur ne peut pas valider (RG-DRT-01).', {
          regle: 'RG-DRT-01',
        });
      }

      await client.query(
        `UPDATE comptabilite.coefficient_degressif
         SET statut = 'REMPLACE', modifie_par = $4, modifie_le = now(), version = version + 1
         WHERE entite_id = $1 AND type_plan = $2 AND statut = 'VALIDE'
           AND date_effet <= $3::date`,
        [entiteId, p.type_plan, p.date_effet, utilisateurId],
      );

      await client.query(
        `UPDATE comptabilite.coefficient_degressif
         SET statut = 'VALIDE', valide_par = $4, valide_le = now(),
             modifie_par = $4, modifie_le = now(), version = version + 1
         WHERE entite_id = $1 AND type_plan = $2 AND date_effet = $3::date
           AND statut IN ('BROUILLON', 'SOUMIS')`,
        [entiteId, p.type_plan, p.date_effet, utilisateurId],
      );

      const table = await this.lireParGroupe(
        client,
        entiteId,
        p.type_plan,
        p.date_effet.toISOString().slice(0, 10),
        'VALIDE',
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'coefficient_degressif',
        idLigne,
        { statut: p.statut },
        { statut: 'VALIDE' },
        contexte,
        'Validation table coefficients dégressifs',
      );
      return table;
    });
  }

  private validerLignes(lignes: CreationTableCoefficientsDegressifs['lignes']): void {
    if (!lignes?.length) throw new ErreurMetier('REQUETE_INVALIDE', 'Au moins une tranche est requise.');
    const triees = [...lignes].sort((a, b) => a.dureeMinMois - b.dureeMinMois);
    for (let i = 0; i < triees.length; i++) {
      const l = triees[i]!;
      if (l.dureeMinMois < 1 || l.dureeMaxMois < l.dureeMinMois) {
        throw new ErreurMetier('REQUETE_INVALIDE', `Tranche ${i + 1} invalide.`);
      }
      const coeff = Number(l.coefficient);
      if (!Number.isFinite(coeff) || coeff <= 0) {
        throw new ErreurMetier('REQUETE_INVALIDE', `Coefficient tranche ${i + 1} invalide.`);
      }
      if (i > 0) {
        const prev = triees[i - 1]!;
        if (l.dureeMinMois <= prev.dureeMaxMois) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'Les tranches ne doivent pas se chevaucher.');
        }
      }
    }
  }

  private async lignesTable(
    client: PoolClient,
    entiteId: string,
    typePlan: string,
    dateEffet: Date | string,
    statut: string,
  ): Promise<LigneCoeff[]> {
    const r = await client.query<LigneCoeff>(
      `SELECT id, duree_min_mois, duree_max_mois, coefficient::text
       FROM comptabilite.coefficient_degressif
       WHERE entite_id = $1 AND type_plan = $2 AND date_effet = $3::date AND statut = $4
       ORDER BY duree_min_mois`,
      [entiteId, typePlan, dateEffet, statut],
    );
    return r.rows;
  }

  private async lireParGroupe(
    client: PoolClient,
    entiteId: string,
    typePlan: string,
    dateEffet: string | Date,
    statut: string,
  ): Promise<TableCoefficientsDegressifs> {
    const meta = await client.query<{
      type_plan: string;
      date_effet: Date;
      statut: string;
      version: number;
      cree_le: Date;
      cree_par: string;
      modifie_le: Date | null;
      modifie_par: string | null;
    }>(
      `SELECT type_plan, date_effet, statut, max(version) AS version,
              min(cree_le) AS cree_le, min(cree_par::text)::uuid AS cree_par,
              max(modifie_le) AS modifie_le, max(modifie_par::text)::uuid AS modifie_par
       FROM comptabilite.coefficient_degressif
       WHERE entite_id = $1 AND type_plan = $2 AND date_effet = $3::date AND statut = $4
       GROUP BY type_plan, date_effet, statut`,
      [entiteId, typePlan, dateEffet, statut],
    );
    if (!meta.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Table de coefficients introuvable.');
    const lignes = await this.lignesTable(client, entiteId, typePlan, dateEffet, statut);
    return this.mapTable(entiteId, meta.rows[0]!, lignes);
  }

  private mapTable(
    entiteId: string,
    meta: {
      type_plan: string;
      date_effet: Date;
      statut: string;
      version: number;
      cree_le: Date;
      cree_par: string;
      modifie_le?: Date | null;
      modifie_par?: string | null;
    },
    lignes: LigneCoeff[],
  ): TableCoefficientsDegressifs {
    const statutValidation =
      meta.statut === 'VALIDE'
        ? 'EN_VIGUEUR'
        : meta.statut === 'REMPLACE'
          ? 'REMPLACEE'
          : 'EN_ATTENTE_VALIDATION';
    return {
      id: lignes[0]!.id,
      entiteId,
      typePlan: meta.type_plan as TableCoefficientsDegressifs['typePlan'],
      lignes: lignes.map((l) => ({
        dureeMinMois: l.duree_min_mois,
        dureeMaxMois: l.duree_max_mois ?? l.duree_min_mois,
        coefficient: l.coefficient,
      })),
      dateEffet:
        meta.date_effet instanceof Date
          ? meta.date_effet.toISOString().slice(0, 10)
          : String(meta.date_effet),
      statutValidation,
      version: Math.max(1, Number(meta.version)),
      creeLe: meta.cree_le.toISOString(),
      creePar: String(meta.cree_par),
      ...(meta.modifie_le ? { modifieLe: meta.modifie_le.toISOString() } : {}),
      ...(meta.modifie_par ? { modifiePar: String(meta.modifie_par) } : {}),
    };
  }
}
