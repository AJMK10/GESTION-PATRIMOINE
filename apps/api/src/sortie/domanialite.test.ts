import type { PoolClient } from 'pg';
import { describe, expect, it } from 'vitest';

import { controlerDomanialite, controlerRegimeDetention } from './executions-sortie.service.js';

/** Client factice : renvoie les codes des biens « domaine public » parmi ceux demandés. */
function client(publics: string[]): { client: PoolClient; appels: number } {
  const etat = { appels: 0 };
  const c = {
    query: async () => {
      etat.appels += 1;
      return { rows: publics.map((code_bien) => ({ code_bien })) };
    },
  } as unknown as PoolClient;
  return {
    client: c,
    get appels() {
      return etat.appels;
    },
  };
}

describe('inaliénabilité du domaine public (PUB-03)', () => {
  it.each(['CESSION', 'ENCHERES', 'DON'])(
    'refuse le mode %s pour un bien du domaine public',
    async (mode) => {
      const { client: c } = client(['BIEN-001']);
      await expect(controlerDomanialite(c, mode, ['b1'])).rejects.toMatchObject({
        code: 'BIEN_DOMAINE_PUBLIC',
        message: expect.stringContaining('BIEN-001'),
      });
    },
  );

  it('accepte l’aliénation des biens du domaine privé ou non qualifiés', async () => {
    const { client: c } = client([]);
    await expect(controlerDomanialite(c, 'CESSION', ['b1'])).resolves.toBeUndefined();
  });

  it('n’interroge pas la base pour les sorties non aliénantes', async () => {
    for (const mode of ['DESTRUCTION', 'MISE_AU_REBUT', 'PERTE', 'VOL', 'TRANSFERT_SORTANT']) {
      const espion = client(['BIEN-001']);
      await expect(controlerDomanialite(espion.client, mode, ['b1'])).resolves.toBeUndefined();
      expect(espion.appels).toBe(0);
    }
  });
});

describe('régime de détention (AJ-09)', () => {
  /** Client factice : renvoie les biens « en écart » avec le mode demandé (filtre SQL simulé). */
  function regime(biens: Array<{ code_bien: string; regime_detention: string }>): PoolClient {
    return {
      query: async (_sql: string, params: unknown[]) => {
        const restitution = params[1] === 'RESTITUTION';
        return {
          rows: biens.filter((b) => (b.regime_detention !== 'PROPRIETE') !== restitution),
        };
      },
    } as unknown as PoolClient;
  }
  const loue = { code_bien: 'CB-001', regime_detention: 'CREDIT_BAIL' };
  const possede = { code_bien: 'BIEN-002', regime_detention: 'PROPRIETE' };

  it.each(['CESSION', 'ENCHERES', 'DON', 'MISE_AU_REBUT'])(
    'refuse %s pour un bien en crédit-bail',
    async (mode) => {
      await expect(controlerRegimeDetention(regime([loue, possede]), mode, ['a', 'b'])).rejects.toMatchObject(
        {
          code: 'BIEN_NON_DETENU_EN_PROPRIETE',
          message: expect.stringContaining('CB-001'),
        },
      );
    },
  );

  it('accepte la perte, le vol ou la destruction d’un bien loué', async () => {
    for (const mode of ['VOL', 'PERTE', 'DESTRUCTION']) {
      await expect(controlerRegimeDetention(regime([loue]), mode, ['a'])).resolves.toBeUndefined();
    }
  });

  it('réserve la restitution aux biens non détenus en propriété', async () => {
    await expect(controlerRegimeDetention(regime([loue]), 'RESTITUTION', ['a'])).resolves.toBeUndefined();
    await expect(controlerRegimeDetention(regime([possede]), 'RESTITUTION', ['b'])).rejects.toMatchObject({
      code: 'RESTITUTION_BIEN_EN_PROPRIETE',
    });
  });
});
