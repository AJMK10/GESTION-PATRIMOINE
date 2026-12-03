import { Controller, Get, Headers, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Import, PageImport, RapportImport, TacheAsynchrone, TypeImport } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { contexteTrace } from '../audit/journal.service.js';
import { GardeAuthentification } from '../authentification/garde-authentification.js';
import { EntiteDeTravail, PermissionExigee, type ContexteEntite } from '../identite/entite-de-travail.js';
import { entierQuery } from '../../referentiel/http.js';
import { ImportsService } from './imports.service.js';

const TYPES: ReadonlySet<string> = new Set([
  'STRUCTURES',
  'LOCALISATIONS',
  'CATEGORIES',
  'ATTRIBUTS',
  'FOURNISSEURS',
  'MARQUES',
  'MODELES',
  'AGENTS',
  'UTILISATEURS',
  'VALEURS_REFERENTIEL',
  'TAUX_CHANGE',
  'COMMANDES',
]);

/** Imports de référentiels (US-019). */
@Controller('api/v1/imports')
@UseGuards(GardeAuthentification)
export class ImportsController {
  constructor(@Inject(ImportsService) private readonly imports: ImportsService) {}

  @Get()
  @PermissionExigee('import:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('type') type?: string,
  ): Promise<PageImport> {
    return this.imports.lister(contexte.entiteIds[0]!, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      ...(type && TYPES.has(type) ? { type: type as TypeImport } : {}),
    });
  }

  @Get(':id/rapport')
  @PermissionExigee('import:lire')
  async rapport(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
  ): Promise<RapportImport> {
    return this.imports.rapport(contexte.entiteIds[0]!, id);
  }

  @Get(':id')
  @PermissionExigee('import:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Import> {
    const lot = await this.imports.lire(contexte.entiteIds[0]!, id);
    void reponse.header('ETag', `"0"`);
    return lot;
  }

  @Post()
  @PermissionExigee('import-referentiel:executer')
  async lancer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<TacheAsynchrone> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const depot = await lireDepot(requete);
    const tache = await this.imports.lancer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      depot,
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(202)
      .header('Location', `/api/v1/taches-asynchrones/${tache.id}`)
      .header('Retry-After', '2');
    return tache;
  }
}

async function lireDepot(
  requete: FastifyRequest,
): Promise<{ fichier: Buffer; nomFichier: string; type: TypeImport; mode: 'A_BLANC' | 'DEFINITIF' }> {
  let fichier: Buffer | undefined;
  let nomFichier = 'import.csv';
  let typeBrut: string | undefined;
  let modeBrut: string | undefined;
  for await (const partie of requete.parts()) {
    if (partie.type === 'file') {
      fichier = await partie.toBuffer();
      nomFichier = partie.filename || nomFichier;
    } else if (partie.fieldname === 'type') {
      typeBrut = String(partie.value);
    } else if (partie.fieldname === 'mode') {
      modeBrut = String(partie.value);
    }
  }
  if (!fichier) throw new ErreurMetier('REQUETE_INVALIDE', 'Fichier d’import manquant.');
  if (!typeBrut || !TYPES.has(typeBrut)) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Type d’import invalide.');
  }
  if (modeBrut !== 'A_BLANC' && modeBrut !== 'DEFINITIF') {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Mode d’import invalide (A_BLANC ou DEFINITIF).');
  }
  return { fichier, nomFichier, type: typeBrut as TypeImport, mode: modeBrut };
}
