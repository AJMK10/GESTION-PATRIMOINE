import { Inject, Injectable } from '@nestjs/common';
import type {
  CreationDefinitionCircuit,
  DefinitionCircuit,
  EtapeCircuit,
  ModificationDefinitionCircuit,
  PageDefinitionCircuit,
  StatutDefinitionCircuit,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';

import { BaseDeDonnees } from '../base-de-donnees.service.js';
import { jour } from '../jour.js';

const STATUT_API: Record<string, StatutDefinitionCircuit> = {
  BROUILLON: 'BROUILLON',
  SOUMIS: 'EN_ATTENTE_APPROBATION',
  VALIDE: 'EN_VIGUEUR',
  REJETE: 'BROUILLON',
  REMPLACE: 'REMPLACEE',
};

const STATUT_DB: Record<StatutDefinitionCircuit, string[]> = {
  BROUILLON: ['BROUILLON', 'REJETE'],
  EN_ATTENTE_APPROBATION: ['SOUMIS'],
  EN_VIGUEUR: ['VALIDE'],
  REMPLACEE: ['REMPLACE'],
};

const TYPES_OBJET = new Set([
  'PIECE_ENTREE',
  'PIECE_MOUVEMENT',
  'PIECE_PATRIMOINE',
  'OPERATION_VALORISATION',
  'DOSSIER_SORTIE',
  'EXECUTION_SORTIE',
  'CAMPAGNE',
  'ECART_INVENTAIRE',
  'PARAMETRE',
  'ATTRIBUTION_PROFIL',
  'IMPORT',
  'CLOTURE',
  'TRAITEMENT_DOTATION',
]);

type ClientSql = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount?: number | null }>;
};

/** Définitions de circuits de validation (US-090). */
@Injectable()
export class CircuitsService {
  constructor(@Inject(BaseDeDonnees) private readonly base: BaseDeDonnees) {}

  async lister(
    entiteId: string,
    filtres: {
      page: number;
      taille: number;
      typeObjet?: string;
      statut?: StatutDefinitionCircuit[];
      q?: string;
    },
  ): Promise<PageDefinitionCircuit> {
    return this.base.avecEntites([entiteId], async (client) => {
      const clauses = ['c.entite_id = $1'];
      const vals: unknown[] = [entiteId];
      if (filtres.typeObjet) {
        vals.push(filtres.typeObjet);
        clauses.push(`c.type_objet = $${vals.length}`);
      }
      if (filtres.statut?.length) {
        const db = filtres.statut.flatMap((s) => STATUT_DB[s] ?? []);
        if (db.length) {
          vals.push(db);
          clauses.push(`c.statut = ANY($${vals.length}::text[])`);
        }
      }
      if (filtres.q?.trim()) {
        vals.push(`%${filtres.q.trim()}%`);
        clauses.push(`(c.code ILIKE $${vals.length} OR c.libelle ILIKE $${vals.length})`);
      }
      const where = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM workflow.definition_circuit c WHERE ${where}`,
        vals,
      );
      vals.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const rows = await client.query(
        `SELECT c.* FROM workflow.definition_circuit c
         WHERE ${where}
         ORDER BY c.code, c.numero_version DESC
         LIMIT $${vals.length - 1} OFFSET $${vals.length}`,
        vals,
      );
      const donnees: DefinitionCircuit[] = [];
      for (const row of rows.rows) {
        const id = String((row as Record<string, unknown>)['id']);
        const etapes = await this.etapes(client, id);
        donnees.push(this.map(row as Record<string, unknown>, etapes));
      }
      return {
        donnees,
        page: filtres.page,
        taille: filtres.taille,
        total: Number(total.rows[0]?.n ?? 0),
      };
    });
  }

  async lire(entiteId: string, id: string): Promise<DefinitionCircuit> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT c.* FROM workflow.definition_circuit c WHERE c.entite_id = $1 AND c.id = $2`,
        [entiteId, id],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Circuit introuvable.');
      const etapes = await this.etapes(client, id);
      return this.map(r.rows[0] as Record<string, unknown>, etapes);
    });
  }

