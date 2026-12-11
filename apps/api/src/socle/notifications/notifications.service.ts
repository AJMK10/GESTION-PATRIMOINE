import { Inject, Injectable } from '@nestjs/common';
import type { Notification, PageNotification, PreferencesNotification } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { BaseDeDonnees } from '../base-de-donnees.service.js';

type CanalApi = 'IN_APP' | 'EMAIL' | 'SMS';

export interface EmissionNotification {
  entiteId: string;
  destinataireId: string;
  typeEvenement: string;
  titre: string;
  message: string;
  objetType?: string | null;
  objetId?: string | null;
  priorite?: 'BASSE' | 'NORMALE' | 'HAUTE';
  creePar: string;
  /** Identifiant d’événement métier pour l’idempotence (événement × destinataire × canal). */
  evenementId?: string | null;
}

function canalApi(canal: string): CanalApi {
  if (canal === 'COURRIEL') return 'EMAIL';
  if (canal === 'SMS') return 'SMS';
  return 'IN_APP';
}

function canalDb(canal: CanalApi): string {
  if (canal === 'EMAIL') return 'COURRIEL';
  if (canal === 'SMS') return 'SMS';
  return 'APPLICATION';
}

/** Notifications in-app et préférences (US-095). */
@Injectable()
export class NotificationsService {
  constructor(@Inject(BaseDeDonnees) private readonly base: BaseDeDonnees) {}

  /**
   * Émet une notification APPLICATION (cloche). Statut ENVOYEE dès insertion
   * — le canal in-app n’a pas de relais d’envoi différé.
   */
  async emettreInApp(client: PoolClient, emission: EmissionNotification): Promise<void> {
    await client.query(
      `INSERT INTO notification.notification
         (entite_id, destinataire_id, type_evenement, canal, titre, message,
          objet_type, objet_id, priorite, statut, evenement_id, envoye_le, cree_par)
       VALUES ($1,$2,$3,'APPLICATION',$4,$5,$6,$7,$8,'ENVOYEE',$9,now(),$10)
       ON CONFLICT (evenement_id, destinataire_id, canal) DO NOTHING`,
      [
        emission.entiteId,
        emission.destinataireId,
        emission.typeEvenement,
        emission.titre,
        emission.message,
        emission.objetType ?? null,
        emission.objetId ?? null,
        emission.priorite ?? 'NORMALE',
        emission.evenementId ?? null,
        emission.creePar,
      ],
    );
    await this.planifierCanauxExternes(client, emission);
  }

  /**
   * PIL-04 : selon les préférences du destinataire, la notification est aussi relayée par e-mail
   * et / ou SMS (statut A_ENVOYER, relais RelaisNotifications). Sans aucune préférence enregistrée,
   * les tâches à traiter partent aussi par e-mail (préférences par défaut).
   */
  private async planifierCanauxExternes(client: PoolClient, emission: EmissionNotification): Promise<void> {
    const prefs = await client.query<{ canal: string }>(
      `SELECT DISTINCT canal FROM notification.preference_notification
       WHERE utilisateur_id = $1 AND entite_id = $2 AND type_evenement = $3 AND actif
         AND canal IN ('COURRIEL', 'SMS')`,
      [emission.destinataireId, emission.entiteId, emission.typeEvenement],
    );
    let canaux = prefs.rows.map((r) => r.canal);
    if (canaux.length === 0 && emission.typeEvenement === 'TACHE_A_TRAITER') {
      const personnalisees = await client.query(
        `SELECT 1 FROM notification.preference_notification WHERE utilisateur_id = $1 AND entite_id = $2 LIMIT 1`,
        [emission.destinataireId, emission.entiteId],
      );
      if (!personnalisees.rows[0]) canaux = ['COURRIEL'];
    }
    for (const canal of canaux) {
      await client.query(
        `INSERT INTO notification.notification
           (entite_id, destinataire_id, type_evenement, canal, titre, message,
            objet_type, objet_id, priorite, statut, evenement_id, cree_par)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'A_ENVOYER',$10,$11)
         ON CONFLICT (evenement_id, destinataire_id, canal) DO NOTHING`,
        [
          emission.entiteId,
          emission.destinataireId,
          emission.typeEvenement,
          canal,
          emission.titre,
          emission.message,
          emission.objetType ?? null,
          emission.objetId ?? null,
          emission.priorite ?? 'NORMALE',
          emission.evenementId ?? null,
          emission.creePar,
        ],
      );
    }
  }

