import { Inject, Injectable } from '@nestjs/common';

import { type EtatAbonnement, etatAbonnement } from './abonnement-etat.js';
import { BaseDeDonnees } from './base-de-donnees.service.js';

const DUREE_CACHE_MS = 60_000;

/**
 * État d'abonnement par entité, mis en cache une minute (appelé à chaque écriture authentifiée).
 * Un espace sans abonnement (pilote, instance dédiée) n'est jamais restreint.
 */
@Injectable()
export class AbonnementGardeService {
  private readonly cache = new Map<string, { etat: EtatAbonnement | null; expire: number }>();

  constructor(@Inject(BaseDeDonnees) private readonly base: BaseDeDonnees) {}

  async etat(entiteId: string): Promise<EtatAbonnement | null> {
    const maintenant = Date.now();
    const enCache = this.cache.get(entiteId);
    if (enCache && enCache.expire > maintenant) return enCache.etat;
    const etat = await this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{
        statut: string;
        fin_essai_le: Date | null;
        prochaine_echeance: Date | null;
        fin_prevue_le: Date | null;
      }>(
        `SELECT a.statut, a.fin_essai_le, a.prochaine_echeance, a.fin_prevue_le
         FROM referentiel.entite e, LATERAL saas.abonnement_du_groupe(e.groupe_id) a
         WHERE e.id = $1`,
        [entiteId],
      );
      return r.rows[0] ? etatAbonnement(r.rows[0]) : null;
    });
    this.cache.set(entiteId, { etat, expire: maintenant + DUREE_CACHE_MS });
    return etat;
  }

  /** Après un paiement confirmé : l'espace redevient modifiable sans attendre l'expiration du cache. */
  oublier(): void {
    this.cache.clear();
  }
}
