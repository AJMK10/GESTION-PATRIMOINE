import { Controller, Get, Headers, Inject, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { PageReprise, Reprise, TacheAsynchrone } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { entierQuery, uuid, versionLue, dateIso, texte } from '../../referentiel/http.js';
import { contexteTrace } from '../audit/journal.service.js';
import { GardeAuthentification } from '../authentification/garde-authentification.js';
import { EntiteDeTravail, PermissionExigee, type ContexteEntite } from '../identite/entite-de-travail.js';
import { ReprisesService } from './reprises.service.js';

/** Reprise patrimoniale (US-031 T1). */
@Controller('api/v1/reprises')
@UseGuards(GardeAuthentification)
export class ReprisesController {
  constructor(@Inject(ReprisesService) private readonly reprises: ReprisesService) {}

  @Get()
  @PermissionExigee('reprise:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
  ): Promise<PageReprise> {
    return this.reprises.lister(
      contexte.entiteIds[0]!,
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
    );
  }

  @Get(':id')
  @PermissionExigee('reprise:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Reprise> {
    const reprise = await this.reprises.lire(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${reprise.version}"`);
    return reprise;
  }

  @Get(':id/rapport')
  @PermissionExigee('reprise:lire')
  async rapport(@EntiteDeTravail(false) contexte: ContexteEntite, @Param('id') id: string) {
    return this.reprises.rapport(contexte.entiteIds[0]!, uuid(id, 'id'));
  }

  @Post()
  @PermissionExigee('reprise:executer')
  async deposer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<TacheAsynchrone> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const depot = await lireDepot(requete);
    const tache = await this.reprises.deposer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      depot,
      cle.trim(),
    );
    void reponse
      .status(202)
      .header('Location', `/api/v1/taches-asynchrones/${tache.id}`)
      .header('Retry-After', '2');
    return tache;
  }

  @Post(':id/controle-a-blanc')
  @PermissionExigee('reprise:executer')
  async controler(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Headers('idempotency-key') cle: string | undefined,
    @Req() requete: FastifyRequest,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<TacheAsynchrone> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const tache = await this.reprises.controlerABlanc(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      uuid(id, 'id'),
      versionLue(ifMatch),
    );
    void reponse
      .status(202)
      .header('Location', `/api/v1/taches-asynchrones/${tache.id}`)
      .header('Retry-After', '2');
    return tache;
  }

  @Post(':id/validation-totaux')
  @PermissionExigee('reprise:valider-totaux')
  async validerTotaux(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Reprise> {
    const reprise = await this.reprises.validerTotaux(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      uuid(id, 'id'),
      versionLue(ifMatch),
    );
    void reponse.status(200).header('ETag', `"${reprise.version}"`);
    return reprise;
  }

  @Post(':id/chargement')
  @PermissionExigee('reprise:executer')
  async charger(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Headers('idempotency-key') cle: string | undefined,
    @Req() requete: FastifyRequest,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<TacheAsynchrone> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const tache = await this.reprises.charger(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      uuid(id, 'id'),
      versionLue(ifMatch),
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
): Promise<{ fichier: Buffer; nomFichier: string; dateReprise: string; commentaire?: string }> {
  let fichier: Buffer | undefined;
  let nomFichier = 'reprise.csv';
  let dateReprise: string | undefined;
  let commentaire: string | undefined;
  for await (const partie of requete.parts()) {
    if (partie.type === 'file') {
      fichier = await partie.toBuffer();
      nomFichier = partie.filename || nomFichier;
    } else if (partie.fieldname === 'dateReprise') {
      dateReprise = String(partie.value);
    } else if (partie.fieldname === 'commentaire') {
      commentaire = String(partie.value);
    }
  }
  if (!fichier) throw new ErreurMetier('REQUETE_INVALIDE', 'Fichier de reprise manquant.');
  if (!dateReprise) throw new ErreurMetier('REQUETE_INVALIDE', 'dateReprise obligatoire.');
  return {
    fichier,
    nomFichier,
    dateReprise: dateIso(dateReprise),
    ...(commentaire ? { commentaire: texte(commentaire, 500, false) } : {}),
  };
}
