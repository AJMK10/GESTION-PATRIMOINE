import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { Client } from 'pg';

import { BaseDeDonnees } from '../base-de-donnees.service.js';
import { JETON_CONFIGURATION, type Configuration } from '../configuration.js';

const TAILLE_LOT = 200;
const ATTENTE_SECONDES = 2;
const TENTATIVES = 8;
const ATTENTE_INITIALE_MS = 5_000;

interface LigneOutbox {
  id: string;
  type_evenement: string;
  version_schema: number;
  entite_id: string;
  agregat_type: string;
  agregat_id: string;
  charge_utile: unknown;
  correlation_id: string | null;
}

/**
 * Publie les événements d'outbox non encore pris en charge (ADR-006).
 * Un job BullMQ par événement, `jobId` = identifiant : une republication ne crée pas de doublon.
 * Les files métier (comptabilité, notification…) seront ajoutées avec leurs consommateurs.
 */
@Injectable()
export class RelaisOutbox implements OnModuleInit, OnModuleDestroy {
  private readonly journal = new Logger(RelaisOutbox.name);
  private ecoute: Client | undefined;
  private file: Queue | undefined;
  private connexion: Redis | undefined;
  private arret = false;
  private occupé = false;
  private demande = false;
  private tourEnCours: Promise<void> = Promise.resolve();
  private attente: ReturnType<typeof setTimeout> | undefined;

  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JETON_CONFIGURATION) private readonly configuration: Configuration,
  ) {}

  async onModuleInit(): Promise<void> {
    this.connexion = new Redis(this.configuration.valkey, { maxRetriesPerRequest: null });
    this.file = new Queue('outbox', { connection: this.connexion });
    this.ecoute = new Client({ connectionString: this.configuration.baseDeDonnees });
    await this.ecoute.connect();
    await this.ecoute.query('LISTEN outbox');
    this.ecoute.on('notification', () => this.reveiller());
    this.reveiller();
  }

  async onModuleDestroy(): Promise<void> {
    this.arret = true;
    if (this.attente) clearTimeout(this.attente);
    await this.tourEnCours;
    await this.file?.close();
    await this.connexion?.quit();
    await this.ecoute?.end();
  }

  private reveiller(): void {
    this.demande = true;
    if (this.occupé || this.arret) return;
    this.occupé = true;
    this.tourEnCours = this.tour();
  }

  private async tour(): Promise<void> {
    try {
      while (this.demande && !this.arret) {
        this.demande = false;
        await this.publier();
      }
    } catch (erreur) {
      this.journal.error(erreur instanceof Error ? erreur.message : 'Relais d’outbox en échec.');
    } finally {
      this.occupé = false;
      if (!this.arret) this.attente = setTimeout(() => this.reveiller(), ATTENTE_SECONDES * 1000);
    }
  }

  private async publier(): Promise<void> {
    const file = this.file;
    if (!file) return;
    await this.base.avecEntites([], async (client) => {
      const lot = await client.query<LigneOutbox>(
        `SELECT id, type_evenement, version_schema, entite_id, agregat_type, agregat_id, charge_utile, correlation_id
         FROM socle.outbox_evenement
         WHERE statut = 'A_PUBLIER'
         ORDER BY survenu_le
         FOR UPDATE SKIP LOCKED
         LIMIT $1`,
        [TAILLE_LOT],
      );
      for (const ligne of lot.rows) {
        await this.deposerJob(file, ligne);
        await client.query(
          `UPDATE socle.outbox_evenement SET statut = 'PUBLIE', publie_le = clock_timestamp() WHERE id = $1`,
          [ligne.id],
        );
      }
    });
  }

  private async deposerJob(file: Queue, ligne: LigneOutbox): Promise<void> {
    try {
      await file.add(
        'evenement',
        {
          id: ligne.id,
          type: ligne.type_evenement,
          version: ligne.version_schema,
          entiteId: ligne.entite_id,
          agregatType: ligne.agregat_type,
          agregatId: ligne.agregat_id,
          charge: ligne.charge_utile,
          correlationId: ligne.correlation_id,
        },
        {
          jobId: ligne.id,
          attempts: TENTATIVES,
          backoff: { type: 'exponential', delay: ATTENTE_INITIALE_MS },
        },
      );
    } catch (erreur) {
      const message = erreur instanceof Error ? erreur.message : '';
      if (!/already exists|JobId/i.test(message)) throw erreur;
    }
  }
}
