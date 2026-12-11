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
  ControleLotExport,
  CreationLotExport,
  LotExport,
  PageLotExport,
  TacheAsynchrone,
} from '@sigp/contracts';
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
import { LotsExportService } from './lots-export.service.js';

/** Lots d'export ERP (US-057 T1). */
@Controller('api/v1/lots-export')
@UseGuards(GardeAuthentification)
export class LotsExportController {
  constructor(@Inject(LotsExportService) private readonly lots: LotsExportService) {}

  @Get()
  @PermissionExigee('ecriture:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
  ): Promise<PageLotExport> {
    return this.lots.lister(contexte.entiteIds[0]!, entierQuery(page, 1, 1), entierQuery(taille, 50, 1, 200));
  }

  @Post()
  @PermissionExigee('ecriture:generer')
  async generer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<TacheAsynchrone> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { tache, rejouee } = await this.lots.generer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse.status(202).header('Location', `/api/v1/taches-asynchrones/${tache.id}`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return tache;
  }

  @Get(':id')
  @PermissionExigee('ecriture:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<LotExport> {
    const lot = await this.lots.lire(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${lot.version ?? 0}"`);
    return lot;
  }

  @Get(':id/fichier')
  @PermissionExigee('ecriture:generer')
  async telecharger(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
    @Query('format') format = 'CSV',
    @Query('longueurCompte') longueurCompte?: string,
    @Query('separateur') separateur = 'TAB',
    @Query('encodage') encodage = 'UTF8',
  ): Promise<string | Buffer> {
    const formatFichier = format.toUpperCase();
    if (formatFichier === 'FEC') {
      const sep = separateur.toUpperCase();
      const enc = encodage.toUpperCase();
      if (sep !== 'TAB' && sep !== 'PIPE') {
        throw new ErreurMetier('REQUETE_INVALIDE', 'separateur : TAB ou PIPE.');
      }
      if (enc !== 'UTF8' && enc !== 'ANSI') {
        throw new ErreurMetier('REQUETE_INVALIDE', 'encodage : UTF8 ou ANSI.');
      }
      const longueur = longueurCompte ? Number(longueurCompte) : undefined;
      if (longueur !== undefined && (!Number.isInteger(longueur) || longueur < 4 || longueur > 20)) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'longueurCompte : entier entre 4 et 20.');
      }
      const fichier = await this.lots.telechargerFec(contexte.entiteIds[0]!, uuid(id, 'id'), {
        separateur: sep,
        encodage: enc,
        ...(longueur ? { longueurCompte: longueur } : {}),
      });
      void reponse
        .header('content-type', `text/plain; charset=${enc === 'ANSI' ? 'windows-1252' : 'utf-8'}`)
        .header('content-disposition', `attachment; filename="${fichier.nomFichier}"`);
      return fichier.contenu;
    }
    if (formatFichier !== 'CSV') {
      throw new ErreurMetier('REQUETE_INVALIDE', 'format : CSV ou FEC.');
    }
    const fichier = await this.lots.telechargerCsv(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="${fichier.nomFichier}"`);
    return fichier.contenu;
  }

  @Get(':id/controle')
  @PermissionExigee('ecriture:lire')
  async controler(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
  ): Promise<ControleLotExport> {
    return this.lots.controler(contexte.entiteIds[0]!, uuid(id, 'id'));
  }

  @Post(':id/transmission')
  @HttpCode(200)
  @PermissionExigee('export-comptable:transmettre')
  async transmettre(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<LotExport> {
    if (!estObjet(corps) || (corps['canal'] !== 'DEPOT_FICHIER' && corps['canal'] !== 'TELECHARGEMENT_ERP')) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'canal obligatoire (DEPOT_FICHIER | TELECHARGEMENT_ERP).');
    }
    const lot = await this.lots.transmettre(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      corps['canal'],
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${lot.version ?? 0}"`);
    return lot;
  }

  @Post(':id/retransmission')
  @HttpCode(200)
  @PermissionExigee('export-comptable:transmettre')
  async retransmettre(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<LotExport> {
    return this.transmettre(contexte, id, requete, ifMatch, corps, reponse);
  }
}

function creation(corps: unknown): CreationLotExport {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const dateDebut = texte(corps['dateDebut'], 10, true);
  const dateFin = texte(corps['dateFin'], 10, true);
  const journaux = Array.isArray(corps['journaux'])
    ? corps['journaux'].map((j) => texte(j, 20, true))
    : undefined;
  return {
    dateDebut,
    dateFin,
    ...(journaux?.length ? { journaux } : {}),
    ...(typeof corps['inclureEcrituresRejetees'] === 'boolean'
      ? { inclureEcrituresRejetees: corps['inclureEcrituresRejetees'] }
      : {}),
    format: 'CSV_NORME',
  };
}