  async creer(
    entiteId: string,
    acteurId: string,
    corps: CreationDefinitionCircuit,
  ): Promise<DefinitionCircuit> {
    this.validerTypeObjet(corps.typeObjet);
    const etapes = this.normaliserEtapes(corps.etapes);
    const code = corps.code.trim().toUpperCase().slice(0, 40);
    const libelle = corps.libelle.trim().slice(0, 150);

    return this.base.avecEntites([entiteId], async (client) => {
      const doublon = await client.query(
        `SELECT 1 FROM workflow.definition_circuit
         WHERE entite_id = $1 AND code = $2 AND statut IN ('BROUILLON', 'REJETE', 'SOUMIS')
         LIMIT 1`,
        [entiteId, code],
      );
      if (doublon.rows[0]) {
        throw new ErreurMetier(
          'DOUBLON',
          `Un circuit « ${code} » est déjà en cours (brouillon, soumis ou rejeté).`,
        );
      }

      const versionRow = await client.query(
        `SELECT coalesce(max(numero_version), 0)::int AS n
         FROM workflow.definition_circuit WHERE entite_id = $1 AND code = $2`,
        [entiteId, code],
      );
      const numeroVersion = Number((versionRow.rows[0] as { n: number } | undefined)?.n ?? 0) + 1;

      const insert = await client.query(
        `INSERT INTO workflow.definition_circuit
           (entite_id, code, libelle, type_objet, numero_version, date_effet, statut, initie_par, cree_par)
         VALUES ($1, $2, $3, $4, $5, current_date, 'BROUILLON', $6, $6)
         RETURNING *`,
        [entiteId, code, libelle, corps.typeObjet, numeroVersion, acteurId],
      );
      const row = insert.rows[0] as Record<string, unknown>;
      const circuitId = String(row['id']);
      await this.ecrireEtapes(client, entiteId, circuitId, acteurId, etapes);
      return this.map(row, await this.etapes(client, circuitId));
    });
  }

  async modifier(
    entiteId: string,
    id: string,
    versionAttendue: number,
    acteurId: string,
    patch: ModificationDefinitionCircuit,
  ): Promise<DefinitionCircuit> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      const statut = String(avant['statut']);
      if (statut !== 'BROUILLON' && statut !== 'REJETE') {
        throw new ErreurMetier(
          'STATUT_NON_MODIFIABLE',
          'Seuls les circuits brouillon ou rejetés peuvent être modifiés.',
        );
      }

      const libelle =
        patch.libelle !== undefined ? patch.libelle.trim().slice(0, 150) : String(avant['libelle']);
      if (!libelle) throw new ErreurMetier('REQUETE_INVALIDE', 'Libellé obligatoire.');

      await client.query(
        `UPDATE workflow.definition_circuit
         SET libelle = $2,
             modifie_le = clock_timestamp(),
             modifie_par = $3,
             version = version + 1
         WHERE id = $1`,
        [id, libelle, acteurId],
      );

      if (patch.etapes !== undefined) {
        const etapes = this.normaliserEtapes(patch.etapes);
        await client.query(`DELETE FROM workflow.etape_circuit WHERE circuit_id = $1`, [id]);
        await this.ecrireEtapes(client, entiteId, id, acteurId, etapes);
      }

