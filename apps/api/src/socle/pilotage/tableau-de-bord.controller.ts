import { Controller, Get, Inject, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { GardeAuthentification } from '../authentification/garde-authentification.js';
import { EntiteDeTravail, PermissionExigee, type ContexteEntite } from '../identite/entite-de-travail.js';
import {
  TableauDeBordService,
  type ProfilTableau,
  type TableauDeBordEnrichi,
} from './tableau-de-bord.service.js';

/** Tableau de bord (US-100). */
@Controller('api/v1')
@UseGuards(GardeAuthentification)
export class TableauDeBordController {
  constructor(@Inject(TableauDeBordService) private readonly tableau: TableauDeBordService) {}

  @Get('tableau-de-bord')
  @PermissionExigee('tableau-bord:lire')
  async lire(
    @EntiteDeTravail(true) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Query('profil') profilQuery?: string,
    @Query('sites') sites?: string | string[],
    @Query('du') du?: string,
    @Query('au') au?: string,
  ): Promise<TableauDeBordEnrichi> {
    const profil = resoudreProfil(profilQuery, requete);
    const siteIds = normaliserListe(sites);
    return this.tableau.lire(contexte.entiteIds, {
      profil,
      ...(siteIds.length ? { siteIds } : {}),
      ...(du ? { du } : {}),
      ...(au ? { au } : {}),
    });
  }

  @Get('tableau-de-bord/export')
  @PermissionExigee('tableau-bord:lire')
  async exporter(
    @EntiteDeTravail(true) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Res() reponse: FastifyReply,
    @Query('profil') profilQuery?: string,
    @Query('sites') sites?: string | string[],
    @Query('du') du?: string,
    @Query('au') au?: string,
  ): Promise<void> {
    const profil = resoudreProfil(profilQuery, requete);
    const siteIds = normaliserListe(sites);
    const pdf = await this.tableau.exporterPdf(contexte.entiteIds, {
      profil,
      ...(siteIds.length ? { siteIds } : {}),
      ...(du ? { du } : {}),
      ...(au ? { au } : {}),
    });
    void reponse
      .header('content-type', 'application/pdf')
      .header('content-disposition', `attachment; filename="tableau-de-bord-${profil.toLowerCase()}.pdf"`)
      .send(pdf);
  }
}

function normaliserListe(valeur?: string | string[]): string[] {
  if (!valeur) return [];
  const raw = Array.isArray(valeur) ? valeur : valeur.split(',');
  return raw.map((v) => v.trim()).filter(Boolean);
}

function resoudreProfil(profilQuery: string | undefined, requete: FastifyRequest): ProfilTableau {
  const demande = (profilQuery ?? '').toUpperCase();
  if (
    demande === 'GLOBAL' ||
    demande === 'DIRECTION' ||
    demande === 'FINANCES' ||
    demande === 'PATRIMOINE' ||
    demande === 'MAINTENANCE'
  ) {
    return demande;
  }
  const profils = requete.acteur?.profils ?? [];
  if (profils.some((p) => p.includes('DIRECTEUR_PATRIMOINE') || p === 'DIRECTION')) return 'DIRECTION';
  if (profils.some((p) => p.includes('FINANCIER') || p.includes('COMPTABLE'))) return 'FINANCES';
  if (profils.some((p) => p.includes('MAINTENANCE'))) return 'MAINTENANCE';
  return 'PATRIMOINE';
}
