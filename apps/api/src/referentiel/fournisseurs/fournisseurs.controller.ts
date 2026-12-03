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
  CreationFournisseur,
  DemandeFusion,
  Desactivation,
  Fournisseur,
  PageFournisseur,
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
import { dateIso, entierQuery, estObjet, motif, texte, uuid, versionLue } from '../http.js';
import { FournisseursService } from './fournisseurs.service.js';

/** Fournisseurs du groupe (US-014). */
@Controller('api/v1/referentiels/fournisseurs')
@UseGuards(GardeAuthentification)
export class FournisseursController {
  constructor(@Inject(FournisseursService) private readonly fournisseurs: FournisseursService) {}

  @Get()
  @PermissionExigee('fournisseur:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('q') q?: string,
    @Query('statut') statut?: string,
  ): Promise<PageFournisseur> {
    return this.fournisseurs.lister(contexte.entiteIds[0]!, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      ...(q ? { q } : {}),
      ...(statut ? { statut } : {}),
    });
  }

  @Get(':id')
  @PermissionExigee('fournisseur:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Fournisseur> {
    const fournisseur = await this.fournisseurs.lire(contexte.entiteIds[0]!, id);
    void reponse.header('ETag', `"${fournisseur.version}"`);
    return fournisseur;
  }

  @Post()
  @PermissionExigee('fournisseur:gerer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
    @Query('confirmerSimilaire') confirmerSimilaire = '',
  ): Promise<Fournisseur> {
    const fournisseur = await this.fournisseurs.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
      contexteTrace(requete),
      confirmerSimilaire === 'true' || confirmerSimilaire === '1',
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/referentiels/fournisseurs/${fournisseur.id}`)
      .header('ETag', `"${fournisseur.version}"`);
    return fournisseur;
  }

  @Patch(':id')
  @PermissionExigee('fournisseur:gerer')
  async modifier(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Fournisseur> {
    const fournisseur = await this.fournisseurs.modifier(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      creation(corps, false),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${fournisseur.version}"`);
    return fournisseur;
  }

  @Post(':id/desactivation')
  @PermissionExigee('fournisseur:gerer')
  async desactiver(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Fournisseur> {
    const demande = desactivation(corps);
    const fournisseur = await this.fournisseurs.desactiver(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      demande.motif,
      contexteTrace(requete),
    );
    void demande.dateEffet;
    void reponse.status(200).header('ETag', `"${fournisseur.version}"`);
    return fournisseur;
  }

  @Post(':id/fusion')
  @PermissionExigee('fournisseur:fusionner')
  async fusionner(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Fournisseur> {
    const fournisseur = await this.fournisseurs.fusionner(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      fusion(corps),
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${fournisseur.version}"`);
    return fournisseur;
  }
}

function desactivation(corps: unknown): Desactivation {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de désactivation attendu.');
  return { dateEffet: dateIso(corps.dateEffet), motif: motif(corps.motif) };
}

function creation(corps: unknown, codeObligatoire = true): CreationFournisseur {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de création attendu.');
  return {
    ...(codeObligatoire || corps.code !== undefined
      ? { code: texte(corps.code, 20, codeObligatoire) }
      : { code: '' }),
    ...(corps.raisonSociale !== undefined || codeObligatoire
      ? { raisonSociale: texte(corps.raisonSociale, 200, codeObligatoire) }
      : { raisonSociale: '' }),
    ...(corps.identifiantFiscal !== undefined
      ? { identifiantFiscal: texte(corps.identifiantFiscal, 30, false) }
      : {}),
    ...(corps.rccm !== undefined ? { rccm: texte(corps.rccm, 40, false) } : {}),
    ...(corps.adresse !== undefined ? { adresse: texte(corps.adresse, 300, false) } : {}),
    ...(corps.telephone !== undefined ? { telephone: texte(corps.telephone, 30, false) } : {}),
    ...(corps.email !== undefined ? { email: texte(corps.email, 200, false) } : {}),
    ...(corps.contact !== undefined ? { contact: texte(corps.contact, 150, false) } : {}),
    ...(corps.codeTiersErp !== undefined ? { codeTiersErp: texte(corps.codeTiersErp, 40, false) } : {}),
  };
}

function fusion(corps: unknown): DemandeFusion {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de fusion attendu.');
  if (!Array.isArray(corps.doublonIds) || corps.doublonIds.length === 0) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Au moins un doublon est requis.');
  }
  return {
    doublonIds: corps.doublonIds.map((id) => uuid(id, 'doublonIds')),
    motif: motif(corps.motif),
  };
}
