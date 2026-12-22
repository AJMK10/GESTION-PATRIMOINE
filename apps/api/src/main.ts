import 'reflect-metadata';

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';

import { AppModule } from './app.module.js';
import { preparer } from './preparer.js';
import { lireConfiguration, lireTrustProxy } from './socle/configuration.js';
import { reglagesS3 } from './socle/stockage/stockage-fichiers.js';

async function demarrer(): Promise<void> {
  const configuration = lireConfiguration();
  // Réglages du stockage vérifiés au démarrage : une clé manquante arrête l'API tout de suite
  // plutôt qu'au premier dépôt de photo.
  const stockage = reglagesS3();
  const journal = new Logger('Stockage');
  if (stockage) {
    journal.log(`Fichiers rangés dans le stockage externe « ${stockage.bucket} ».`);
  } else if (process.env['NODE_ENV'] === 'production') {
    journal.warn(
      'Aucun stockage externe (STOCKAGE_S3_BUCKET) : les fichiers sont sur le disque du serveur et peuvent être perdus au redémarrage.',
    );
  }
  const application = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ trustProxy: lireTrustProxy(process.env['TRUST_PROXY']) }),
    // Corps brut conservé : vérification HMAC du webhook de paiement Jèko.
    { rawBody: true },
  );
  await preparer(application, { valkeyUrl: configuration.valkey });
  await application.listen(configuration.port, '0.0.0.0');
}

void demarrer();
