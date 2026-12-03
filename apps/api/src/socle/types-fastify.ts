import 'fastify';

import type { Acteur } from './identite/acteur.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Identifiant de corrélation, repris dans les journaux et les Problem Details. */
    correlationId: string;
    /** Présent après la garde d'authentification. */
    acteur?: Acteur;
  }
}
