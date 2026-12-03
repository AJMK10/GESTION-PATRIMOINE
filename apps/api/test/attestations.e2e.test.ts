import 'reflect-metadata';

import { createHash, randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { AttestationNonDetention } from '@sigp/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { preparer } from '../src/preparer.js';
import { environnementDisponible, jeton } from './jeton-test.js';

process.env['DATABASE_URL'] ??= 'postgres://sigp_api:sigp_api_dev@localhost:5432/sigp';
process.env['VALKEY_URL'] ??= 'redis://localhost:6379';
process.env['OIDC_EMETTEUR'] ??= 'http://localhost:8080/realms/sigp';
process.env['OIDC_CLIENT_ID'] ??= 'sigp-web';
process.env['OIDC_CLIENT_SECRET'] ??= 'sigp-web-dev-secret';
process.env['OIDC_URI_RAPPEL'] ??= 'http://localhost:5173/auth/rappel';

const ENTITE_PILOTE = '20000000-0000-0000-0000-000000000001';
const AGENT_SANS_BIEN = '40000000-0000-0000-0000-000000000005'; // F. Konaté

describe('US-042 : attestation de non-détention (quitus)', () => {
  let application: NestFastifyApplication;
  let base: string;
  let jetonGest: string;
  let jetonDpat: string;

  beforeAll(async () => {
    if (!(await environnementDisponible())) {
      if (process.env['CI']) throw new Error('Keycloak est absent.');
      return;
    }
    jetonGest = await jeton('a.bamba');
    jetonDpat = await jeton('k.traore');
    application = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
      logger: false,
    });
    await preparer(application);
    await application.listen(0, '127.0.0.1');
    const adresse = application.getHttpServer().address() as { port: number };
    base = `http://127.0.0.1:${adresse.port}`;
  }, 60_000);

  afterAll(async () => {
    await application?.close();
  });

  async function appeler(
    chemin: string,
    options: {
      method?: string;
      corps?: unknown;
      cle?: string;
      jeton?: string;
    } = {},
  ): Promise<Response> {
    return fetch(`${base}${chemin}`, {
      method: options.method ?? 'GET',
      headers: {
        authorization: `Bearer ${options.jeton ?? jetonGest}`,
        'x-entite-id': ENTITE_PILOTE,
        ...(options.corps !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(options.cle ? { 'idempotency-key': options.cle } : {}),
      },
      ...(options.corps !== undefined ? { body: JSON.stringify(options.corps) } : {}),
    });
  }

  it('demande puis signe une attestation ATT-', async ({ skip }) => {
    if (!base) skip();

    const demande = await appeler(`/api/v1/agents/${AGENT_SANS_BIEN}/attestations-non-detention`, {
      method: 'POST',
      cle: randomUUID(),
      corps: { motif: 'Départ' },
    });
    expect(demande.status, await demande.clone().text()).toBe(201);
    let att = (await demande.json()) as AttestationNonDetention;
    expect(att.statut).toBe('BROUILLON');
    expect(att.numero).toMatch(/^ATT-PILOTE-2026-/);
    expect(att.agentId).toBe(AGENT_SANS_BIEN);

    const auto = await appeler(`/api/v1/attestations-non-detention/${att.id}/signature`, {
      method: 'POST',
      cle: randomUUID(),
      corps: {
        decision: 'SIGNER',
        empreinteDocument: createHash('sha256').update(att.id).digest('hex'),
        mode: 'PAPIER_SCANNE',
      },
    });
    expect(auto.status).toBe(403);

    const signee = await appeler(`/api/v1/attestations-non-detention/${att.id}/signature`, {
      method: 'POST',
      cle: randomUUID(),
      jeton: jetonDpat,
      corps: {
        decision: 'SIGNER',
        empreinteDocument: createHash('sha256').update(att.id).digest('hex'),
        mode: 'PAPIER_SCANNE',
      },
    });
    expect(signee.status, await signee.clone().text()).toBe(200);
    att = (await signee.json()) as AttestationNonDetention;
    expect(att.statut).toBe('CLOTUREE');

    const quitus = await appeler(`/api/v1/detenteurs/agent/${AGENT_SANS_BIEN}/quitus`);
    expect(quitus.status).toBe(200);
    const liste = (await quitus.json()) as AttestationNonDetention[];
    expect(liste.some((a) => a.id === att.id)).toBe(true);
  });
});
