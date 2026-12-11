import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyRequest } from 'fastify';

import { contexteTrace } from '../../socle/audit/journal.service.js';
import { GardeAuthentification } from '../../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../../socle/identite/entite-de-travail.js';
import { dateIso, estObjet, parmi, texte, uuid, versionLue } from '../http.js';
import {
  type AxeAnalytique,
  AxesAnalytiquesService,
  type SaisieAxe,
  type TypeAxe,
} from './axes-analytiques.service.js';

const TYPES = ['centres-cout', 'projets'] as const;
const typeAxe = (t: string): TypeAxe => (parmi(t, 'type', TYPES) === 'projets' ? 'projet' : 'centre-cout');

function saisie(corps: unknown, creation: boolean): SaisieAxe {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const d: SaisieAxe = {};
  if (creation || corps['code'] !== undefined) {
    const code = texte(corps['code'], 30, true).toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_.-]*$/.test(code)) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'Code : lettres majuscules, chiffres, « - », « _ » ou « . ».',
      );
    }
    d.code = code;
  }
  if (creation || corps['libelle'] !== undefined) d.libelle = texte(corps['libelle'], 150, true);
  if (corps['actif'] !== undefined) d.actif = corps['actif'] === true;
  if (corps['dateDebut'] !== undefined)
    d.dateDebut = corps['dateDebut'] === null ? null : dateIso(corps['dateDebut']);
  if (corps['dateFin'] !== undefined)
    d.dateFin = corps['dateFin'] === null ? null : dateIso(corps['dateFin']);
  return d;
}

/** Centres de coût et projets (REF-03). */
@Controller('api/v1/axes-analytiques')
@UseGuards(GardeAuthentification)
export class AxesAnalytiquesController {
  constructor(@Inject(AxesAnalytiquesService) private readonly axes: AxesAnalytiquesService) {}

  @Get(':type')
  @PermissionExigee('structure:lire')
  async lister(
    @EntiteDeTravail(false) c: ContexteEntite,
    @Param('type') type: string,
    @Query('actifs') actifs?: string,
  ): Promise<AxeAnalytique[]> {
    return this.axes.lister(c.entiteIds[0]!, typeAxe(type), actifs === 'true');
  }

  @Post(':type')
  @PermissionExigee('structure:gerer')
  async creer(
    @EntiteDeTravail(false) c: ContexteEntite,
    @Param('type') type: string,
    @Req() req: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<AxeAnalytique> {
    const d = saisie(corps, true);
    return this.axes.creer(
      c.entiteIds[0]!,
      typeAxe(type),
      { ...d, code: d.code!, libelle: d.libelle! },
      req.acteur!.utilisateurId,
      contexteTrace(req),
    );
  }

  @Patch(':type/:id')
  @PermissionExigee('structure:gerer')
  async modifier(
    @EntiteDeTravail(false) c: ContexteEntite,
    @Param('type') type: string,
    @Param('id') id: string,
    @Req() req: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
  ): Promise<AxeAnalytique> {
    const d = saisie(corps, false);
    if (d.code !== undefined) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Le code d’un axe analytique ne se modifie pas.');
    }
    return this.axes.modifier(
      c.entiteIds[0]!,
      typeAxe(type),
      uuid(id, 'id'),
      versionLue(ifMatch),
      d,
      req.acteur!.utilisateurId,
      contexteTrace(req),
    );
  }
}
