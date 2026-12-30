import { readFileSync } from 'node:fs';

import { Inject, Injectable } from '@nestjs/common';
import { Redis } from 'ioredis';

import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { JETON_CONFIGURATION, type Configuration } from '../socle/configuration.js';

/**
 * Rubrique « Système » de la console Burinfort (cachée : elle n'est pas dans le menu de la
 * console et l'API la réserve à l'équipe d'exploitation). Auteur du logiciel, contacts techniques
 * et état technique de la plateforme. Jamais de donnée de client, jamais la valeur d'un secret :
 * pour chaque service, seulement « configuré » ou non.
 */
export const AUTEUR_SIGP = {
  logiciel: 'SIGP — Système intégré de gestion du patrimoine',
  concepteur: 'Joseph Ahoulou',
  societe: 'Burinfort SA',
  role: 'Conception et développement',
  premierCode: '2026-12-03',
  mention: '© Burinfort SA. Tous droits réservés. Logiciel conçu et développé pour Burinfort SA.',
} as const;

export interface ServiceConfigure {
  libelle: string;
  configure: boolean;
  detail?: string;
}

export interface RapportSysteme {
  auteur: typeof AUTEUR_SIGP;
  contacts: { developpeur: string | null; support: string | null; commercial: string | null };
  application: {
    version: string | null;
    titreVersion: string | null;
    commit: string | null;
    environnement: string;
    node: string;
    demarreeLe: string;
    memoireMo: number;
  };
  base: {
    disponible: boolean;
    reponseMs: number | null;
    migration: string | null;
    migrationLibelle: string | null;
    migrationLe: string | null;
    postgres: string | null;
    roleActif: string | null;
    isolationActive: boolean;
  };
  file: { disponible: boolean; reponseMs: number | null };
  services: ServiceConfigure[];
  genereLe: string;
}

const present = (nom: string): boolean => Boolean(process.env[nom]?.trim());

function texteOuNull(nom: string): string | null {
  const v = process.env[nom]?.trim();
  return v ? v.slice(0, 300) : null;
}

/** Version publiée (première entrée de packages/contracts/nouveautes.json), lue une fois. */
function lireVersionPubliee(): { version: string | null; titre: string | null } {
  try {
    const chemin = new URL('../../../../packages/contracts/nouveautes.json', import.meta.url);
    const contenu = JSON.parse(readFileSync(chemin, 'utf8')) as {
      versions?: { version?: string; titre?: string }[];
    };
    const v = contenu.versions?.[0];
    return { version: v?.version ?? null, titre: v?.titre ?? null };
  } catch {
    return { version: null, titre: null };
  }
}

const VERSION_PUBLIEE = lireVersionPubliee();
const DEMARREE_LE = new Date().toISOString();

@Injectable()
export class SystemeService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JETON_CONFIGURATION) private readonly configuration: Configuration,
  ) {}

  async rapport(): Promise<RapportSysteme> {
    const [base, file] = await Promise.all([this.etatBase(), this.etatFile()]);
    const commit = process.env['RENDER_GIT_COMMIT']?.trim();
    return {
      auteur: AUTEUR_SIGP,
      contacts: {
        developpeur: texteOuNull('SIGP_CONTACT_DEVELOPPEUR'),
        support: texteOuNull('SIGP_CONTACT_SUPPORT'),
        commercial: texteOuNull('SAAS_EMAIL_COMMERCIAL'),
      },
      application: {
        version: VERSION_PUBLIEE.version,
        titreVersion: VERSION_PUBLIEE.titre,
        commit: commit ? commit.slice(0, 7) : null,
        environnement: process.env['NODE_ENV'] === 'production' ? 'Production' : 'Développement',
        node: process.version,
        demarreeLe: DEMARREE_LE,
        memoireMo: Math.round(process.memoryUsage().rss / 1_048_576),
      },
      base,
      file,
      services: this.services(),
      genereLe: new Date().toISOString(),
    };
  }

  private async etatBase(): Promise<RapportSysteme['base']> {
    const debut = performance.now();
    try {
      return await this.base.avecEntites([], async (client) => {
        const r = await client.query<{
          role: string;
          postgres: string;
          version: string | null;
          description: string | null;
          appliquee_le: Date | null;
        }>(
          `SELECT current_user AS role, current_setting('server_version') AS postgres,
                  v.version, v.description, v.appliquee_le
           FROM (SELECT 1) un LEFT JOIN socle.version_base() v ON true`,
        );
        const ligne = r.rows[0]!;
        return {
          disponible: true,
          reponseMs: Math.round(performance.now() - debut),
          migration: ligne.version,
          migrationLibelle: ligne.description,
          migrationLe: ligne.appliquee_le ? ligne.appliquee_le.toISOString() : null,
          postgres: ligne.postgres.split(' ')[0] ?? ligne.postgres,
          roleActif: ligne.role,
          // La protection entre organisations (RLS) ne s'applique qu'aux rôles applicatifs.
          isolationActive: ligne.role === 'sigp_app' || ligne.role === 'sigp_api',
        };
      });
    } catch {
      return {
        disponible: false,
        reponseMs: null,
        migration: null,
        migrationLibelle: null,
        migrationLe: null,
        postgres: null,
        roleActif: null,
        isolationActive: false,
      };
    }
  }

  private async etatFile(): Promise<RapportSysteme['file']> {
    const connexion = new Redis(this.configuration.valkey, {
      lazyConnect: true,
      maxRetriesPerRequest: 0,
      connectTimeout: 3000,
      enableOfflineQueue: false,
    });
    connexion.on('error', () => undefined);
    const debut = performance.now();
    try {
      await connexion.connect();
      await connexion.ping();
      return { disponible: true, reponseMs: Math.round(performance.now() - debut) };
    } catch {
      return { disponible: false, reponseMs: null };
    } finally {
      connexion.disconnect();
    }
  }

  private services(): ServiceConfigure[] {
    const s3 = present('STOCKAGE_S3_BUCKET');
    return [
      { libelle: 'Envoi des e-mails', configure: present('SMTP_HOST') },
      {
        libelle: 'Stockage des fichiers',
        configure: s3 || process.env['NODE_ENV'] !== 'production',
        detail: s3 ? 'Stockage en ligne (S3)' : 'Disque du serveur',
      },
      {
        libelle: 'Antivirus des fichiers déposés',
        configure: process.env['SIGP_ANTIVIRUS_ACTIF'] === '1',
      },
      { libelle: 'Assistant d’aide (IA)', configure: present('ANTHROPIC_API_KEY') },
      { libelle: 'Paiement Paystack', configure: present('PAYSTACK_SECRET_KEY') },
      { libelle: 'Paiement Jèko', configure: present('JEKO_API_KEY') },
      { libelle: 'SMS', configure: present('SMS_URL') },
      {
        libelle: 'Double authentification des profils sensibles',
        configure: this.configuration.mfaProfilsSensibles,
      },
      {
        libelle: 'Relances automatiques des abonnements',
        configure: process.env['SAAS_RELANCES_DESACTIVEES'] !== 'true',
      },
    ];
  }
}
