import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import { createHash } from 'node:crypto';

import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { CourrielService } from '../socle/courriel.service.js';
import { NotificationsService } from '../socle/notifications/notifications.service.js';
import { courrielRelance, notificationRelance, type TypeRelance } from './courriels.js';
import { FacturationService } from './facturation.service.js';
import { urlApplication } from './saas.service.js';

const ACTEUR_PLATEFORME = '00000000-0000-0000-0000-000000000000';

/** Identifiant d'événement stable (idempotence de la notification : client × type × échéance). */
export function evenementRelance(groupeId: string, type: string, cle: string): string {
  const h = createHash('sha256').update(`relance:${groupeId}:${type}:${cle}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const INTERVALLE_MS = 60 * 60 * 1000;

/**
 * Relances d'abonnement par e-mail (fin d'essai, échéances), toutes les heures.
 * Idempotent : chaque relance est d'abord inscrite dans saas.relance (unicité client × type × date),
 * puis envoyée — plusieurs instances de l'API n'envoient jamais deux fois la même.
 * Désactivable : SAAS_RELANCES_DESACTIVEES=true (désactivé d'office sous test).
 */
@Injectable()
export class RelancesService implements OnModuleInit, OnModuleDestroy {
  private readonly journal = new Logger('Relances');
  private minuterie: NodeJS.Timeout | null = null;
  private premiere: NodeJS.Timeout | null = null;

  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(CourrielService) private readonly courriels: CourrielService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(FacturationService) private readonly facturation: FacturationService,
  ) {}

  onModuleInit(): void {
    const desactive =
      process.env['SAAS_RELANCES_DESACTIVEES'] === 'true' ||
      process.env['VITEST'] === 'true' ||
      process.env['NODE_ENV'] === 'test';
    if (desactive) return;
    this.premiere = setTimeout(() => void this.executer(), 30_000);
    this.minuterie = setInterval(() => void this.executer(), INTERVALLE_MS);
  }

  onModuleDestroy(): void {
    if (this.premiere) clearTimeout(this.premiere);
    if (this.minuterie) clearInterval(this.minuterie);
  }

  /** Renvoie le nombre de relances envoyées. */
  async executer(): Promise<number> {
    try {
      const resiliees = await this.base.avecEntites([], async (client) => {
        const r = await client.query<{ n: number }>(`SELECT saas.appliquer_resiliations_echues() AS n`);
        return r.rows[0]?.n ?? 0;
      });
      if (resiliees > 0) this.journal.log(`${resiliees} résiliation(s) passée(s) à effet.`);
      await this.facturation.reconcilierPaiementsEnAttente();
      const dues = await this.base.avecEntites([], async (client) => {
        const r = await client.query<{
          groupe_id: string;
          entite_id: string | null;
          organisation: string;
          email: string;
          type: TypeRelance;
          cle: Date;
          offre: string;
        }>(`SELECT groupe_id, entite_id, organisation, email, type, cle, offre FROM saas.relances_dues()`);
        return r.rows;
      });
      let envoyees = 0;
      for (const d of dues) {
        const cle = d.cle instanceof Date ? isoLocal(d.cle) : String(d.cle).slice(0, 10);
        const reservee = await this.base.avecEntites([], async (client) => {
          const r = await client.query(
            `INSERT INTO saas.relance (groupe_id, type, cle) VALUES ($1,$2,$3::date)
             ON CONFLICT (groupe_id, type, cle) DO NOTHING RETURNING id`,
            [d.groupe_id, d.type, cle],
          );
          return (r.rowCount ?? 0) > 0;
        });
        if (!reservee) continue;
        if (d.entite_id) await this.notifierDansLApplication(d.entite_id, d.groupe_id, d.type, cle);
        const ok = await this.courriels.envoyer(
          courrielRelance({
            a: d.email,
            organisation: d.organisation,
            type: d.type,
            date: `${cle}T00:00:00Z`,
            offre: d.offre,
            urlAbonnement: `${urlApplication()}/#abonnement`,
          }),
        );
        if (ok) envoyees++;
      }
      if (dues.length > 0) this.journal.log(`${envoyees} relance(s) envoyée(s) sur ${dues.length} due(s).`);
      return envoyees;
    } catch (erreur) {
      this.journal.error(
        `Traitement des relances en échec : ${erreur instanceof Error ? erreur.message : String(erreur)}`,
      );
      return 0;
    }
  }

  /** Notification « cloche » pour les utilisateurs qui peuvent régler l'abonnement (idempotente). */
  private async notifierDansLApplication(
    entiteId: string,
    groupeId: string,
    type: TypeRelance,
    cle: string,
  ): Promise<void> {
    const texte = notificationRelance(type, `${cle}T00:00:00Z`);
    const urgente = type === 'ESSAI_J1' || type === 'ESSAI_TERMINE' || type === 'ECHEANCE_DEPASSEE';
    try {
      await this.base.avecEntites([entiteId], async (client) => {
        const destinataires = await this.notifications.destinatairesPermission(
          client,
          entiteId,
          'parametre-entite:modifier',
        );
        for (const destinataireId of destinataires) {
          await this.notifications.emettreInApp(client, {
            entiteId,
            destinataireId,
            typeEvenement: `ABONNEMENT_${type}`,
            titre: texte.titre,
            message: texte.message,
            objetType: 'abonnement',
            priorite: urgente ? 'HAUTE' : 'NORMALE',
            creePar: ACTEUR_PLATEFORME,
            evenementId: evenementRelance(groupeId, type, cle),
          });
        }
      });
    } catch (erreur) {
      this.journal.error(
        `Notification in-app en échec : ${erreur instanceof Error ? erreur.message : String(erreur)}`,
      );
    }
  }
}

function isoLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
