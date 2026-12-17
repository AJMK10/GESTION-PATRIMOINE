import { Body, Controller, Get, Inject, Put, Req, UseGuards } from '@nestjs/common';
import type { Moi, PermissionsEffectives, PreferencesUtilisateur } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyRequest } from 'fastify';

import { contexteTrace } from '../audit/journal.service.js';
import { GardeAuthentification } from '../authentification/garde-authentification.js';
import { AbonnementGardeService } from '../abonnement-garde.service.js';
import { permissionsEffectives } from './acteur.js';
import { EntiteDeTravail, type ContexteEntite } from './entite-de-travail.js';
import { IdentiteService } from './identite.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Profil de l'utilisateur connecté (US-001, US-007). */
@Controller('api/v1')
@UseGuards(GardeAuthentification)
export class IdentiteController {
  constructor(
    @Inject(IdentiteService) private readonly identite: IdentiteService,
    @Inject(AbonnementGardeService) private readonly abonnements: AbonnementGardeService,
  ) {}

  @Get('moi')
  async moi(@Req() requete: FastifyRequest): Promise<Moi> {
    const acteur = requete.acteur!;
    const entiteCourante = acteur.derniereEntiteId ?? acteur.entites[0]?.id ?? null;
    // Essai / abonnement SaaS de l'entité courante : affiché à tous les utilisateurs (web et mobile).
    const abonnement = entiteCourante ? await this.abonnements.etat(entiteCourante) : null;
    return {
      abonnement,
      utilisateurId: acteur.utilisateurId,
      agentId: acteur.agentId,
      identifiant: acteur.identifiant,
      nomComplet: acteur.nomComplet,
      email: acteur.email,
      photoProfilUrl: `/api/v1/utilisateurs/${acteur.utilisateurId}/photo-profil`,
      entites: acteur.entites.map((e) => ({
        id: e.id,
        code: e.code,
        raisonSociale: e.raisonSociale,
        typeOrganisation: e.typeOrganisation,
      })),
      derniereEntiteId: entiteCourante,
      exerciceParDefautId: null,
      profils: acteur.profils,
      detenteur: acteur.profils.includes('DETENTEUR'),
      modulesParEntite: acteur.modulesParEntite ?? {},
      offreParEntite: acteur.offreParEntite ?? {},
      adminPlateforme: acteur.plateforme === true,
    };
  }

  @Get('moi/permissions')
  permissions(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
  ): PermissionsEffectives {
    const entiteId = contexte.entiteIds[0] as string;
    return { entiteId, permissions: permissionsEffectives(requete.acteur!.permissions, entiteId) };
  }

  @Put('moi/preferences')
  async preferences(@Req() requete: FastifyRequest, @Body() corps: unknown): Promise<PreferencesUtilisateur> {
    const acteur = requete.acteur!;
    const entiteId = entiteDemandee(corps);
    if (!acteur.entites.some((entite) => entite.id === entiteId)) {
      throw new ErreurMetier(
        'ENTITE_DE_TRAVAIL_NON_AUTORISEE',
        "L'entité retenue n'appartient pas au périmètre.",
        {
          regle: 'RG-T01',
        },
      );
    }
    await this.identite.memoriserEntite(acteur, entiteId, contexteTrace(requete));
    return { derniereEntiteId: entiteId };
  }
}

function entiteDemandee(corps: unknown): string {
  const entiteId =
    typeof corps === 'object' && corps !== null && 'derniereEntiteId' in corps
      ? corps.derniereEntiteId
      : undefined;
  if (typeof entiteId !== 'string' || !UUID.test(entiteId)) {
    throw new ErreurMetier('REQUETE_INVALIDE', "L'entité retenue est absente ou n'est pas un identifiant.");
  }
  return entiteId;
}