  /** Destinataires actifs ayant la permission sur l’entité (hors exclus). */
  async destinatairesPermission(
    client: PoolClient,
    entiteId: string,
    permissionCode: string,
    exclusIds: string[] = [],
  ): Promise<string[]> {
    const r = await client.query<{ id: string }>(
      `SELECT DISTINCT u.id
       FROM identite.utilisateur u
       JOIN identite.attribution_profil ap
         ON ap.utilisateur_id = u.id AND ap.statut = 'ACTIVE'
        AND (ap.date_fin IS NULL OR ap.date_fin >= current_date)
       JOIN identite.profil_permission pp ON pp.profil_id = ap.profil_id
       JOIN identite.permission pe ON pe.id = pp.permission_id AND pe.code = $2
       JOIN identite.perimetre_attribution pa
         ON pa.attribution_id = ap.id AND pa.type_element = 'ENTITE' AND pa.element_id = $1
       WHERE u.statut = 'ACTIF'
         AND NOT (u.id = ANY($3::uuid[]))`,
      [entiteId, permissionCode, exclusIds],
    );
    return r.rows.map((row) => row.id);
  }

  async notifierPermission(
    client: PoolClient,
    params: {
      entiteId: string;
      permissionCode: string;
      exclusIds?: string[];
      typeEvenement: string;
      titre: string;
      message: string;
      objetType?: string | null;
      objetId?: string | null;
      priorite?: 'BASSE' | 'NORMALE' | 'HAUTE';
      creePar: string;
      evenementCle?: string | null;
    },
  ): Promise<number> {
    const destinataires = await this.destinatairesPermission(
      client,
      params.entiteId,
      params.permissionCode,
      params.exclusIds ?? [],
    );
    for (const destinataireId of destinataires) {
      await this.emettreInApp(client, {
        entiteId: params.entiteId,
        destinataireId,
        typeEvenement: params.typeEvenement,
        titre: params.titre,
        message: params.message,
        objetType: params.objetType,
        objetId: params.objetId,
        priorite: params.priorite,
        creePar: params.creePar,
        evenementId: params.evenementCle ?? null,
      });
    }
    return destinataires.length;
  }

