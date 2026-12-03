import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';

import { AppModule } from './src/app.module.js';
import { preparer } from './src/preparer.js';
import { environnementDisponible, jeton } from './test/jeton-test.js';

const ENTITE = '20000000-0000-0000-0000-000000000001';
const FOURNISSEUR = '90000000-0000-0000-0000-000000000001';
const PORT = '96000000-0000-0000-0000-000000000003';

if (!(await environnementDisponible())) throw new Error('env');
const token = await jeton('a.bamba');
const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
  logger: ['error', 'warn'],
});
await preparer(app);
await app.listen(0, '127.0.0.1');
const port = (app.getHttpServer().address() as { port: number }).port;
const base = `http://127.0.0.1:${port}`;
const numero = `BC-DBG-${Date.now().toString().slice(-6)}`;
const corps = {
  typeEngagement: 'COMMANDE',
  numero,
  date: '2026-11-02',
  fournisseurId: FOURNISSEUR,
  devise: 'XOF',
  lignes: [{ designation: 'x', categorieId: PORT, quantiteCommandee: '10', prixUnitaireHt: '650000' }],
};
const r1 = await fetch(`${base}/api/v1/commandes`, {
  method: 'POST',
  headers: {
    authorization: `Bearer ${token}`,
    'x-entite-id': ENTITE,
    'content-type': 'application/json',
    'idempotency-key': randomUUID(),
  },
  body: JSON.stringify(corps),
});
console.log('create', r1.status, await r1.text());
const r2 = await fetch(`${base}/api/v1/commandes`, {
  method: 'POST',
  headers: {
    authorization: `Bearer ${token}`,
    'x-entite-id': ENTITE,
    'content-type': 'application/json',
    'idempotency-key': randomUUID(),
  },
  body: JSON.stringify(corps),
});
console.log('doublon', r2.status, await r2.text());
await app.close();
