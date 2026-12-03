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
  ClotureAnnuelle,
  CreationExercice,
  DemandeReouverture,
  Exercice,
  PageExercice,
  PagePeriode,
  Periode,
  TacheAsynchrone,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import {
  dateIso,
  entierQuery,
  estObjet,
  motif as motifHttp,
  texte,
  uuid,
  versionLue,
} from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { ExercicesService } from './exercices.service.js';

/** Exercices / périodes / réouvertures (US-050, US-058). */
@Controller('api/v1')
@UseGuards(GardeAuthentification)
export class ExercicesController {
  constructor(@Inject(ExercicesService) private readonly exercices: ExercicesService) {}

  @Get('exercices')
  @PermissionExigee('exercice:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('statut') statut?: string,
  ): Promise<PageExercice> {
    return this.exercices.lister(
      contexte.entiteIds[0]!,
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
      statut,
    );
  }

  @Post('exercices')
  @PermissionExigee('exercice:gerer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Exercice> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { exercice, rejouee } = await this.exercices.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/exercices/${exercice.id}`)
      .header('ETag', `"${exercice.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return exercice;
  }

  @Get('exercices/:id')
  @PermissionExigee('exercice:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Exercice> {
    const exercice = await this.exercices.lire(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${exercice.version}"`);
    return exercice;
  }

  @Get('exercices/:id/periodes')
  @PermissionExigee('exercice:lire')
  async periodesExercice(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
  ): Promise<PagePeriode> {
    return this.exercices.listerPeriodesExercice(contexte.entiteIds[0]!, uuid(id, 'id'));
  }

  @Get('periodes')
  @PermissionExigee('exercice:lire')
  async periodes(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('exerciceId') exerciceId?: string,
  ): Promise<PagePeriode> {
    return this.exercices.listerPeriodes(
      contexte.entiteIds[0]!,
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
      exerciceId ? uuid(exerciceId, 'exerciceId') : undefined,
    );
  }

  @Post('periodes/:id/cloture')
  @HttpCode(200)
  @PermissionExigee('periode:cloturer')
  async cloturerPeriode(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Periode> {
    const periode = await this.exercices.cloturerPeriode(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${periode.version}"`);
    return periode;
  }

  @Post('periodes/:id/reouvertures')
  @PermissionExigee('reouverture:creer')
  async demanderReouverturePeriode(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DemandeReouverture> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { demande, rejouee } = await this.exercices.demanderReouverturePeriode(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      requete.acteur!.utilisateurId,
      motifHttp(corps && typeof corps === 'object' ? (corps as Record<string, unknown>)['motif'] : undefined),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/reouvertures/${demande.id}`)
      .header('ETag', `"${demande.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return demande;
  }

  @Get('reouvertures/:id')
  @PermissionExigee('exercice:lire')
  async lireReouverture(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DemandeReouverture> {
    const demande = await this.exercices.lireReouverture(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${demande.version}"`);
    return demande;
  }

  @Post('reouvertures/:id/validation')
  @HttpCode(200)
  @PermissionExigee('reouverture:valider')
  async validerReouverture(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DemandeReouverture> {
    const demande = await this.exercices.validerReouverture(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${demande.version}"`);
    return demande;
  }

  @Post('reouvertures/:id/rejet')
  @HttpCode(200)
  @PermissionExigee('reouverture:valider')
  async rejeterReouverture(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DemandeReouverture> {
    const demande = await this.exercices.rejeterReouverture(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      motifHttp(corps && typeof corps === 'object' ? (corps as Record<string, unknown>)['motif'] : undefined),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${demande.version}"`);
    return demande;
  }

  @Post('exercices/:id/cloture')
  @PermissionExigee('cloture-exercice:creer')
  async demanderClotureAnnuelle(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<TacheAsynchrone> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { tache, rejouee } = await this.exercices.demanderClotureAnnuelle(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse.status(202).header('Location', `/api/v1/taches-asynchrones/${tache.id}`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return tache;
  }

  @Get('clotures-annuelles/:id')
  @PermissionExigee('exercice:lire')
  async lireClotureAnnuelle(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ClotureAnnuelle> {
    const cloture = await this.exercices.lireClotureAnnuelle(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${cloture.version}"`);
    return cloture;
  }

  @Post('clotures-annuelles/:id/validation')
  @PermissionExigee('cloture-exercice:valider')
  async validerClotureAnnuelle(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<TacheAsynchrone> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { tache, rejouee } = await this.exercices.validerClotureAnnuelle(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse.status(202).header('Location', `/api/v1/taches-asynchrones/${tache.id}`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return tache;
  }

  @Post('clotures-annuelles/:id/rejet')
  @HttpCode(200)
  @PermissionExigee('cloture-exercice:valider')
  async rejeterClotureAnnuelle(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ClotureAnnuelle> {
    const cloture = await this.exercices.rejeterClotureAnnuelle(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      motifHttp(corps && typeof corps === 'object' ? (corps as Record<string, unknown>)['motif'] : undefined),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${cloture.version}"`);
    return cloture;
  }
}

function creation(corps: unknown): CreationExercice {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  return {
    code: texte(corps['code'], 10, true),
    dateDebut: dateIso(corps['dateDebut']),
    dateFin: dateIso(corps['dateFin']),
  };
}
