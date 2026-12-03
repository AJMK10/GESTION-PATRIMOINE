import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';

import { AppModule } from './app.module.js';
import { preparer } from './preparer.js';
import { lireConfiguration } from './socle/configuration.js';

async function demarrer(): Promise<void> {
  const configuration = lireConfiguration();
  const application = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter());
  await preparer(application);
  await application.listen(configuration.port, '0.0.0.0');
}

void demarrer();
