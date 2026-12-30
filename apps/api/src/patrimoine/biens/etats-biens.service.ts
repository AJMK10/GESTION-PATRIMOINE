import { Inject, Injectable } from '@nestjs/common';
import type { EtatEquipement, EtatsEquipements } from '@sigp/contracts';

import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';

/** Code affiché pour un bien dont l'état n'a jamais été noté. */
export const NON_RENSEIGNE = 'NON_RENSEIGNE';

/** Terminal des comptages faits depuis SIGP sur un ordinateur (voir campagnes.service.ts). */
const TERMINAL_WEB = 'SIGP-WEB';

export interface FiltresEtats {
  etat?: string;
  categorieId?: string;
  localisationId?: string;
  q?: string;
  page: number;
  taille: number;
}

interface LigneEtat {
  id: string;
  code_bien: string;
  libelle: string;
  statut: string;
  categorie_libelle: string | null;
  localisation_libelle: string | null;
  detenteur_libelle: string | null;
  etat_code: string | null;
  etat_libelle: string | null;
  note_le: Date | null;
  campagne_code: string | null;
  campagne_libelle: string | null;
  terminal_id: string | null;
}

/**
 * État des équipements : l'état physique de chaque bien en service, tel que noté au dernier
 * comptage d'inventaire (ou sur la fiche du bien). Les biens sortis et réformés ne comptent pas.
 */
@Injectable()
export class EtatsBiensService {
  constructor(@Inject(BaseDeDonnees) private readonly base: BaseDeDonnees) {}

