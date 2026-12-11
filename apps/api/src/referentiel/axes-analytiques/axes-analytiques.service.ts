import { Inject, Injectable } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';

import { type ContexteTrace, JournalService } from '../../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';

export type TypeAxe = 'centre-cout' | 'projet';

export type AxeAnalytique = {
  id: string;
  code: string;
  libelle: string;
  actif: boolean;
  dateDebut: string | null;
  dateFin: string | null;
  /** Structures rattachées (centres de coût) ou biens affectés (projets). */
  utilisations: number;
  version: number;
};

export type SaisieAxe = {
  code?: string;
  libelle?: string;
  actif?: boolean;
  dateDebut?: string | null;
  dateFin?: string | null;
};

const TABLES: Record<TypeAxe, { table: string; objet: string; usage: string }> = {
  'centre-cout': {
    table: 'referentiel.centre_cout',
    objet: 'centre_cout',
    usage: '(SELECT count(*)::int FROM referentiel.structure s WHERE s.centre_cout_id = a.id)',
  },
  projet: {
    table: 'referentiel.projet',
    objet: 'projet',
    usage: "(SELECT count(*)::int FROM patrimoine.bien b WHERE b.projet_id = a.id AND b.statut <> 'SORTI')",
  },
};

/**
 * Référentiel organisationnel (REF-03, F-ADM-03) : centres de coût (axe analytique des écritures et
 * de la ventilation des dotations) et projets / programmes (affectation des biens, commandes,
 * biens de bailleurs). Un axe utilisé ne se supprime pas : il se désactive.
 */
@Injectable()
export class AxesAnalytiquesService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async lister(entiteId: string, type: TypeAxe, actifsSeulement: boolean): Promise<AxeAnalytique[]> {
    const t = TABLES[type];
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<Record<string, unknown>>(
        `SELECT a.*, ${type === 'projet' ? 'a.date_debut::text AS dd, a.date_fin::text AS df' : 'NULL AS dd, NULL AS df'},
                ${t.usage} AS utilisations
         FROM ${t.table} a WHERE a.entite_id = $1 AND ($2::boolean = false OR a.actif)
         ORDER BY a.actif DESC, a.code`,
        [entiteId, actifsSeulement],
      );
      return r.rows.map(mapper);
    });
  }

  async creer(
    entiteId: string,
    type: TypeAxe,
    d: Required<Pick<SaisieAxe, 'code' | 'libelle'>> & SaisieAxe,
    acteurId: string,
    contexte: ContexteTrace,
  ): Promise<AxeAnalytique> {
    const t = TABLES[type];
    controlerDates(d);
    return this.base.avecEntites([entiteId], async (client) => {
      const existe = await client.query(`SELECT 1 FROM ${t.table} WHERE entite_id = $1 AND code = $2`, [
        entiteId,
        d.code,
      ]);
      if (existe.rows[0]) throw new ErreurMetier('DOUBLON', `Le code « ${d.code} » existe déjà.`);
      const r = await client.query<{ id: string }>(
        type === 'projet'
          ? `INSERT INTO referentiel.projet (entite_id, code, libelle, date_debut, date_fin, cree_par, version)
             VALUES ($1,$2,$3,$4::date,$5::date,$6,1) RETURNING id`
          : `INSERT INTO referentiel.centre_cout (entite_id, code, libelle, cree_par, version)
             VALUES ($1,$2,$3,$4,1) RETURNING id`,
        type === 'projet'
          ? [entiteId, d.code, d.libelle, d.dateDebut ?? null, d.dateFin ?? null, acteurId]
          : [entiteId, d.code, d.libelle, acteurId],
      );
      const id = r.rows[0]!.id;
      await this.journal.insererCreation(client, entiteId, acteurId, t.objet, id, d, contexte);
      return this.lire(client, entiteId, type, id);
    });
  }

  async modifier(
    entiteId: string,
    type: TypeAxe,
    id: string,
    versionAttendue: number,
    d: SaisieAxe,
    acteurId: string,
    contexte: ContexteTrace,
  ): Promise<AxeAnalytique> {
    const t = TABLES[type];
    controlerDates(d);
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<Record<string, unknown>>(
        `SELECT * FROM ${t.table} WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
      const avant = r.rows[0];
      if (!avant) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Axe analytique introuvable.');
      if (Number(avant['version']) !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      await client.query(
        `UPDATE ${t.table}
         SET libelle = coalesce($2, libelle), actif = coalesce($3, actif),
             ${type === 'projet' ? 'date_debut = CASE WHEN $5 THEN $6::date ELSE date_debut END, date_fin = CASE WHEN $7 THEN $8::date ELSE date_fin END,' : ''}
             modifie_par = $4, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        type === 'projet'
          ? [
              id,
              d.libelle ?? null,
              d.actif ?? null,
              acteurId,
              d.dateDebut !== undefined,
              d.dateDebut ?? null,
              d.dateFin !== undefined,
              d.dateFin ?? null,
            ]
          : [id, d.libelle ?? null, d.actif ?? null, acteurId],
      );
      await this.journal.insererModification(client, entiteId, acteurId, t.objet, id, avant, d, contexte);
      return this.lire(client, entiteId, type, id);
    });
  }

  private async lire(
    client: import('pg').PoolClient,
    entiteId: string,
    type: TypeAxe,
    id: string,
  ): Promise<AxeAnalytique> {
    const t = TABLES[type];
    const r = await client.query<Record<string, unknown>>(
      `SELECT a.*, ${type === 'projet' ? 'a.date_debut::text AS dd, a.date_fin::text AS df' : 'NULL AS dd, NULL AS df'},
              ${t.usage} AS utilisations
       FROM ${t.table} a WHERE a.entite_id = $1 AND a.id = $2`,
      [entiteId, id],
    );
    return mapper(r.rows[0]!);
  }
}

function controlerDates(d: SaisieAxe): void {
  if (d.dateDebut && d.dateFin && d.dateFin < d.dateDebut) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'La date de fin précède la date de début.');
  }
}

function mapper(r: Record<string, unknown>): AxeAnalytique {
  return {
    id: String(r['id']),
    code: String(r['code']),
    libelle: String(r['libelle']),
    actif: Boolean(r['actif']),
    dateDebut: r['dd'] != null ? String(r['dd']) : null,
    dateFin: r['df'] != null ? String(r['df']) : null,
    utilisations: Number(r['utilisations'] ?? 0),
    version: Number(r['version']),
  };
}
