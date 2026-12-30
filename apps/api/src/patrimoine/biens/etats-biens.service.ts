import { Inject, Injectable } from '@nestjs/common';
import type { EtatEquipement, EtatsEquipements } from '@sigp/contracts';

import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';
import { CODES_SANTE, LIBELLES_ALERTES, type CodeAlerte } from '../../supervision/regles-sante.js';

/** Code affiché pour un bien dont l'état n'a jamais été noté. */
export const NON_RENSEIGNE = 'NON_RENSEIGNE';

/** Terminal des comptages faits depuis SIGP sur un ordinateur (voir campagnes.service.ts). */
const TERMINAL_WEB = 'SIGP-WEB';

/**
 * Pannes de l'Agent SIGP qui disent l'usure du matériel. Un disque presque plein est un souci de
 * fichiers, pas d'état physique : il n'en fait pas partie.
 */
const CODES_ETAT_PHYSIQUE = CODES_SANTE.filter((c) => c !== 'DISQUE_PLEIN');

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
  source: 'AGENT' | 'NOTE' | null;
  alertes_agent: string[] | null;
}

/**
 * État des équipements : l'état physique de chaque bien en service. Il vient :
 * - du dernier comptage d'inventaire (ou de la fiche du bien) ;
 * - et, pour un ordinateur suivi par l'Agent SIGP, des pannes matérielles qu'il remonte
 *   (disque, batterie, surchauffe, plantages) : Bon sans alerte, Moyen pour une alerte
 *   « attention », Mauvais pour une panne.
 * Quand les deux existent, le pire l'emporte : l'agent ne voit pas un écran cassé, et un
 * comptage ancien ne doit pas cacher une panne d'aujourd'hui. Les alertes de sécurité
 * (antivirus, pare-feu…) ne changent pas l'état physique. Les biens sortis et réformés ne comptent pas.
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

      // État vu par l'Agent SIGP, puis état retenu pour chaque bien (le pire des deux).
      valeurs.push(CODES_ETAT_PHYSIQUE);
      const codesSante = `$${valeurs.length}::text[]`;
      const avec = `
        etats AS (
          SELECT DISTINCT ON (v.code) v.id, v.code, v.libelle, v.ordre
          FROM referentiel.valeur_referentiel v
          WHERE v.type_referentiel = 'ETAT_PHYSIQUE' AND (v.entite_id IS NULL OR v.entite_id = $1)
          ORDER BY v.code, v.entite_id NULLS LAST
        ),
        agent AS (
          SELECT p.bien_id, max(p.dernier_releve_le) AS vu_le,
                 CASE WHEN bool_or(a.niveau = 'PANNE') THEN 'MAUVAIS'
                      WHEN bool_or(a.niveau = 'ATTENTION') THEN 'MOYEN'
                      ELSE 'BON' END AS code,
                 array_remove(array_agg(DISTINCT a.code), NULL) AS alertes
          FROM supervision.poste p
          LEFT JOIN supervision.alerte a
            ON a.poste_id = p.id AND a.resolue_le IS NULL AND a.code = ANY (${codesSante})
          WHERE p.entite_id = $1 AND p.revoque_le IS NULL AND p.bien_id IS NOT NULL
            AND p.dernier_releve_le IS NOT NULL
          GROUP BY p.bien_id
        ),
        base AS (
          SELECT b.id, ag.vu_le, ag.alertes,
                 CASE WHEN ag.code IS NOT NULL AND (vn.code IS NULL OR ea.ordre > coalesce(en.ordre, 0))
                      THEN 'AGENT' WHEN vn.code IS NOT NULL THEN 'NOTE' END AS source,
                 CASE WHEN ag.code IS NOT NULL AND (vn.code IS NULL OR ea.ordre > coalesce(en.ordre, 0))
                      THEN ag.code ELSE vn.code END AS code
          FROM patrimoine.bien b
          LEFT JOIN referentiel.valeur_referentiel vn ON vn.id = b.etat_physique_id
          LEFT JOIN etats en ON en.code = vn.code
          LEFT JOIN agent ag ON ag.bien_id = b.id
          LEFT JOIN etats ea ON ea.code = ag.code
          WHERE ${clauses.join(' AND ')}
        )`;

      // Résumé par état, avec tous les états du référentiel (même à zéro), du meilleur au pire.
      const resume = await client.query<{ code: string; libelle: string; nombre: string }>(
        `WITH ${avec},
         comptes AS (SELECT coalesce(code, '${NON_RENSEIGNE}') AS code, count(*) AS n FROM base GROUP BY 1)
         SELECT e.code, e.libelle, coalesce(c.n, 0)::text AS nombre, e.ordre
         FROM etats e LEFT JOIN comptes c ON c.code = e.code
         UNION ALL
         SELECT '${NON_RENSEIGNE}', 'Non noté', coalesce((SELECT n FROM comptes WHERE code = '${NON_RENSEIGNE}'), 0)::text, 1000
         ORDER BY ordre`,
        valeurs,
      );

      const valeursListe = [...valeurs];
      let filtreEtat = 'true';
      if (filtres.etat === NON_RENSEIGNE) {
        filtreEtat = `base.code IS NULL`;
      } else if (filtres.etat) {
        valeursListe.push(filtres.etat);
        filtreEtat = `base.code = $${valeursListe.length}`;
      }
      const total = await client.query<{ n: string }>(
        `WITH ${avec} SELECT count(*)::text AS n FROM base WHERE ${filtreEtat}`,
        valeursListe,
      );
      valeursListe.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const lignes = await client.query<LigneEtat>(
        `WITH ${avec}
         SELECT b.id, b.code_bien, b.libelle, b.statut,
                cat.libelle AS categorie_libelle, loc.libelle AS localisation_libelle,
                CASE
                  WHEN ag.id IS NOT NULL THEN trim(coalesce(ag.prenoms, '') || ' ' || coalesce(ag.nom, ''))
                  ELSE st.libelle
                END AS detenteur_libelle,
                e.code AS etat_code, e.libelle AS etat_libelle,
                CASE WHEN base.source = 'AGENT' THEN base.vu_le ELSE dc.horodatage_constat END AS note_le,
                CASE WHEN base.source = 'NOTE' THEN ca.code END AS campagne_code,
                CASE WHEN base.source = 'NOTE' THEN ca.libelle END AS campagne_libelle,
                CASE WHEN base.source = 'NOTE' THEN dc.terminal_id END AS terminal_id,
                base.source, base.alertes AS alertes_agent
         FROM base
         JOIN patrimoine.bien b ON b.id = base.id
         LEFT JOIN etats e ON e.code = base.code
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
         WHERE ${filtreEtat}
         ORDER BY coalesce(e.ordre, 0) DESC, b.code_bien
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
      moyen:
        r.source === 'AGENT'
          ? 'AGENT_SIGP'
          : r.terminal_id
            ? r.terminal_id === TERMINAL_WEB
              ? 'ORDINATEUR'
              : 'TELEPHONE'
            : null,
      pannesAgent:
        r.source === 'AGENT'
          ? (r.alertes_agent ?? []).map((c) => LIBELLES_ALERTES[c as CodeAlerte] ?? c)
          : [],
    };
  }
}
