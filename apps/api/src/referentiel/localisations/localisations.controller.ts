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
  Res,
  UseGuards,
} from '@nestjs/common';
import type {
  CreationLocalisation,
  DemandeEtiquettesLocaux,
  Desactivation,
  Localisation,
  ModificationLocalisation,
  PageLocalisation,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { contexteTrace } from '../../socle/audit/journal.service.js';
import { GardeAuthentification } from '../../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../../socle/identite/entite-de-travail.js';
import { dateIso, entierQuery, estObjet, motif, nombre, texte, uuid, versionLue } from '../http.js';
import { LocalisationsService } from './localisations.service.js';

const NIVEAUX = new Set(['PAYS', 'REGION', 'VILLE', 'SITE', 'BATIMENT', 'ETAGE', 'LOCAL']);

/** Localisations et QR de locaux (US-011). */
@Controller('api/v1/referentiels/localisations')
@UseGuards(GardeAuthentification)
export class LocalisationsController {
  constructor(@Inject(LocalisationsService) private readonly localisations: LocalisationsService) {}

  @Get()
  @PermissionExigee('localisation:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('q') q?: string,
    @Query('statut') statut?: string,
    @Query('parentId') parentId?: string,
    @Query('niveau') niveau?: string,
  ): Promise<PageLocalisation> {
    return this.localisations.lister(contexte.entiteIds[0]!, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      ...(q ? { q } : {}),
      ...(statut ? { statut } : {}),
      ...(parentId ? { parentId } : {}),
      ...(niveau ? { niveau } : {}),
    });
  }

  @Post('etiquettes')
  @PermissionExigee('localisation:imprimer-qr')
  async etiquettes(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res() reponse: FastifyReply,
  ): Promise<void> {
    const demande = etiquettes(corps);
    const pdf = await this.localisations.etiquettes(
      contexte.entiteIds[0]!,
      demande.localisationIds,
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse
      .status(200)
      .header('content-type', 'application/pdf')
      .header('content-disposition', 'attachment; filename="etiquettes-locaux.pdf"')
      .send(pdf);
  }

  @Get(':id')
  @PermissionExigee('localisation:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Localisation> {
    const localisation = await this.localisations.lire(contexte.entiteIds[0]!, id);
    void reponse.header('ETag', `"${localisation.version}"`);
    return localisation;
  }

  @Post()
  @PermissionExigee('localisation:gerer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Localisation> {
    const localisation = await this.localisations.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/referentiels/localisations/${localisation.id}`)
      .header('ETag', `"${localisation.version}"`);
    return localisation;
  }

  @Patch(':id')
  @PermissionExigee('localisation:gerer')
  async modifier(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Localisation> {
    const localisation = await this.localisations.modifier(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      modification(corps),
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${localisation.version}"`);
    return localisation;
  }

  @Post(':id/desactivation')
  @PermissionExigee('localisation:gerer')
  async desactiver(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Localisation> {
    const demande = desactivation(corps);
    const localisation = await this.localisations.desactiver(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      demande.dateEffet,
      demande.motif,
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${localisation.version}"`);
    return localisation;
  }
}

function creation(corps: unknown): CreationLocalisation {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de création attendu.');
  const niveau = corps.niveau;
  if (typeof niveau !== 'string' || !NIVEAUX.has(niveau)) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Niveau de localisation invalide.');
  }
  return {
    code: texte(corps.code, 30, true),
    libelle: texte(corps.libelle, 150, true),
    niveau: niveau as CreationLocalisation['niveau'],
    ...(corps.typeSite !== undefined ? { typeSite: texte(corps.typeSite, 60, true) } : {}),
    ...(corps.parentId !== undefined ? { parentId: uuid(corps.parentId, 'parentId') } : {}),
    ...(corps.adresse !== undefined ? { adresse: texte(corps.adresse, 300, false) } : {}),
    ...(corps.latitude !== undefined ? { latitude: nombre(corps.latitude, 'latitude', -90, 90) } : {}),
    ...(corps.longitude !== undefined ? { longitude: nombre(corps.longitude, 'longitude', -180, 180) } : {}),
    ...(corps.superficieM2 !== undefined
      ? { superficieM2: nombre(corps.superficieM2, 'superficieM2', 0) }
      : {}),
    ...(corps.responsableSiteAgentId !== undefined
      ? { responsableSiteAgentId: uuid(corps.responsableSiteAgentId, 'responsableSiteAgentId') }
      : {}),
  };
}

function modification(corps: unknown): ModificationLocalisation {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de modification attendu.');
  return {
    ...(corps.libelle !== undefined ? { libelle: texte(corps.libelle, 150, true) } : {}),
    ...(corps.typeSite !== undefined ? { typeSite: texte(corps.typeSite, 60, true) } : {}),
    ...(corps.adresse !== undefined ? { adresse: texte(corps.adresse, 300, false) } : {}),
    ...(corps.latitude !== undefined ? { latitude: nombre(corps.latitude, 'latitude', -90, 90) } : {}),
    ...(corps.longitude !== undefined ? { longitude: nombre(corps.longitude, 'longitude', -180, 180) } : {}),
    ...(corps.superficieM2 !== undefined
      ? { superficieM2: nombre(corps.superficieM2, 'superficieM2', 0) }
      : {}),
    ...(corps.responsableSiteAgentId !== undefined
      ? {
          responsableSiteAgentId:
            corps.responsableSiteAgentId === null
              ? null
              : uuid(corps.responsableSiteAgentId, 'responsableSiteAgentId'),
        }
      : {}),
  };
}

function desactivation(corps: unknown): Desactivation {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de désactivation attendu.');
  return { dateEffet: dateIso(corps.dateEffet), motif: motif(corps.motif) };
}

function etiquettes(corps: unknown): DemandeEtiquettesLocaux {
  if (!estObjet(corps) || !Array.isArray(corps.localisationIds) || corps.localisationIds.length === 0) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'localisationIds est obligatoire.');
  }
  return {
    localisationIds: corps.localisationIds.map((id, i) => uuid(id, `localisationIds[${i}]`)),
    ...(corps.modeleEtiquetteId !== undefined
      ? { modeleEtiquetteId: uuid(corps.modeleEtiquetteId, 'modeleEtiquetteId') }
      : {}),
  };
}
