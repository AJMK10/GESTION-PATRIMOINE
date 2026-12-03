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
  Commande,
  CreationCommande,
  CreationLigneCommande,
  ModificationCommande,
  PageCommande,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import {
  dateIso,
  estObjet,
  montant,
  motif,
  quantite,
  texte,
  uuid,
  versionLue,
  entierQuery,
} from '../../referentiel/http.js';
import { contexteTrace } from '../../socle/audit/journal.service.js';
import { GardeAuthentification } from '../../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../../socle/identite/entite-de-travail.js';
import { CommandesService } from './commandes.service.js';

/** Commandes et marchés (US-020). */
@Controller('api/v1/commandes')
@UseGuards(GardeAuthentification)
export class CommandesController {
  constructor(@Inject(CommandesService) private readonly commandes: CommandesService) {}

  @Get()
  @PermissionExigee('commande:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('q') q?: string,
    @Query('statut') statut?: string | string[],
    @Query('fournisseurId') fournisseurId?: string,
    @Query('categorieId') categorieId?: string,
    @Query('avecReliquat') avecReliquat?: string,
    @Query('du') du?: string,
    @Query('au') au?: string,
  ): Promise<PageCommande> {
    const statuts = statut === undefined ? undefined : Array.isArray(statut) ? statut : [statut];
    return this.commandes.lister(contexte.entiteIds[0]!, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      ...(q ? { q } : {}),
      ...(statuts ? { statut: statuts } : {}),
      ...(fournisseurId ? { fournisseurId } : {}),
      ...(categorieId ? { categorieId } : {}),
      ...(avecReliquat === 'true' ? { avecReliquat: true } : {}),
      ...(du ? { du } : {}),
      ...(au ? { au } : {}),
    });
  }

  @Get(':id')
  @PermissionExigee('commande:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Commande> {
    const commande = await this.commandes.lire(contexte.entiteIds[0]!, id);
    void reponse.header('ETag', `"${commande.version}"`);
    return commande;
  }

  @Post()
  @PermissionExigee('commande:gerer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Commande> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { commande, rejouee } = await this.commandes.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/commandes/${commande.id}`)
      .header('ETag', `"${commande.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return commande;
  }

  @Patch(':id')
  @PermissionExigee('commande:gerer')
  async modifier(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Commande> {
    const commande = await this.commandes.modifier(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      modification(corps),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${commande.version}"`);
    return commande;
  }

  @Post(':id/lignes')
  @PermissionExigee('commande:gerer')
  async ajouterLigne(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Commande> {
    const commande = await this.commandes.ajouterLigne(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      ligne(corps),
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${commande.version}"`);
    return commande;
  }

  @Post(':id/lignes/:ligneId/solde')
  @PermissionExigee('commande:gerer')
  async solder(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Param('ligneId') ligneId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Commande> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps attendu.');
    const commande = await this.commandes.solderLigne(
      contexte.entiteIds[0]!,
      id,
      ligneId,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      motif(corps.motif),
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${commande.version}"`);
    return commande;
  }

  @Post(':id/annulation')
  @PermissionExigee('commande:gerer')
  async annuler(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Commande> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps attendu.');
    const commande = await this.commandes.annuler(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      motif(corps.motif),
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${commande.version}"`);
    return commande;
  }
}

function creation(corps: unknown): CreationCommande {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de création attendu.');
  if (!Array.isArray(corps.lignes) || corps.lignes.length < 1) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Au moins une ligne est obligatoire.');
  }
  return {
    typeEngagement: texte(corps.typeEngagement, 40, true),
    numero: texte(corps.numero, 40, true),
    date: dateIso(corps.date),
    fournisseurId: uuid(corps.fournisseurId, 'fournisseurId'),
    devise: texte(corps.devise, 3, true) as CreationCommande['devise'],
    ...(corps.centreCout !== undefined ? { centreCout: texte(corps.centreCout, 30, false) } : {}),
    ...(corps.projetId !== undefined ? { projetId: uuid(corps.projetId, 'projetId') } : {}),
    ...(corps.sourceFinancement !== undefined
      ? { sourceFinancement: texte(corps.sourceFinancement, 40, false) }
      : {}),
    lignes: corps.lignes.map((l) => ligne(l)),
  };
}

function ligne(corps: unknown): CreationLigneCommande {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Ligne de commande invalide.');
  return {
    designation: texte(corps.designation, 150, true),
    categorieId: uuid(corps.categorieId, 'categorieId'),
    quantiteCommandee: quantite(corps.quantiteCommandee, 'quantiteCommandee', true),
    prixUnitaireHt: montant(corps.prixUnitaireHt, 'prixUnitaireHt'),
  };
}

function modification(corps: unknown): ModificationCommande {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de modification attendu.');
  const patch: ModificationCommande = {};
  if (corps.date !== undefined) patch.date = dateIso(corps.date);
  if (corps.centreCout !== undefined) patch.centreCout = texte(corps.centreCout, 30, false);
  if (corps.projetId !== undefined) {
    patch.projetId = corps.projetId === null ? null : uuid(corps.projetId, 'projetId');
  }
  if (corps.sourceFinancement !== undefined) {
    patch.sourceFinancement = texte(corps.sourceFinancement, 40, false);
  }
  if (corps.lignes !== undefined) {
    if (!Array.isArray(corps.lignes))
      throw new ErreurMetier('REQUETE_INVALIDE', 'lignes doit être un tableau.');
    patch.lignes = corps.lignes.map((l) => {
      if (!estObjet(l)) throw new ErreurMetier('REQUETE_INVALIDE', 'Ligne invalide.');
      return {
        id: uuid(l.id, 'id'),
        ...(l.quantiteCommandee !== undefined
          ? { quantiteCommandee: quantite(l.quantiteCommandee, 'quantiteCommandee', true) }
          : {}),
        ...(l.prixUnitaireHt !== undefined
          ? { prixUnitaireHt: montant(l.prixUnitaireHt, 'prixUnitaireHt') }
          : {}),
        ...(l.designation !== undefined ? { designation: texte(l.designation, 150, true) } : {}),
      };
    });
  }
  return patch;
}
