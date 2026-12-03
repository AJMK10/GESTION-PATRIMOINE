import { Inject, Injectable } from '@nestjs/common';
import type { BienPortail, PageBienPortail, PieceASigner } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';

import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';

/** Portail détenteur (US-047 T1). */
@Injectable()
export class PortailService {
  constructor(@Inject(BaseDeDonnees) private readonly base: BaseDeDonnees) {}

  async mesBiens(entiteId: string, agentId: string, page: number, taille: number): Promise<PageBienPortail> {
    return this.base.avecEntites([entiteId], async (client) => {
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n
         FROM mouvement.affectation a
         JOIN patrimoine.bien b ON b.id = a.bien_id
         WHERE a.entite_id = $1 AND a.detenteur_agent_id = $2 AND a.date_fin IS NULL
           AND b.statut NOT IN ('SORTI', 'REFORME')`,
        [entiteId, agentId],
      );
      const rows = await client.query(
        `SELECT b.id, b.code_bien, b.libelle, ep.libelle AS etat_physique,
                a.date_debut, c.id AS cat_id, c.code AS cat_code, c.libelle AS cat_libelle,
                l.id AS loc_id, l.code AS loc_code, l.libelle AS loc_libelle
         FROM mouvement.affectation a
         JOIN patrimoine.bien b ON b.id = a.bien_id
         JOIN referentiel.categorie c ON c.id = b.categorie_id
         LEFT JOIN referentiel.valeur_referentiel ep ON ep.id = b.etat_physique_id
         LEFT JOIN referentiel.localisation l ON l.id = coalesce(a.localisation_id, b.localisation_id)
         WHERE a.entite_id = $1 AND a.detenteur_agent_id = $2 AND a.date_fin IS NULL
           AND b.statut NOT IN ('SORTI', 'REFORME')
         ORDER BY b.code_bien
         LIMIT $3 OFFSET $4`,
        [entiteId, agentId, taille, (page - 1) * taille],
      );
      return {
        donnees: rows.rows.map((r) => mapBien(r as Record<string, unknown>)),
        page,
        taille,
        total: Number(total.rows[0]!.n),
      };
    });
  }

  async monBien(entiteId: string, agentId: string, bienId: string): Promise<BienPortail> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `SELECT b.id, b.code_bien, b.libelle, ep.libelle AS etat_physique,
                a.date_debut, c.id AS cat_id, c.code AS cat_code, c.libelle AS cat_libelle,
                l.id AS loc_id, l.code AS loc_code, l.libelle AS loc_libelle
         FROM mouvement.affectation a
         JOIN patrimoine.bien b ON b.id = a.bien_id
         JOIN referentiel.categorie c ON c.id = b.categorie_id
         LEFT JOIN referentiel.valeur_referentiel ep ON ep.id = b.etat_physique_id
         LEFT JOIN referentiel.localisation l ON l.id = coalesce(a.localisation_id, b.localisation_id)
         WHERE a.entite_id = $1 AND a.detenteur_agent_id = $2 AND a.bien_id = $3 AND a.date_fin IS NULL`,
        [entiteId, agentId, bienId],
      );
      if (!r.rows[0])
        throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable dans votre portefeuille.');
      return mapBien(r.rows[0]! as Record<string, unknown>);
    });
  }

  async piecesASigner(entiteId: string, agentId: string): Promise<PieceASigner[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const rows = await client.query<{
        id: string;
        type_piece: string;
        numero: string;
        date_effet: Date;
        document_id: string | null;
        empreinte: string | null;
        cree_le: Date;
        nb: string;
      }>(
        `SELECT p.id, p.type_piece, p.numero, p.date_effet,
                d.id AS document_id,
                (
                  SELECT v.empreinte_sha256 FROM document.version_document v
                  WHERE v.document_id = d.id
                  ORDER BY v.numero_version DESC LIMIT 1
                ) AS empreinte,
                p.cree_le,
                (SELECT count(*)::text FROM mouvement.ligne_mouvement l WHERE l.piece_id = p.id) AS nb
         FROM mouvement.piece_mouvement p
         LEFT JOIN document.document d
           ON d.objet_type = 'piece_mouvement' AND d.objet_id = p.id AND d.supprime_le IS NULL
         WHERE p.entite_id = $1
           AND p.statut = 'VALIDE'
           AND (
             p.detenteur_agent_id = $2
             OR p.signataire_agent_id = $2
           )
           AND p.signe_le IS NULL
         ORDER BY p.cree_le DESC
         LIMIT 100`,
        [entiteId, agentId],
      );
      return rows.rows.map((r) => ({
        pieceType: 'PIECE_MOUVEMENT' as const,
        pieceId: r.id,
        typePiece: r.type_piece,
        numero: r.numero,
        date:
          r.date_effet instanceof Date
            ? r.date_effet.toISOString().slice(0, 10)
            : String(r.date_effet).slice(0, 10),
        nombreBiens: Number(r.nb),
        documentId: r.document_id ?? r.id,
        empreinteDocument: r.empreinte ?? '0'.repeat(64),
        enAttenteDepuis: r.cree_le instanceof Date ? r.cree_le.toISOString() : String(r.cree_le),
      }));
    });
  }
}

function mapBien(r: Record<string, unknown>): BienPortail {
  return {
    id: String(r['id']),
    codeBien: String(r['code_bien']),
    libelle: String(r['libelle']),
    categorie: {
      id: String(r['cat_id']),
      code: String(r['cat_code']),
      libelle: String(r['cat_libelle']),
    },
    localisation:
      r['loc_id'] != null
        ? {
            id: String(r['loc_id']),
            code: String(r['loc_code']),
            libelle: String(r['loc_libelle']),
          }
        : null,
    ...(r['date_debut'] instanceof Date
      ? { dateAffectation: r['date_debut'].toISOString().slice(0, 10) }
      : r['date_debut'] != null
        ? { dateAffectation: String(r['date_debut']).slice(0, 10) }
        : {}),
    ...(r['etat_physique'] != null ? { etatPhysique: String(r['etat_physique']) } : {}),
    photoDocumentId: null,
  };
}
