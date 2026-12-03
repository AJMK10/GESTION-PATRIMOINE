import { Controller, Get, Inject, Param, Res, UseGuards } from '@nestjs/common';
import type { SchemaComptable } from '@sigp/contracts';
import type { FastifyReply } from 'fastify';

import { uuid } from '../referentiel/http.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { SchemasComptablesService } from './schemas-comptables.service.js';

/** Schémas comptables (US-056 T1). */
@Controller('api/v1/schemas-comptables')
@UseGuards(GardeAuthentification)
export class SchemasComptablesController {
  constructor(@Inject(SchemasComptablesService) private readonly schemas: SchemasComptablesService) {}

  @Get()
  @PermissionExigee('schema-comptable:lire')
  async lister(@EntiteDeTravail(false) contexte: ContexteEntite): Promise<SchemaComptable[]> {
    return this.schemas.lister(contexte.entiteIds[0]!);
  }

  @Get(':id')
  @PermissionExigee('schema-comptable:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<SchemaComptable> {
    const schema = await this.schemas.lire(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${schema.version}"`);
    return schema;
  }
}
