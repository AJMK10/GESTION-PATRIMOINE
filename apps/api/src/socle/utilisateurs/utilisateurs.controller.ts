import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { AttributionProfil, PageUtilisateur, Utilisateur } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { entierQuery, estObjet, motif, texte, uuid, versionLue } from '../../referentiel/http.js';
import { contexteTrace } from '../audit/journal.service.js';
import { GardeAuthentification } from '../authentification/garde-authentification.js';
import { aLaPermission } from '../identite/acteur.js';
import { EntiteDeTravail, PermissionExigee, type ContexteEntite } from '../identite/entite-de-travail.js';
import { UtilisateursService } from './utilisateurs.service.js';

/** Administration des comptes (US-002). */
@Controller('api/v1')
@UseGuards(GardeAuthentification)
export class UtilisateursController {
  constructor(@Inject(UtilisateursService) private readonly utilisateurs: UtilisateursService) {}

  @Get('utilisateurs')
  @PermissionExigee('utilisateur:lire')
  async lister(
    @EntiteDeTravail(true) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('q') q?: string,
    @Query('statut') statut?: string | string[],
  ): Promise<PageUtilisateur> {
    const statuts = statut === undefined ? undefined : Array.isArray(statut) ? statut : [statut];
    return this.utilisateurs.lister(contexte.entiteIds, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      ...(q ? { q } : {}),
      ...(statuts ? { statut: statuts } : {}),
    });
  }

  @Get('utilisateurs/:id')
  @PermissionExigee('utilisateur:lire')
  async lire(
    @EntiteDeTravail(true) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Utilisateur> {
    const user = await this.utilisateurs.lire(contexte.entiteIds, id);
    void reponse.header('ETag', `"${user.version}"`);
    return user;
  }

  @Post('utilisateurs')
  @PermissionExigee('utilisateur:creer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Utilisateur> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const user = await this.utilisateurs.creer(
      contexte.entiteIds,
      requete.acteur!.utilisateurId,
      {
        agentId: uuid(corps['agentId'], 'agentId'),
        identifiant: texte(corps['identifiant'], 100, true),
        source: corps['source'] === 'LOCAL' ? 'LOCAL' : 'ANNUAIRE_AD',
        ...(typeof corps['email'] === 'string' ? { email: corps['email'] } : {}),
        ...(typeof corps['photoProfilDocumentId'] === 'string'
          ? { photoProfilDocumentId: uuid(corps['photoProfilDocumentId'], 'photoProfilDocumentId') }
          : {}),
      },
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/utilisateurs/${user.id}`)
      .header('ETag', `"${user.version}"`);
    return user;
  }

  @Put('utilisateurs/:id/photo-profil')
  @PermissionExigee('authentifie')
  async deposerPhoto(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Utilisateur> {
    const acteur = requete.acteur!;
    const estSoi = id === acteur.utilisateurId;
    const peutAdministrer = contexte.entiteIds.some((e) => aLaPermission(acteur, 'utilisateur:creer', e));
    if (!estSoi && !peutAdministrer) {
      throw new ErreurMetier('ACCES_REFUSE', 'Vous ne pouvez modifier que votre propre photo.');
    }
    const depot = await lireFichierImage(requete);
    // Sa propre photo se change depuis n'importe quelle organisation du groupe où l'on travaille :
    // la photo est rangée dans l'organisation de rattachement de la personne.
    const entitesPhoto = estSoi ? acteur.entites.map((e) => e.id) : contexte.entiteIds;
    const user = await this.utilisateurs.deposerPhoto(
      entitesPhoto,
      id,
      acteur.utilisateurId,
      depot.fichier,
      depot.nomFichier,
      depot.typeMime,
    );
    void reponse.header('ETag', `"${user.version}"`);
    return user;
  }

  @Get('utilisateurs/:id/photo-profil')
  @PermissionExigee('authentifie')
  async lirePhoto(
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Res() reponse: FastifyReply,
  ): Promise<void> {
    const acteur = requete.acteur!;
    const entete = requete.headers['x-entite-id'];
    // Sa propre photo se lit depuis n'importe quelle organisation où l'on travaille.
    const entiteIds =
      id !== acteur.utilisateurId && typeof entete === 'string' && entete !== '' && entete !== 'TOUTES'
        ? [entete]
        : acteur.entites.map((e) => e.id);
    const entiteId = entiteIds[0] ?? '';
    const peutLire =
      id === acteur.utilisateurId || (entiteId !== '' && aLaPermission(acteur, 'utilisateur:lire', entiteId));
    const photo = await this.utilisateurs.lirePhoto(entiteIds, id, acteur.utilisateurId, peutLire);
    void reponse.header('content-type', photo.typeMime).header('cache-control', 'private, max-age=300');
    void reponse.send(photo.buffer);
  }

  @Patch('utilisateurs/:id')
  @PermissionExigee('utilisateur:creer')
  async modifier(
    @EntiteDeTravail(true) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Utilisateur> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const patch: { email?: string; photoProfilDocumentId?: string | null } = {};
    if (typeof corps['email'] === 'string') patch.email = corps['email'];
    if (corps['photoProfilDocumentId'] === null) patch.photoProfilDocumentId = null;
    else if (typeof corps['photoProfilDocumentId'] === 'string') {
      patch.photoProfilDocumentId = uuid(corps['photoProfilDocumentId'], 'photoProfilDocumentId');
    }
    const user = await this.utilisateurs.modifier(
      contexte.entiteIds,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      patch,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${user.version}"`);
    return user;
  }

  @Post('utilisateurs/:id/suspension')
  @HttpCode(200)
  @PermissionExigee('utilisateur:suspendre')
  async suspendre(
    @EntiteDeTravail(true) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Utilisateur> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const user = await this.utilisateurs.suspendre(
      contexte.entiteIds,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      motif(corps['motif']),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${user.version}"`);
    return user;
  }

  @Post('utilisateurs/:id/corbeille')
  @HttpCode(200)
  @PermissionExigee('utilisateur:suspendre')
  async mettreEnCorbeille(
    @EntiteDeTravail(true) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Utilisateur> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const user = await this.utilisateurs.mettreEnCorbeille(
      contexte.entiteIds,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      motif(corps['motif']),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${user.version}"`);
    return user;
  }

  @Post('utilisateurs/:id/reactivation')
  @HttpCode(200)
  @PermissionExigee('utilisateur:suspendre')
  async reactiver(
    @EntiteDeTravail(true) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Utilisateur> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const user = await this.utilisateurs.reactiver(
      contexte.entiteIds,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      motif(corps['motif']),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${user.version}"`);
    return user;
  }

  @Post('utilisateurs/:id/profils')
  @PermissionExigee('attribution:creer')
  async attribuer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<AttributionProfil> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const perimetre = corps['perimetre'];
    if (!estObjet(perimetre)) throw new ErreurMetier('REQUETE_INVALIDE', 'Périmètre obligatoire.');
    const attr = await this.utilisateurs.attribuerProfil(
      contexte.entiteIds,
      id,
      requete.acteur!.utilisateurId,
      {
        profilId: uuid(corps['profilId'], 'profilId'),
        perimetre: {
          entiteIds: Array.isArray(perimetre['entiteIds'])
            ? perimetre['entiteIds'].map((e: unknown) => uuid(e, 'entiteId'))
            : contexte.entiteIds,
          inclureSousStructures: perimetre['inclureSousStructures'] !== false,
        },
        dateDebut: texte(corps['dateDebut'], 10, true),
        ...(typeof corps['dateFin'] === 'string' ? { dateFin: corps['dateFin'] } : {}),
        motif: motif(corps['motif']),
      },
      contexteTrace(requete),
    );
    void reponse.status(201).header('Location', `/api/v1/attributions/${attr.id}`);
    return attr;
  }

  /** Approbation d'un profil sensible par un second approbateur (Q-46). */
  @Post('attributions/:id/approbation')
  @HttpCode(200)
  @PermissionExigee('attribution:approuver')
  async approuverAttribution(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<AttributionProfil> {
    const commentaire =
      estObjet(corps) && corps['commentaire'] !== undefined
        ? texte(corps['commentaire'], 2000, false) || null
        : null;
    return this.utilisateurs.deciderAttribution(
      contexte.entiteIds,
      uuid(id, 'id'),
      requete.acteur!.utilisateurId,
      'APPROUVER',
      commentaire,
      contexteTrace(requete),
    );
  }

  @Post('attributions/:id/rejet')
  @HttpCode(200)
  @PermissionExigee('attribution:approuver')
  async rejeterAttribution(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<AttributionProfil> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    return this.utilisateurs.deciderAttribution(
      contexte.entiteIds,
      uuid(id, 'id'),
      requete.acteur!.utilisateurId,
      'REJETER',
      motif(corps['motif']),
      contexteTrace(requete),
    );
  }

  @Get('profils')
  @PermissionExigee('profil:lire')
  async listerProfils(@EntiteDeTravail(true) _contexte: ContexteEntite) {
    return this.utilisateurs.listerProfils();
  }
}

async function lireFichierImage(
  requete: FastifyRequest,
): Promise<{ fichier: Buffer; nomFichier: string; typeMime: string }> {
  let fichier: Buffer | undefined;
  let nomFichier = 'photo.jpg';
  let typeMime = 'image/jpeg';
  for await (const partie of requete.parts()) {
    if (partie.type === 'file') {
      fichier = await partie.toBuffer();
      nomFichier = partie.filename || nomFichier;
      typeMime = partie.mimetype || typeMime;
    }
  }
  if (!fichier) throw new ErreurMetier('REQUETE_INVALIDE', 'Fichier image manquant (champ fichier).');
  return { fichier, nomFichier, typeMime };
}