  async lire(entiteId: string, filtres: FiltresEtats): Promise<EtatsEquipements> {
    return this.base.avecEntites([entiteId], async (client) => {
      const clauses = [`b.entite_id = $1`, `b.statut NOT IN ('SORTI', 'REFORME')`];
      const valeurs: unknown[] = [entiteId];
      if (filtres.categorieId) {
        valeurs.push(filtres.categorieId);
        clauses.push(
          `b.categorie_id IN (
             WITH RECURSIVE arbre AS (
               SELECT id FROM referentiel.categorie WHERE id = $${valeurs.length}
               UNION ALL
               SELECT c.id FROM referentiel.categorie c JOIN arbre a ON c.parent_id = a.id
             ) SELECT id FROM arbre
           )`,
        );
      }
      if (filtres.localisationId) {
        valeurs.push(filtres.localisationId);
        clauses.push(
          `b.localisation_id IN (
             WITH RECURSIVE arbre AS (
               SELECT id FROM referentiel.localisation WHERE id = $${valeurs.length}
               UNION ALL
               SELECT l.id FROM referentiel.localisation l JOIN arbre a ON l.parent_id = a.id
             ) SELECT id FROM arbre
           )`,
        );
      }
      if (filtres.q?.trim()) {
        valeurs.push(`%${filtres.q.trim()}%`);
        const n = valeurs.length;
        clauses.push(
          `(b.code_bien ILIKE $${n} OR b.libelle ILIKE $${n} OR coalesce(b.numero_serie, '') ILIKE $${n})`,
        );
      }

      // Résumé par état, avec tous les états du référentiel (même à zéro), du meilleur au pire.
      const resume = await client.query<{ code: string; libelle: string; nombre: string }>(
        `WITH etats AS (
           SELECT DISTINCT ON (v.code) v.id, v.code, v.libelle, v.ordre
           FROM referentiel.valeur_referentiel v
           WHERE v.type_referentiel = 'ETAT_PHYSIQUE' AND (v.entite_id IS NULL OR v.entite_id = $1)
           ORDER BY v.code, v.entite_id NULLS LAST
         ),
         comptes AS (
           SELECT coalesce(v.code, '${NON_RENSEIGNE}') AS code, count(*) AS n
           FROM patrimoine.bien b
           LEFT JOIN referentiel.valeur_referentiel v ON v.id = b.etat_physique_id
           WHERE ${clauses.join(' AND ')}
           GROUP BY 1
         )
         SELECT e.code, e.libelle, coalesce(c.n, 0)::text AS nombre, e.ordre
         FROM etats e LEFT JOIN comptes c ON c.code = e.code
         UNION ALL
         SELECT '${NON_RENSEIGNE}', 'Non noté', coalesce((SELECT n FROM comptes WHERE code = '${NON_RENSEIGNE}'), 0)::text, 1000
         ORDER BY ordre`,
        valeurs,
      );

      const clausesListe = [...clauses];
      const valeursListe = [...valeurs];
      if (filtres.etat === NON_RENSEIGNE) {
        clausesListe.push(`b.etat_physique_id IS NULL`);
      } else if (filtres.etat) {
        valeursListe.push(filtres.etat);
        clausesListe.push(`v.code = $${valeursListe.length}`);
      }
      const where = clausesListe.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM patrimoine.bien b
         LEFT JOIN referentiel.valeur_referentiel v ON v.id = b.etat_physique_id
         WHERE ${where}`,
        valeursListe,
      );
      valeursListe.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const lignes = await client.query<LigneEtat>(
        `SELECT b.id, b.code_bien, b.libelle, b.statut,
                cat.libelle AS categorie_libelle, loc.libelle AS localisation_libelle,
                CASE
                  WHEN ag.id IS NOT NULL THEN trim(coalesce(ag.prenoms, '') || ' ' || coalesce(ag.nom, ''))
                  ELSE st.libelle
                END AS detenteur_libelle,
                v.code AS etat_code, v.libelle AS etat_libelle,
                dc.horodatage_constat AS note_le, ca.code AS campagne_code, ca.libelle AS campagne_libelle,
                dc.terminal_id
         FROM patrimoine.bien b
         LEFT JOIN referentiel.valeur_referentiel v ON v.id = b.etat_physique_id
         LEFT JOIN referentiel.categorie cat ON cat.id = b.categorie_id
         LEFT JOIN referentiel.localisation loc ON loc.id = b.localisation_id
         LEFT JOIN referentiel.agent ag ON ag.id = b.detenteur_agent_id
         LEFT JOIN referentiel.structure st ON st.id = b.detenteur_structure_id
         LEFT JOIN LATERAL (
           SELECT c.horodatage_constat, c.campagne_id, c.terminal_id
           FROM inventaire.constat c
           WHERE c.bien_id = b.id AND c.etat_physique_id IS NOT NULL AND NOT c.est_annulation
           ORDER BY c.horodatage_constat DESC LIMIT 1
         ) dc ON true
         LEFT JOIN inventaire.campagne ca ON ca.id = dc.campagne_id
         WHERE ${where}
         ORDER BY coalesce(v.ordre, 0) DESC, b.code_bien
         LIMIT $${valeursListe.length - 1} OFFSET $${valeursListe.length}`,
        valeursListe,
      );

      return {
        resume: resume.rows.map((r) => ({ code: r.code, libelle: r.libelle, nombre: Number(r.nombre) })),
        donnees: lignes.rows.map((r) => this.ligne(r)),
        page: filtres.page,
        taille: filtres.taille,
        total: Number(total.rows[0]?.n ?? 0),
      };
    });
  }

  private ligne(r: LigneEtat): EtatEquipement {
    return {
      bienId: r.id,
      codeBien: r.code_bien,
      libelle: r.libelle,
      statut: r.statut,
      categorieLibelle: r.categorie_libelle,
      localisationLibelle: r.localisation_libelle,
      detenteurLibelle: r.detenteur_libelle || null,
      etatCode: r.etat_code ?? NON_RENSEIGNE,
      etatLibelle: r.etat_libelle ?? 'Non noté',
      noteLe: r.note_le ? r.note_le.toISOString() : null,
      campagneCode: r.campagne_code,
      campagneLibelle: r.campagne_libelle,
      moyen: r.terminal_id ? (r.terminal_id === TERMINAL_WEB ? 'ORDINATEUR' : 'TELEPHONE') : null,
    };
  }
}
