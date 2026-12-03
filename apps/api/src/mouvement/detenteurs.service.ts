import { Inject, Injectable } from '@nestjs/common';
import type { AttestationNonDetention, BienResume, FicheDetenteur, PageBienResume } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';

import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';

type TypeDetenteur = 'agent' | 'structure';

/** Fiche détenteur (US-043). */
@Injectable()
export class DetenteursService {
  constructor(@Inject(BaseDeDonnees) private readonly base: BaseDeDonnees) {}

  async lireFiche(entiteId: string, type: TypeDetenteur, detenteurId: string): Promise<FicheDetenteur> {
    return this.base.avecEntites([entiteId], async (client) => {
      if (type === 'agent') {
        const agent = await client.query<{
          id: string;
          matricule: string;
          nom: string;
          prenoms: string;
          structure_id: string;
          structure_code: string | null;
          structure_libelle: string | null;
          fonction: string | null;
          statut: string;
        }>(
          `SELECT a.id, a.matricule, a.nom, a.prenoms, a.structure_id, a.fonction, a.statut,
                  s.code AS structure_code, s.libelle AS structure_libelle
           FROM referentiel.agent a
           LEFT JOIN referentiel.structure s ON s.id = a.structure_id
           WHERE a.entite_id = $1 AND a.id = $2`,
          [entiteId, detenteurId],
        );
        if (!agent.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Agent introuvable.');
        const a = agent.rows[0]!;
        const stats = await this.statsAgent(client, entiteId, detenteurId);
        return {
          detenteur: {
            type: 'AGENT',
            id: a.id,
            libelle: `${a.prenoms} ${a.nom}`.trim(),
          },
          structure: a.structure_id
            ? {
                id: a.structure_id,
                ...(a.structure_code ? { code: a.structure_code } : {}),
                ...(a.structure_libelle ? { libelle: a.structure_libelle } : {}),
              }
            : null,
          matricule: a.matricule,
          ...(a.fonction ? { fonction: a.fonction } : {}),
          statutAgent: a.statut as FicheDetenteur['statutAgent'],
          nombreBiensActuels: stats.nombre,
          ...(stats.valeurOrigine
            ? { valeurOrigineTotale: stats.valeurOrigine, devise: 'XOF' as const }
            : {}),
          piecesEnAttenteSignature: stats.piecesAttente,
          quitusDelivrable: stats.nombre === 0 && stats.piecesAttente === 0,
          derniereAttestationId: stats.derniereAttestationId,
        };
      }

      const structure = await client.query<{ id: string; code: string; libelle: string }>(
        `SELECT id, code, libelle FROM referentiel.structure WHERE entite_id = $1 AND id = $2`,
        [entiteId, detenteurId],
      );
      if (!structure.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Structure introuvable.');
      const s = structure.rows[0]!;
      const stats = await this.statsStructure(client, entiteId, detenteurId);
      return {
        detenteur: { type: 'STRUCTURE', id: s.id, libelle: s.libelle },
        structure: { id: s.id, code: s.code, libelle: s.libelle },
        nombreBiensActuels: stats.nombre,
        ...(stats.valeurOrigine ? { valeurOrigineTotale: stats.valeurOrigine, devise: 'XOF' as const } : {}),
        piecesEnAttenteSignature: stats.piecesAttente,
        quitusDelivrable: false,
        derniereAttestationId: null,
      };
    });
  }

  async listerBiens(
    entiteId: string,
    type: TypeDetenteur,
    detenteurId: string,
    page: number,
    taille: number,
    actuels: boolean,
  ): Promise<PageBienResume> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.assurerExiste(client, entiteId, type, detenteurId);
      const offset = (page - 1) * taille;
      const colDet = type === 'agent' ? 'detenteur_agent_id' : 'detenteur_structure_id';
      const filtreDet = actuels
        ? `b.${colDet} = $2::uuid AND b.statut = 'EN_SERVICE'`
        : `EXISTS (
             SELECT 1 FROM mouvement.affectation af
             WHERE af.bien_id = b.id AND af.${colDet} = $2::uuid AND af.date_fin IS NOT NULL
           )`;

      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM patrimoine.bien b WHERE b.entite_id = $1 AND ${filtreDet}`,
        [entiteId, detenteurId],
      );
      const rows = await client.query<{
        id: string;
        code_bien: string;
        libelle: string;
        nature: string;
        statut: string;
        categorie_id: string;
        localisation_id: string | null;
        localisation_libelle: string | null;
        categorie_code: string | null;
        categorie_libelle: string | null;
        valeur_origine: string;
        devise_tenue: string;
      }>(
        `SELECT b.id, b.code_bien, b.libelle, b.nature, b.statut, b.categorie_id, b.localisation_id,
                b.valeur_origine::text, e.devise_tenue,
                l.libelle AS localisation_libelle, c.code AS categorie_code, c.libelle AS categorie_libelle
         FROM patrimoine.bien b
         JOIN referentiel.entite e ON e.id = b.entite_id
         LEFT JOIN referentiel.localisation l ON l.id = b.localisation_id
         LEFT JOIN referentiel.categorie c ON c.id = b.categorie_id
         WHERE b.entite_id = $1 AND ${filtreDet}
         ORDER BY b.code_bien
         LIMIT $3 OFFSET $4`,
        [entiteId, detenteurId, taille, offset],
      );

      const donnees: BienResume[] = rows.rows.map((r) => ({
        id: r.id,
        codeBien: r.code_bien,
        libelle: r.libelle,
        nature: r.nature as BienResume['nature'],
        statut: r.statut as BienResume['statut'],
        categorieId: r.categorie_id,
        categorie: {
          id: r.categorie_id,
          ...(r.categorie_code ? { code: r.categorie_code } : {}),
          ...(r.categorie_libelle ? { libelle: r.categorie_libelle } : {}),
        },
        ...(r.localisation_id
          ? {
              localisation: {
                id: r.localisation_id,
                ...(r.localisation_libelle ? { libelle: r.localisation_libelle } : {}),
              },
            }
          : {}),
        valeurOrigine: r.valeur_origine,
        devise: r.devise_tenue as BienResume['devise'],
      }));
      return {
        donnees,
        page,
        taille,
        total: Number(total.rows[0]!.n),
      };
    });
  }

  async listerQuitus(
    entiteId: string,
    type: TypeDetenteur,
    detenteurId: string,
  ): Promise<AttestationNonDetention[]> {
    if (type !== 'agent') return [];
    return this.base.avecEntites([entiteId], async (client) => {
      await this.assurerExiste(client, entiteId, type, detenteurId);
      const rows = await client.query<{
        id: string;
        entite_id: string;
        numero: string;
        agent_id: string;
        date_attestation: string;
        statut: string;
        demande_par: string;
        jeton_verification: string;
        document_id: string | null;
        version: number;
        cree_le: Date;
      }>(
        `SELECT id, entite_id, numero, agent_id, date_attestation::text, statut, demande_par,
                jeton_verification, document_id, version, cree_le
         FROM mouvement.attestation_non_detention
         WHERE entite_id = $1 AND agent_id = $2
         ORDER BY date_attestation DESC, cree_le DESC`,
        [entiteId, detenteurId],
      );
      return rows.rows.map((r) => mapAttestation(r));
    });
  }

  private async assurerExiste(
    client: import('pg').PoolClient,
    entiteId: string,
    type: TypeDetenteur,
    detenteurId: string,
  ): Promise<void> {
    if (type === 'agent') {
      const r = await client.query(`SELECT 1 FROM referentiel.agent WHERE entite_id = $1 AND id = $2`, [
        entiteId,
        detenteurId,
      ]);
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Agent introuvable.');
    } else {
      const r = await client.query(`SELECT 1 FROM referentiel.structure WHERE entite_id = $1 AND id = $2`, [
        entiteId,
        detenteurId,
      ]);
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Structure introuvable.');
    }
  }

  private async statsAgent(
    client: import('pg').PoolClient,
    entiteId: string,
    agentId: string,
  ): Promise<{
    nombre: number;
    valeurOrigine: string | null;
    piecesAttente: number;
    derniereAttestationId: string | null;
  }> {
    const biens = await client.query<{ n: string; total: string | null }>(
      `SELECT count(*)::text AS n, coalesce(sum(valeur_origine), 0)::text AS total
       FROM patrimoine.bien
       WHERE entite_id = $1 AND detenteur_agent_id = $2 AND statut = 'EN_SERVICE'`,
      [entiteId, agentId],
    );
    const pieces = await client.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM mouvement.piece_mouvement
       WHERE entite_id = $1 AND detenteur_agent_id = $2
         AND statut IN ('VALIDE', 'SOUMIS', 'EN_VALIDATION')
         AND type_piece = 'PV_PRISE_EN_CHARGE'`,
      [entiteId, agentId],
    );
    const att = await client.query<{ id: string }>(
      `SELECT id FROM mouvement.attestation_non_detention
       WHERE entite_id = $1 AND agent_id = $2 AND statut = 'DELIVREE'
       ORDER BY date_attestation DESC, cree_le DESC LIMIT 1`,
      [entiteId, agentId],
    );
    return {
      nombre: Number(biens.rows[0]!.n),
      valeurOrigine: biens.rows[0]!.total,
      piecesAttente: Number(pieces.rows[0]!.n),
      derniereAttestationId: att.rows[0]?.id ?? null,
    };
  }