      const apres = await client.query(`SELECT * FROM workflow.definition_circuit WHERE id = $1`, [id]);
      return this.map(apres.rows[0] as Record<string, unknown>, await this.etapes(client, id));
    });
  }

  async soumettre(
    entiteId: string,
    id: string,
    versionAttendue: number,
    acteurId: string,
  ): Promise<DefinitionCircuit> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      const statut = String(avant['statut']);
      if (statut !== 'BROUILLON' && statut !== 'REJETE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Seuls les brouillons / rejetés peuvent être soumis.');
      }
      const etapes = await this.etapes(client, id);
      if (etapes.length === 0) {
        throw new ErreurMetier('REGLE_VIOLEE', 'Le circuit doit comporter au moins une étape.');
      }
      await client.query(
        `UPDATE workflow.definition_circuit
         SET statut = 'SOUMIS',
             modifie_le = clock_timestamp(),
             modifie_par = $2,
             version = version + 1
         WHERE id = $1`,
        [id, acteurId],
      );
      const apres = await client.query(`SELECT * FROM workflow.definition_circuit WHERE id = $1`, [id]);
      return this.map(apres.rows[0] as Record<string, unknown>, await this.etapes(client, id));
    });
  }

  async approuver(
    entiteId: string,
    id: string,
    versionAttendue: number,
    acteurId: string,
  ): Promise<DefinitionCircuit> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (String(avant['statut']) !== 'SOUMIS') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Seul un circuit soumis peut être approuvé.');
      }
      if (String(avant['initie_par']) === acteurId) {
        throw new ErreurMetier(
          'REGLE_VIOLEE',
          'Séparation des tâches : l’initiateur ne peut pas approuver ce circuit.',
          { regle: 'RG-DRT-01' },
        );
      }

      const code = String(avant['code']);
      await client.query(
        `UPDATE workflow.definition_circuit
         SET statut = 'REMPLACE',
             modifie_le = clock_timestamp(),
             modifie_par = $3,
             version = version + 1
         WHERE entite_id = $1 AND code = $2 AND statut = 'VALIDE' AND id <> $4`,
        [entiteId, code, acteurId, id],
      );

      await client.query(
        `UPDATE workflow.definition_circuit
         SET statut = 'VALIDE',
             date_effet = current_date,
             valide_par = $2,
             valide_le = clock_timestamp(),
             modifie_le = clock_timestamp(),
             modifie_par = $2,
             version = version + 1
         WHERE id = $1`,
        [id, acteurId],
      );

      const apres = await client.query(`SELECT * FROM workflow.definition_circuit WHERE id = $1`, [id]);
      return this.map(apres.rows[0] as Record<string, unknown>, await this.etapes(client, id));
    });
  }

  async rejeter(
    entiteId: string,
    id: string,
    versionAttendue: number,
    acteurId: string,
    motif?: string,
  ): Promise<DefinitionCircuit> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (String(avant['statut']) !== 'SOUMIS') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Seul un circuit soumis peut être rejeté.');
      }
      if (String(avant['initie_par']) === acteurId) {
        throw new ErreurMetier(
          'REGLE_VIOLEE',
          'Séparation des tâches : l’initiateur ne peut pas rejeter ce circuit.',
          { regle: 'RG-DRT-01' },
        );
      }
      void motif;
      await client.query(
        `UPDATE workflow.definition_circuit
         SET statut = 'REJETE',
             modifie_le = clock_timestamp(),
             modifie_par = $2,
             version = version + 1
         WHERE id = $1`,
        [id, acteurId],
      );
      const apres = await client.query(`SELECT * FROM workflow.definition_circuit WHERE id = $1`, [id]);
      return this.map(apres.rows[0] as Record<string, unknown>, await this.etapes(client, id));
    });
  }

  private async verrouiller(
    client: ClientSql,
    entiteId: string,
    id: string,
    versionAttendue: number,
  ): Promise<Record<string, unknown>> {
    const r = await client.query(
      `SELECT * FROM workflow.definition_circuit
       WHERE entite_id = $1 AND id = $2
       FOR UPDATE`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Circuit introuvable.');
    const row = r.rows[0] as Record<string, unknown>;
    const versionApi = Number(row['version'] ?? 0) + 1;
    if (versionApi !== versionAttendue) {
      throw new ErreurMetier('VERSION_PERIMEE', 'Ce circuit a été modifié entre-temps. Rechargez-le.');
    }
    return row;
  }

  private validerTypeObjet(typeObjet: string) {
    if (!TYPES_OBJET.has(typeObjet)) {
      throw new ErreurMetier('REQUETE_INVALIDE', `Type d’objet « ${typeObjet} » non supporté.`);
    }
  }

  private normaliserEtapes(etapes: EtapeCircuit[]): EtapeCircuit[] {
    if (!Array.isArray(etapes) || etapes.length === 0) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Au moins une étape est requise.');
    }
    const triees = [...etapes].sort((a, b) => a.ordre - b.ordre);
    return triees.map((e, index) => {
      const ordre = index + 1;
      const libelle = (e.libelle ?? '').trim().slice(0, 150);
      if (!libelle) throw new ErreurMetier('REQUETE_INVALIDE', `Libellé manquant pour l’étape ${ordre}.`);
      if (e.mode && e.mode !== 'SEQUENTIEL') {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Seul le mode SEQUENTIEL est supporté en L1.');
      }
      const typeAff = e.affectation?.type ?? 'PROFIL';
      if (typeAff !== 'PROFIL') {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Seul l’affectation PROFIL est supportée en L1.');
      }
      const profilCode = (e.affectation?.profilCode ?? '').trim();
      if (!profilCode) {
        throw new ErreurMetier('REQUETE_INVALIDE', `Profil manquant pour l’étape ${ordre}.`);
      }
      const out: EtapeCircuit = {
        ordre,
        libelle,
        mode: 'SEQUENTIEL',
        affectation: { type: 'PROFIL', profilCode },
      };
      if (e.seuilMin != null && e.seuilMin !== '') out.seuilMin = String(e.seuilMin);
      if (e.seuilMax != null && e.seuilMax !== '') out.seuilMax = String(e.seuilMax);
      return out;
    });
  }

  private async ecrireEtapes(
    client: ClientSql,
    entiteId: string,
    circuitId: string,
    acteurId: string,
    etapes: EtapeCircuit[],
  ) {
    for (const e of etapes) {
      const profil = await client.query(`SELECT id FROM identite.profil WHERE code = $1 AND actif LIMIT 1`, [
        e.affectation.profilCode,
      ]);
      if (!profil.rows[0]) {
        throw new ErreurMetier(
          'REGLE_VIOLEE',
          `Profil « ${e.affectation.profilCode} » introuvable ou inactif.`,
        );
      }
      const profilId = String((profil.rows[0] as { id: string }).id);
      await client.query(
        `INSERT INTO workflow.etape_circuit
           (entite_id, circuit_id, rang, libelle, profil_id, seuil_min, seuil_max, cree_par)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [entiteId, circuitId, e.ordre, e.libelle, profilId, e.seuilMin ?? null, e.seuilMax ?? null, acteurId],
      );
    }
  }

  private async etapes(client: ClientSql, circuitId: string): Promise<EtapeCircuit[]> {
    const rows = await client.query(
      `SELECT e.rang, e.libelle, e.seuil_min::text, e.seuil_max::text, e.signature_requise,
              p.code AS profil_code
       FROM workflow.etape_circuit e
       JOIN identite.profil p ON p.id = e.profil_id
       WHERE e.circuit_id = $1
       ORDER BY e.rang`,
      [circuitId],
    );
    return rows.rows.map((raw) => {
      const e = raw as Record<string, unknown>;
      const etape: EtapeCircuit = {
        ordre: Number(e['rang']),
        libelle: String(e['libelle']),
        mode: 'SEQUENTIEL',
        affectation: { type: 'PROFIL', profilCode: String(e['profil_code']) },
      };
      if (e['seuil_min'] != null) etape.seuilMin = String(e['seuil_min']);
      if (e['seuil_max'] != null) etape.seuilMax = String(e['seuil_max']);
      return etape;
    });
  }

  private map(r: Record<string, unknown>, etapes: EtapeCircuit[]): DefinitionCircuit {
    const dateEffet =
      r['date_effet'] instanceof Date
        ? r['date_effet'].toISOString().slice(0, 10)
        : r['date_effet'] != null
          ? jour(r['date_effet'])
          : null;
    return {
      id: String(r['id']),
      entiteId: String(r['entite_id']),
      code: String(r['code']),
      libelle: String(r['libelle']),
      typeObjet: String(r['type_objet']),
      versionDefinition: Number(r['numero_version'] ?? 1),
      statut: STATUT_API[String(r['statut'])] ?? 'BROUILLON',
      dateEffet,
      etapes,
      version: Number(r['version'] ?? 0) + 1,
      ...(r['cree_le'] instanceof Date ? { creeLe: r['cree_le'].toISOString() } : {}),
      ...(r['cree_par'] ? { creePar: String(r['cree_par']) } : {}),
      ...(r['modifie_le'] instanceof Date ? { modifieLe: r['modifie_le'].toISOString() } : {}),
      ...(r['modifie_par'] ? { modifiePar: String(r['modifie_par']) } : {}),
    };
  }
}