  async lister(
    utilisateurId: string,
    entiteIds: string[],
    filtres: { page: number; taille: number; nonLues?: boolean },
  ): Promise<PageNotification> {
    return this.base.avecEntites(entiteIds, async (client) => {
      const clauses = [`n.destinataire_id = $1`, `n.canal = 'APPLICATION'`];
      const valeurs: unknown[] = [utilisateurId];
      if (filtres.nonLues === true) {
        clauses.push(`n.statut <> 'LUE' AND n.statut <> 'ARCHIVEE'`);
      }
      const where = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM notification.notification n WHERE ${where}`,
        valeurs,
      );
      valeurs.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const rows = await client.query<{
        id: string;
        type_evenement: string;
        titre: string;
        message: string;
        objet_type: string | null;
        objet_id: string | null;
        entite_id: string;
        canal: string;
        statut: string;
        cree_le: Date;
        lu_le: Date | null;
      }>(
        `SELECT id, type_evenement, titre, message, objet_type, objet_id, entite_id, canal, statut, cree_le, lu_le
         FROM notification.notification n WHERE ${where}
         ORDER BY cree_le DESC
         LIMIT $${valeurs.length - 1} OFFSET $${valeurs.length}`,
        valeurs,
      );
      return {
        donnees: rows.rows.map((r) => this.mapper(r)),
        page: filtres.page,
        taille: filtres.taille,
        total: Number(total.rows[0]?.n ?? 0),
      };
    });
  }

  async marquerLue(utilisateurId: string, entiteIds: string[], id: string): Promise<Notification> {
    return this.base.avecEntites(entiteIds, async (client) => {
      const r = await client.query<{
        id: string;
        type_evenement: string;
        titre: string;
        message: string;
        objet_type: string | null;
        objet_id: string | null;
        entite_id: string;
        canal: string;
        statut: string;
        cree_le: Date;
        lu_le: Date | null;
      }>(
        `UPDATE notification.notification
         SET statut = 'LUE', lu_le = coalesce(lu_le, now()), modifie_le = now(), modifie_par = $2, version = version + 1
         WHERE id = $1 AND destinataire_id = $2 AND canal = 'APPLICATION'
         RETURNING id, type_evenement, titre, message, objet_type, objet_id, entite_id, canal, statut, cree_le, lu_le`,
        [id, utilisateurId],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Notification introuvable.');
      return this.mapper(r.rows[0]!);
    });
  }

  async toutMarquerLu(utilisateurId: string, entiteIds: string[]): Promise<void> {
    await this.base.avecEntites(entiteIds, async (client) => {
      await client.query(
        `UPDATE notification.notification
         SET statut = 'LUE', lu_le = coalesce(lu_le, now()), modifie_le = now(), modifie_par = $1, version = version + 1
         WHERE destinataire_id = $1 AND canal = 'APPLICATION' AND statut NOT IN ('LUE','ARCHIVEE')`,
        [utilisateurId],
      );
    });
  }

  async lirePreferences(utilisateurId: string, entiteIds: string[]): Promise<PreferencesNotification> {
    return this.base.avecEntites(entiteIds, async (client) => {
      const entiteId = entiteIds[0]!;
      const rows = await client.query<{
        type_evenement: string;
        canal: string;
        actif: boolean;
        resume_quotidien: boolean;
      }>(
        `SELECT type_evenement, canal, actif, resume_quotidien
         FROM notification.preference_notification
         WHERE utilisateur_id = $1 AND entite_id = $2 AND actif`,
        [utilisateurId, entiteId],
      );
      const recap = rows.rows.some((r) => r.resume_quotidien);
      const parTypeMap = new Map<string, CanalApi[]>();
      for (const row of rows.rows) {
        const liste = parTypeMap.get(row.type_evenement) ?? [];
        liste.push(canalApi(row.canal));
        parTypeMap.set(row.type_evenement, liste);
      }
      if (parTypeMap.size === 0) {
        return {
          recapitulatifQuotidien: false,
          parType: [
            { type: 'TACHE_A_TRAITER', canaux: ['IN_APP', 'EMAIL'] },
            { type: 'PIECE_VALIDEE', canaux: ['IN_APP'] },
          ],
        };
      }
      return {
        recapitulatifQuotidien: recap,
        parType: [...parTypeMap.entries()].map(([type, canaux]) => ({ type, canaux })),
      };
    });
  }

  async enregistrerPreferences(
    utilisateurId: string,
    entiteIds: string[],
    prefs: PreferencesNotification,
  ): Promise<PreferencesNotification> {
    return this.base.avecEntites(entiteIds, async (client) => {
      const entiteId = entiteIds[0]!;
      await client.query(
        `DELETE FROM notification.preference_notification WHERE utilisateur_id = $1 AND entite_id = $2`,
        [utilisateurId, entiteId],
      );
      for (const ligne of prefs.parType ?? []) {
        for (const canal of ligne.canaux) {
          await client.query(
            `INSERT INTO notification.preference_notification
               (entite_id, utilisateur_id, type_evenement, canal, actif, resume_quotidien, cree_par)
             VALUES ($1,$2,$3,$4,true,$5,$2)`,
            [entiteId, utilisateurId, ligne.type, canalDb(canal), prefs.recapitulatifQuotidien === true],
          );
        }
      }
      return {
        recapitulatifQuotidien: prefs.recapitulatifQuotidien === true,
        parType: (prefs.parType ?? []).map((l) => ({
          type: l.type,
          canaux: l.canaux,
        })),
      };
    });
  }

  private mapper(r: {
    id: string;
    type_evenement: string;
    titre: string;
    message: string;
    objet_type: string | null;
    objet_id: string | null;
    entite_id: string;
    canal: string;
    statut: string;
    cree_le: Date;
    lu_le: Date | null;
  }): Notification {
    return {
      id: r.id,
      type: r.type_evenement,
      titre: r.titre,
      message: r.message,
      objetType: r.objet_type,
      objetId: r.objet_id,
      entiteId: r.entite_id,
      canal: canalApi(r.canal),
      lue: r.statut === 'LUE' || r.statut === 'ARCHIVEE',
      creeLe: r.cree_le.toISOString(),
      lueLe: r.lu_le ? r.lu_le.toISOString() : null,
    };
  }
}