  private async statsStructure(
    client: import('pg').PoolClient,
    entiteId: string,
    structureId: string,
  ): Promise<{ nombre: number; valeurOrigine: string | null; piecesAttente: number }> {
    const biens = await client.query<{ n: string; total: string | null }>(
      `SELECT count(*)::text AS n, coalesce(sum(valeur_origine), 0)::text AS total
       FROM patrimoine.bien
       WHERE entite_id = $1 AND detenteur_structure_id = $2 AND statut = 'EN_SERVICE'`,
      [entiteId, structureId],
    );
    const pieces = await client.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM mouvement.piece_mouvement
       WHERE entite_id = $1 AND detenteur_structure_id = $2
         AND statut IN ('VALIDE', 'SOUMIS', 'EN_VALIDATION')`,
      [entiteId, structureId],
    );
    return {
      nombre: Number(biens.rows[0]!.n),
      valeurOrigine: biens.rows[0]!.total,
      piecesAttente: Number(pieces.rows[0]!.n),
    };
  }
}

function mapAttestation(r: {
  id: string;
  entite_id: string;
  numero: string;
  agent_id: string;
  date_attestation: string;
  statut: string;
  demande_par: string;
  jeton_verification: string;
  document_id: string | null;
  version: number;
  cree_le: Date;
}): AttestationNonDetention {
  const statutApi =
    r.statut === 'BROUILLON'
      ? 'BROUILLON'
      : r.statut === 'SOUMIS'
        ? 'SOUMISE'
        : r.statut === 'ANNULEE'
          ? 'ANNULEE'
          : 'CLOTUREE';
  return {
    id: r.id,
    entiteId: r.entite_id,
    numero: r.numero,
    statut: statutApi,
    initiateurId: r.demande_par,
    agentId: r.agent_id,
    dateEmission: r.date_attestation,
    jetonVerification: r.jeton_verification,
    ...(r.document_id ? { documentId: r.document_id } : {}),
    version: r.version,
    creeLe: r.cree_le.toISOString(),
  };
}
