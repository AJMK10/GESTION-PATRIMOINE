import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { CreationDossierSortie, DossierSortie, PageDossierSortie, PvReforme } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { entierQuery, estObjet, texte, uuid, versionLue } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { DossiersSortieService } from './dossiers-sortie.service.js';

/** Dossiers de sortie (US-080). */
@Controller('api/v1/dossiers-sortie')
@UseGuards(GardeAuthentification)
export class DossiersSortieController {
  constructor(@Inject(DossiersSortieService) private readonly dossiers: DossiersSortieService) {}

  @Get()
  @PermissionExigee('dossier-sortie:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
  ): Promise<PageDossierSortie> {
    return this.dossiers.lister(
      contexte.entiteIds[0]!,
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
    );
  }

  @Post()
  @PermissionExigee('dossier-sortie:creer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DossierSortie> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { dossier, rejouee } = await this.dossiers.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/dossiers-sortie/${dossier.id}`)
      .header('ETag', `"${dossier.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return dossier;
  }

  @Get(':id')
  @PermissionExigee('dossier-sortie:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DossierSortie> {
    const dossier = await this.dossiers.lire(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${dossier.version}"`);
    return dossier;
  }

  @Post(':id/soumission')
  @HttpCode(200)
  @PermissionExigee('dossier-sortie:creer')
  async soumettre(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DossierSortie> {
    const dossier = await this.dossiers.soumettre(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${dossier.version}"`);
    return dossier;
  }

  @Post(':id/examen')
  @HttpCode(200)
  @PermissionExigee('avis-reforme:emettre')
  async examen(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DossierSortie> {
    const dossier = await this.dossiers.mettreEnExamen(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${dossier.version}"`);
    return dossier;
  }

  @Put(':id/lignes/:ligneId/avis')
  @PermissionExigee('avis-reforme:emettre')
  async avis(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Param('ligneId') ligneId: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DossierSortie> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const avis = texte(corps['avis'], 20, true);
    if (avis !== 'REFORMER' && avis !== 'REPARER' && avis !== 'REAFFECTER') {
      throw new ErreurMetier('REQUETE_INVALIDE', 'avis invalide.');
    }
    const dossier = await this.dossiers.enregistrerAvis(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      uuid(ligneId, 'ligneId'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      {
        avis,
        justification: texte(corps['justification'], 2000, true),
        ...(typeof corps['modeRecommande'] === 'string'
          ? { modeRecommande: texte(corps['modeRecommande'], 40, true) }
          : {}),
      },
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${dossier.version}"`);
    return dossier;
  }

  @Post(':id/pv-reforme')
  @PermissionExigee('avis-reforme:emettre')
  async pv(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PvReforme> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    if (!estObjet(corps) || !Array.isArray(corps['presentIds']) || corps['presentIds'].length === 0) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'presentIds obligatoire.');
    }
    const presentIds = corps['presentIds'].map((p, i) => uuid(p, `presentIds[${i}]`));
    const pv = await this.dossiers.genererPv(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      requete.acteur!.utilisateurId,
      presentIds,
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/pv-reforme/${pv.id}`)
      .header('ETag', `"${pv.version}"`);
    return {
      id: pv.id,
      entiteId: contexte.entiteIds[0]!,
      dossierSortieId: pv.dossierSortieId,
      numero: pv.numero,
      statut: pv.statut,
      version: pv.version,
    };
  }

  @Post(':id/approbation')
  @HttpCode(200)
  @PermissionExigee('pv-reforme:approuver')
  async approuver(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DossierSortie> {
    const dossier = await this.dossiers.approuver(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${dossier.version}"`);
    return dossier;
  }
}

function creation(corps: unknown): CreationDossierSortie {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const type = texte(corps['type'], 20, true);
  if (type !== 'REFORME' && type !== 'PERTE' && type !== 'VOL') {
    throw new ErreurMetier('REQUETE_INVALIDE', 'type invalide.');
  }
  if (!Array.isArray(corps['lignes']) || corps['lignes'].length === 0) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'lignes obligatoires.');
  }
  const origine =
    corps['origine'] === 'LISTE' || corps['origine'] === 'INVENTAIRE' || corps['origine'] === 'MAINTENANCE'
      ? corps['origine']
      : 'FICHE';
  return {
    type,
    origine,
    inclureComposants: corps['inclureComposants'] !== false,
    ...(corps['commissionId'] !== undefined
      ? { commissionId: uuid(corps['commissionId'], 'commissionId') }
      : {}),
    lignes: corps['lignes'].map((l) => {
      if (!estObjet(l)) throw new ErreurMetier('REQUETE_INVALIDE', 'ligne invalide.');
      return {
        bienId: uuid(l['bienId'], 'bienId'),
        motif: texte(l['motif'], 40, true),
        etatConstate: texte(l['etatConstate'], 40, true),
        ...(typeof l['modeSouhaite'] === 'string'
          ? { modeSouhaite: l['modeSouhaite'] as CreationDossierSortie['lignes'][0]['modeSouhaite'] }
          : {}),
      };
    }),
  };
}
