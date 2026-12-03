import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type {
  Decompte,
  ImmobilisationEnCours,
  PageImmobilisationEnCours,
  PieceEntree,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import {
  dateIso,
  entierQuery,
  estObjet,
  montant,
  motif,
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
import { type CreationIecComplete, ImmobilisationsEnCoursService } from './iec.service.js';

/** Immobilisations en cours (US-024). */
@Controller('api/v1/immobilisations-en-cours')
@UseGuards(GardeAuthentification)
export class ImmobilisationsEnCoursController {
  constructor(@Inject(ImmobilisationsEnCoursService) private readonly iec: ImmobilisationsEnCoursService) {}

  @Get()
  @PermissionExigee('bien:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('statut') statut?: string,
    @Query('q') q?: string,
  ): Promise<PageImmobilisationEnCours> {
    return this.iec.lister(contexte.entiteIds[0]!, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      ...(statut ? { statut } : {}),
      ...(q ? { q } : {}),
    });
  }

  @Get(':id')
  @PermissionExigee('bien:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ImmobilisationEnCours> {
    const dossier = await this.iec.lire(contexte.entiteIds[0]!, id);
    void reponse.header('ETag', `"${dossier.version}"`);
    return dossier;
  }

  @Post()
  @PermissionExigee('immobilisation-en-cours:gerer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ImmobilisationEnCours> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { iec, rejouee } = await this.iec.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creationIec(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/immobilisations-en-cours/${iec.id}`)
      .header('ETag', `"${iec.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return iec;
  }

  @Post(':id/decomptes')
  @PermissionExigee('immobilisation-en-cours:gerer')
  async ajouterDecompte(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Decompte> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { decompte, rejouee } = await this.iec.ajouterDecompte(
      contexte.entiteIds[0]!,
      id,
      requete.acteur!.utilisateurId,
      creationDecompte(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/immobilisations-en-cours/${id}/decomptes/${decompte.id}`)
      .header('ETag', `"${decompte.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return decompte;
  }

  @Post(':id/decomptes/:decompteId/validation')
  @HttpCode(200)
  async validerDecompte(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Param('decompteId') decompteId: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Decompte> {
    const decompte = await this.iec.validerDecompte(
      contexte.entiteIds[0]!,
      id,
      decompteId,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      requete.acteur!,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${decompte.version}"`);
    return decompte;
  }

  @Get(':id/mises-en-service/courante')
  @PermissionExigee('bien:lire')
  async lirePmsCourante(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceEntree | Record<string, never>> {
    const piece = await this.iec.lirePmsEnCours(contexte.entiteIds[0]!, id);
    if (!piece) return {};
    void reponse.header('ETag', `"${piece.version}"`);
    return piece;
  }

  @Post(':id/mises-en-service')
  @PermissionExigee('immobilisation-en-cours:gerer')
  async mettreEnService(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceEntree> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { piece, rejouee } = await this.iec.mettreEnService(
      contexte.entiteIds[0]!,
      id,
      requete.acteur!.utilisateurId,
      creationMes(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/immobilisations-en-cours/${id}/mises-en-service/${piece.id}`)
      .header('ETag', `"${piece.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return piece;
  }

  @Post(':id/mises-en-service/:pmsId/validation')
  @HttpCode(200)
  async validerMiseEnService(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Param('pmsId') pmsId: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceEntree> {
    const piece = await this.iec.validerMiseEnService(
      contexte.entiteIds[0]!,
      id,
      pmsId,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      requete.acteur!,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${piece.version}"`);
    return piece;
  }

  @Post(':id/cloture')
  @HttpCode(200)
  @PermissionExigee('immobilisation-en-cours:cloturer')
  async cloturer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ImmobilisationEnCours> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const dossier = await this.iec.cloturer(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      motif(corps['motif']),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${dossier.version}"`);
    return dossier;
  }
}

function creationIec(corps: unknown): CreationIecComplete {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const nature = corps['nature'];
  const mode = corps['modeEntreeFiches'];
  return {
    libelle: texte(corps['libelle'], 150, true),
    categoriePrevueId: uuid(corps['categoriePrevueId'], 'categoriePrevueId'),
    dateOuverture: dateIso(corps['dateOuverture']),
    ...(typeof corps['devise'] === 'string'
      ? { devise: corps['devise'] as CreationIecComplete['devise'] }
      : {}),
    ...(typeof corps['description'] === 'string'
      ? { description: texte(corps['description'], 2000, false) }
      : {}),
    ...(nature === 'TRAVAUX' || nature === 'DEVELOPPEMENT_LOGICIEL' || nature === 'AUTRE' ? { nature } : {}),
    ...(mode === 'PRODUCTION_IMMOBILISEE' || mode === 'ACHAT' ? { modeEntreeFiches: mode } : {}),
    ...(corps['budgetPrevisionnel'] !== undefined
      ? { budgetPrevisionnel: montant(corps['budgetPrevisionnel'], 'budgetPrevisionnel') }
      : {}),
  };
}

function creationDecompte(corps: unknown) {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  return {
    ...(corps['fournisseurId'] !== undefined
      ? { fournisseurId: uuid(corps['fournisseurId'], 'fournisseurId') }
      : {}),
    numeroFacture: texte(corps['numeroFacture'], 40, true),
    dateFacture: dateIso(corps['dateFacture']),
    montantHt: montant(corps['montantHt'], 'montantHt'),
    devise: (typeof corps['devise'] === 'string' ? corps['devise'] : 'XOF') as 'XOF',
    ...(corps['tauxChange'] !== undefined ? { tauxChange: montant(corps['tauxChange'], 'tauxChange') } : {}),
  };
}

function creationMes(corps: unknown) {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  if (!Array.isArray(corps['biens']) || corps['biens'].length < 1) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Au moins une fiche bien est requise.');
  }
  return {
    dateMiseEnService: dateIso(corps['dateMiseEnService']),
    ...(typeof corps['totale'] === 'boolean' ? { totale: corps['totale'] } : {}),
    biens: corps['biens'].map((b, i) => {
      if (!estObjet(b)) throw new ErreurMetier('REQUETE_INVALIDE', `Ligne bien ${i + 1} invalide.`);
      return {
        libelle: texte(b['libelle'], 150, true),
        categorieId: uuid(b['categorieId'], 'categorieId'),
        valeurOrigine: montant(b['valeurOrigine'], 'valeurOrigine'),
        localisationId: uuid(b['localisationId'], 'localisationId'),
        ...(b['quantite'] !== undefined ? { quantite: String(b['quantite']) } : {}),
        ...(typeof b['dureeUtiliteMois'] === 'number' ? { dureeUtiliteMois: b['dureeUtiliteMois'] } : {}),
      };
    }),
  };
}
