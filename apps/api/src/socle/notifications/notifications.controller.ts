import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Notification, PageNotification, PreferencesNotification } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyRequest } from 'fastify';

import { entierQuery, estObjet } from '../../referentiel/http.js';
import { GardeAuthentification } from '../authentification/garde-authentification.js';
import { EntiteDeTravail, PermissionExigee, type ContexteEntite } from '../identite/entite-de-travail.js';
import { NotificationsService } from './notifications.service.js';

/** Notifications et préférences (US-095). */
@Controller('api/v1')
@UseGuards(GardeAuthentification)
export class NotificationsController {
  constructor(@Inject(NotificationsService) private readonly notifications: NotificationsService) {}

  @Get('notifications')
  @PermissionExigee('authentifie')
  async lister(
    @EntiteDeTravail(true) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('nonLues') nonLues?: string,
  ): Promise<PageNotification> {
    return this.notifications.lister(requete.acteur!.utilisateurId, contexte.entiteIds, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      ...(nonLues === 'true' ? { nonLues: true } : {}),
    });
  }

  @Post('notifications/:id/lecture')
  @HttpCode(200)
  @PermissionExigee('authentifie')
  async marquerLue(
    @EntiteDeTravail(true) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Param('id') id: string,
  ): Promise<Notification> {
    return this.notifications.marquerLue(requete.acteur!.utilisateurId, contexte.entiteIds, id);
  }

  @Post('notifications/lecture-globale')
  @HttpCode(204)
  @PermissionExigee('authentifie')
  async toutLire(
    @EntiteDeTravail(true) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
  ): Promise<void> {
    await this.notifications.toutMarquerLu(requete.acteur!.utilisateurId, contexte.entiteIds);
  }

  @Get('moi/preferences-notification')
  @PermissionExigee('authentifie')
  async lirePrefs(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
  ): Promise<PreferencesNotification> {
    return this.notifications.lirePreferences(requete.acteur!.utilisateurId, contexte.entiteIds);
  }

  @Put('moi/preferences-notification')
  @PermissionExigee('authentifie')
  async sauverPrefs(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<PreferencesNotification> {
    if (!estObjet(corps) || !Array.isArray(corps['parType'])) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'parType[] obligatoire.');
    }
    const prefs: PreferencesNotification = {
      recapitulatifQuotidien: corps['recapitulatifQuotidien'] === true,
      parType: corps['parType'].map((p: unknown) => {
        if (!estObjet(p) || typeof p['type'] !== 'string' || !Array.isArray(p['canaux'])) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'Entrée de préférence invalide.');
        }
        return {
          type: p['type'],
          canaux: p['canaux'].filter(
            (c: unknown): c is 'IN_APP' | 'EMAIL' | 'SMS' => c === 'IN_APP' || c === 'EMAIL' || c === 'SMS',
          ),
        };
      }),
    };
    return this.notifications.enregistrerPreferences(
      requete.acteur!.utilisateurId,
      contexte.entiteIds,
      prefs,
    );
  }
}
