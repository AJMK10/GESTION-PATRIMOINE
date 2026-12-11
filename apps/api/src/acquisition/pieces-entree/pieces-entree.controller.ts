import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { LignePieceEntree, PagePieceEntree, PieceEntree } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import {
  dateIso,
  entierQuery,
  estObjet,
  montant,
  motif,
  quantite,
  texte,
  uuid,
  versionLue,
} from '../../referentiel/http.js';
import { contexteTrace } from '../../socle/audit/journal.service.js';
import { GardeAuthentification } from '../../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../../socle/identite/entite-de-travail.js';
import {
  type BordereauTransfertRecu,
  type CreationPieceEntreeComplete,
  PiecesEntreeService,
} from './pieces-entree.service.js';

/** Pièces d'entrée : PV (US-021) et hors achat (US-022). */
@Controller('api/v1/pieces-entree')
@UseGuards(GardeAuthentification)
export class PiecesEntreeController {
  constructor(@Inject(PiecesEntreeService) private readonly pieces: PiecesEntreeService) {}

  @Get()
  @PermissionExigee('piece-entree:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('statut') statut?: string,
    @Query('commandeId') commandeId?: string,
    @Query('typePiece') typePiece?: string,
  ): Promise<PagePieceEntree> {
    return this.pieces.lister(contexte.entiteIds[0]!, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      ...(statut ? { statut } : {}),
      ...(commandeId ? { commandeId } : {}),
      ...(typePiece ? { typePiece } : {}),
    });
  }

  /** Bordereaux inter-entités reçus, pas encore repris en transfert entrant (ENT-01, Q-36). */
  @Get('bordereaux-transfert-recus')
  @PermissionExigee('piece-entree:creer')
  async bordereauxRecus(@EntiteDeTravail(false) contexte: ContexteEntite): Promise<BordereauTransfertRecu[]> {
    return this.pieces.bordereauxTransfertRecus(contexte.entiteIds[0]!);
  }

  @Get(':id')
  @PermissionExigee('piece-entree:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceEntree> {
    const piece = await this.pieces.lire(contexte.entiteIds[0]!, id);
    void reponse.header('ETag', `"${piece.version}"`);
    return piece;
  }

  @Post()
  @PermissionExigee('piece-entree:creer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceEntree> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { piece, rejouee } = await this.pieces.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/pieces-entree/${piece.id}`)
      .header('ETag', `"${piece.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return piece;
  }

  @Post(':id/soumission')
  @PermissionExigee('piece-entree:creer')
  async soumettre(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceEntree> {
    const piece = await this.pieces.soumettre(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${piece.version}"`);
    return piece;
  }

  @Post(':id/validation')
  @PermissionExigee('authentifie')
  async valider(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceEntree> {
    const piece = await this.pieces.valider(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
      requete.acteur!,
    );
    void reponse.status(200).header('ETag', `"${piece.version}"`);
    return piece;
  }

  @Post(':id/rejet')
  @PermissionExigee('piece-entree:valider')
  async rejeter(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceEntree> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps attendu.');
    const piece = await this.pieces.rejeter(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      motif(corps.motif),
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${piece.version}"`);
    return piece;
  }

  @Post(':id/renvoi')
  @PermissionExigee('piece-entree:valider')
  async renvoyer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceEntree> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps attendu.');
    const piece = await this.pieces.renvoyer(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      motif(corps.motif),
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${piece.version}"`);
    return piece;
  }
}

function creation(corps: unknown): CreationPieceEntreeComplete {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de création attendu.');
  if (!Array.isArray(corps.lignes) || corps.lignes.length < 1) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Au moins une ligne est obligatoire.');
  }
  return {
    typePiece: texte(corps.typePiece, 40, true) as CreationPieceEntreeComplete['typePiece'],
    ...(corps.modeEntree !== undefined
      ? { modeEntree: texte(corps.modeEntree, 40, true) as CreationPieceEntreeComplete['modeEntree'] }
      : {}),
    ...(corps.commandeId !== undefined ? { commandeId: uuid(corps.commandeId, 'commandeId') } : {}),
    ...(corps.fournisseurId !== undefined
      ? { fournisseurId: uuid(corps.fournisseurId, 'fournisseurId') }
      : {}),
    ...(corps.tiers !== undefined ? { tiers: texte(corps.tiers, 200, false) } : {}),
    ...(corps.numeroFacture !== undefined ? { numeroFacture: texte(corps.numeroFacture, 40, false) } : {}),
    ...(corps.dateFacture !== undefined ? { dateFacture: dateIso(corps.dateFacture) } : {}),
    dateReception: dateIso(corps.dateReception),
    ...(corps.dateAcquisition !== undefined ? { dateAcquisition: dateIso(corps.dateAcquisition) } : {}),
    localisationReceptionId: uuid(corps.localisationReceptionId, 'localisationReceptionId'),
    ...(corps.devise !== undefined
      ? { devise: texte(corps.devise, 3, true) as CreationPieceEntreeComplete['devise'] }
      : {}),
    ...(corps.tauxChange !== undefined ? { tauxChange: String(corps.tauxChange) } : {}),
    ...(corps.referenceActe !== undefined ? { referenceActe: texte(corps.referenceActe, 100, false) } : {}),
    ...(corps.dateActe !== undefined ? { dateActe: dateIso(corps.dateActe) } : {}),
    ...(corps.methodeEstimationId !== undefined
      ? { methodeEstimationId: uuid(corps.methodeEstimationId, 'methodeEstimationId') }
      : {}),
    ...(corps.bienOrigineId !== undefined
      ? { bienOrigineId: uuid(corps.bienOrigineId, 'bienOrigineId') }
      : {}),
    ...(corps.pieceMouvementOrigineId !== undefined && corps.pieceMouvementOrigineId !== null
      ? { pieceMouvementOrigineId: uuid(corps.pieceMouvementOrigineId, 'pieceMouvementOrigineId') }
      : {}),
    lignes: corps.lignes.map((l) => ligne(l)),
  };
}

function ligne(corps: unknown): LignePieceEntree {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Ligne invalide.');
  return {
    ...(corps.ligneCommandeId !== undefined
      ? { ligneCommandeId: uuid(corps.ligneCommandeId, 'ligneCommandeId') }
      : {}),
    categorieId: uuid(corps.categorieId, 'categorieId'),
    libelle: texte(corps.libelle, 150, true),
    quantiteRecue: quantite(corps.quantiteRecue, 'quantiteRecue', true),
    quantiteConforme: quantite(corps.quantiteConforme, 'quantiteConforme'),
    ...(corps.motifNonConformite !== undefined
      ? { motifNonConformite: texte(corps.motifNonConformite, 500, false) }
      : {}),
    prixUnitaireHt: montant(corps.prixUnitaireHt, 'prixUnitaireHt'),
    ...(corps.montantTva !== undefined ? { montantTva: montant(corps.montantTva, 'montantTva') } : {}),
    ...(corps.fraisAccessoires !== undefined
      ? { fraisAccessoires: montant(corps.fraisAccessoires, 'fraisAccessoires') }
      : {}),
    ...(Array.isArray(corps.numerosSerie)
      ? { numerosSerie: corps.numerosSerie.map((s) => texte(s, 100, true)) }
      : {}),
    ...(corps.dureeUtiliteMois !== undefined ? { dureeUtiliteMois: Number(corps.dureeUtiliteMois) } : {}),
  };
}
