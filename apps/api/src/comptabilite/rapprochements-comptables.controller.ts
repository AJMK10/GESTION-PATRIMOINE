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
import type { RapprochementComptable, TacheAsynchrone } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { estObjet, texte, uuid, versionLue } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { RapprochementsComptablesService } from './rapprochements-comptables.service.js';

/** Rapprochement comptable (US-059 T1). */
@Controller('api/v1/rapprochements-comptables')
@UseGuards(GardeAuthentification)
export class RapprochementsComptablesController {
  constructor(
    @Inject(RapprochementsComptablesService) private readonly rapprochements: RapprochementsComptablesService,
  ) {}

  @Post()
  @PermissionExigee('rapprochement-comptable:executer')
  async lancer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Query('exerciceId') exerciceId: string,
    @Query('dateArrete') dateArrete: string,
    @Query('campagneInventaireId') campagneInventaireId: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<TacheAsynchrone> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const csv = await lireBalance(requete);
    const { tache, rejouee } = await this.rapprochements.lancer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      uuid(exerciceId, 'exerciceId'),
      texte(dateArrete, 10, true),
      csv,
      cle.trim(),
      contexteTrace(requete),
      campagneInventaireId ? uuid(campagneInventaireId, 'campagneInventaireId') : undefined,
    );
    void reponse.status(202).header('Location', `/api/v1/taches-asynchrones/${tache.id}`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return tache;
  }

  @Get(':id')
  @PermissionExigee('rapprochement-comptable:executer')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<RapprochementComptable> {
    const r = await this.rapprochements.lire(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${r.version ?? 0}"`);
    return r;
  }

  @Put(':id/justifications/:compte')
  @PermissionExigee('rapprochement-comptable:executer')
  async justifier(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Param('compte') compte: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<RapprochementComptable> {
    if (!estObjet(corps) || typeof corps['justification'] !== 'string') {
      throw new ErreurMetier('REQUETE_INVALIDE', 'justification obligatoire.');
    }
    const r = await this.rapprochements.justifier(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      texte(compte, 40, true),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      texte(corps['justification'], 2000, true),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${r.version ?? 0}"`);
    return r;
  }

  @Post(':id/soumission')
  @HttpCode(200)
  @PermissionExigee('rapprochement-comptable:executer')
  async soumettre(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<RapprochementComptable> {
    const r = await this.rapprochements.soumettre(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${r.version ?? 0}"`);
    return r;
  }

  @Post(':id/validation')
  @HttpCode(200)
  @PermissionExigee('rapprochement-comptable:executer')
  async valider(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<RapprochementComptable> {
    const r = await this.rapprochements.valider(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${r.version ?? 0}"`);
    return r;
  }

  @Post(':id/rejet')
  @HttpCode(200)
  @PermissionExigee('rapprochement-comptable:executer')
  async rejeter(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<RapprochementComptable> {
    if (!estObjet(corps) || typeof corps['motif'] !== 'string') {
      throw new ErreurMetier('REQUETE_INVALIDE', 'motif obligatoire.');
    }
    const r = await this.rapprochements.rejeter(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      texte(corps['motif'], 2000, true),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${r.version ?? 0}"`);
    return r;
  }
}

async function lireBalance(requete: FastifyRequest): Promise<string> {
  const type = requete.headers['content-type'] ?? '';
  if (type.includes('application/json')) {
    const corps = requete.body;
    if (estObjet(corps) && typeof corps['csv'] === 'string') return corps['csv'];
    if (estObjet(corps) && Array.isArray(corps['lignes'])) {
      return (corps['lignes'] as { compte?: string; soldeBalance?: string }[])
        .map((l) => `${l.compte};${l.soldeBalance}`)
        .join('\n');
    }
    throw new ErreurMetier('REQUETE_INVALIDE', 'Balance JSON invalide (csv ou lignes).');
  }
  let fichier: Buffer | undefined;
  for await (const partie of requete.parts()) {
    if (partie.type === 'file') fichier = await partie.toBuffer();
  }
  if (!fichier) throw new ErreurMetier('REQUETE_INVALIDE', 'Fichier balance manquant.');
  return fichier.toString('utf8');
}
