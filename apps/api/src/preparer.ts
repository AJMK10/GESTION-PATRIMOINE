import { randomUUID } from 'node:crypto';

import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { FastifyRequest } from 'fastify';

import { FiltreProbleme } from './socle/probleme.filter.js';

/** Branchements communs au démarrage et aux tests : cookie de session, corrélation, erreurs RFC 9457. */
export async function preparer(application: NestFastifyApplication): Promise<void> {
  await application.register(cookie);
  await application.register(multipart, {
    limits: { fileSize: 25 * 1024 * 1024, files: 1, fields: 10 },
  });
  const instance = application.getHttpAdapter().getInstance();
  instance.addContentTypeParser(
    'application/merge-patch+json',
    { parseAs: 'string' },
    (_requete, corps, suivant) => {
      try {
        suivant(null, JSON.parse(corps as string) as unknown);
      } catch (erreur) {
        suivant(erreur as Error, undefined);
      }
    },
  );
  instance.addHook('onRequest', (requete: FastifyRequest, reponse, suivant) => {
    const recu = requete.headers['x-correlation-id'];
    requete.correlationId = typeof recu === 'string' && recu !== '' ? recu : randomUUID();
    void reponse.header('X-Correlation-Id', requete.correlationId);
    suivant();
  });
  application.useGlobalFilters(new FiltreProbleme());
}
