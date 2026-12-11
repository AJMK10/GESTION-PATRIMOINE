import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import { courrielNotification } from '../../saas/courriels.js';
import { BaseDeDonnees } from '../base-de-donnees.service.js';
import { CourrielService } from '../courriel.service.js';
import { SmsService } from './sms.service.js';

const INTERVALLE_MS = 20_000;
const TAILLE_LOT = 50;

function urlApplication(): string {
  return (
    process.env['SAAS_URL_APPLICATION'] ??
    process.env['WEB_ORIGIN'] ??
    'http://localhost:5173'
  ).replace(/\/$/, '');
}

/**
 * Relais des notifications e-mail et SMS (PIL-04, F-WKF-05) : envoie les notifications A_ENVOYER
 * créées selon les préférences des utilisateurs ; 5 tentatives au plus, espacées de 10 minutes.
 */
@Injectable()
export class RelaisNotifications implements OnModuleInit, OnModuleDestroy {
  private readonly journal = new Logger('RelaisNotifications');
  private minuterie: NodeJS.Timeout | null = null;
  private enCours = false;

  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(CourrielService) private readonly courriels: CourrielService,
    @Inject(SmsService) private readonly sms: SmsService,
  ) {}

  onModuleInit(): void {
    const desactive =
      process.env['NOTIFICATIONS_RELAIS_DESACTIVE'] === 'true' ||
      process.env['VITEST'] === 'true' ||
      process.env['NODE_ENV'] === 'test';
    if (desactive) return;
    this.minuterie = setInterval(() => void this.executer(), INTERVALLE_MS);
  }

  onModuleDestroy(): void {
    if (this.minuterie) clearInterval(this.minuterie);
  }

  /** Envoie un lot ; renvoie le nombre de notifications envoyées. */
  async executer(): Promise<number> {
    if (this.enCours) return 0;
    this.enCours = true;
    try {
      const lot = await this.base.avecEntites([], async (client) => {
        const r = await client.query<{
          id: string;
          canal: 'COURRIEL' | 'SMS';
          titre: string;
          message: string;
          email: string | null;
          telephone: string | null;
          prenom: string | null;
        }>(
          `SELECT id, canal, titre, message, email, telephone, prenom FROM notification.reserver_envois($1)`,
          [TAILLE_LOT],
        );
        return r.rows;
      });
      let envoyees = 0;
      for (const n of lot) {
        let ok = false;
        if (n.canal === 'COURRIEL' && n.email) {
          ok = await this.courriels.envoyer(
            courrielNotification({
              a: n.email,
              prenom: n.prenom ?? '',
              titre: n.titre,
              message: n.message,
              urlApplication: urlApplication(),
            }),
          );
        } else if (n.canal === 'SMS' && n.telephone) {
          ok = await this.sms.envoyer(n.telephone, `SIGP — ${n.titre} : ${n.message}`);
        }
        await this.base.avecEntites([], (client) =>
          client.query(`SELECT notification.marquer_envoi($1, $2)`, [n.id, ok]),
        );
        if (ok) envoyees += 1;
      }
      if (lot.length > 0) this.journal.log(`${envoyees} notification(s) relayée(s) sur ${lot.length}.`);
      return envoyees;
    } catch (erreur) {
      this.journal.error(
        `Relais des notifications en échec : ${erreur instanceof Error ? erreur.message : String(erreur)}`,
      );
      return 0;
    } finally {
      this.enCours = false;
    }
  }
}
