import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { SchemaComptable } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { dateIso, estObjet, motif, parmi, texte, uuid, versionLue } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import {
  type DetailSchema,
  EVENEMENTS_COMPTABLES,
  type LigneRegleSaisie,
  type RegleSaisie,
  SchemasComptablesService,
  SOURCES_MONTANT,
  VARIABLES_COMPTE,
} from './schemas-comptables.service.js';

function regleSaisie(corps: unknown): RegleSaisie {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const sansEcriture = corps['sansEcriture'] === true;
  const lignesBrutes = Array.isArray(corps['lignes']) ? corps['lignes'] : [];
  if (lignesBrutes.length > 12) throw new ErreurMetier('REQUETE_INVALIDE', 'Au plus 12 lignes par règle.');
  const lignes: LigneRegleSaisie[] = lignesBrutes.map((l: unknown) => {
    if (!estObjet(l)) throw new ErreurMetier('REQUETE_INVALIDE', 'Ligne de règle invalide.');
    const variable = l['variableCompte']
      ? parmi(l['variableCompte'], 'variableCompte', VARIABLES_COMPTE)
      : null;
    const fixe = l['compteFixe'] ? texte(l['compteFixe'], 20, true).toUpperCase() : null;
    if ((variable == null) === (fixe == null)) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'Chaque ligne porte soit un compte fixe, soit un compte variable.',
      );
    }
    if (fixe && !/^[0-9A-Z]{1,20}$/.test(fixe)) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        `Compte « ${fixe} » invalide (chiffres et lettres majuscules).`,
      );
    }
    return {
      sens: parmi(l['sens'], 'sens', ['DEBIT', 'CREDIT'] as const),
      variableCompte: variable,
      compteFixe: fixe,
      montantSource: parmi(l['montantSource'], 'montantSource', SOURCES_MONTANT),
      codeTiers: l['codeTiers']
        ? parmi(l['codeTiers'], 'codeTiers', ['FOURNISSEUR', 'ACQUEREUR', 'AUCUN'] as const)
        : 'AUCUN',
      gabaritLibelle: texte(l['gabaritLibelle'] ?? '{{libelle}}', 200, true),
    };
  });
  return {
    evenement: parmi(corps['evenement'], 'evenement', EVENEMENTS_COMPTABLES),
    categorieId: corps['categorieId'] ? uuid(corps['categorieId'], 'categorieId') : null,
    sansEcriture,
    lignes: sansEcriture ? [] : lignes,
  };
}

/** Schémas comptables (US-056) : lecture, versions, règles, soumission et validation par le DAF. */
@Controller('api/v1/schemas-comptables')
@UseGuards(GardeAuthentification)
export class SchemasComptablesController {
  constructor(@Inject(SchemasComptablesService) private readonly schemas: SchemasComptablesService) {}

  @Get()
  @PermissionExigee('schema-comptable:lire')
  async lister(@EntiteDeTravail(false) contexte: ContexteEntite): Promise<SchemaComptable[]> {
    return this.schemas.lister(contexte.entiteIds[0]!);
  }

  @Get('versions')
  @PermissionExigee('schema-comptable:lire')
  async versions(@EntiteDeTravail(false) contexte: ContexteEntite) {
    return this.schemas.versions(contexte.entiteIds[0]!);
  }

  @Get(':id')
  @PermissionExigee('schema-comptable:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<SchemaComptable> {
    const schema = await this.schemas.lire(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${schema.version}"`);
    return schema;
  }

  @Get(':id/detail')
  @PermissionExigee('schema-comptable:lire')
  async detail(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DetailSchema> {
    const d = await this.schemas.detail(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${d.version}"`);
    return d;
  }

  @Post(':id/versions')
  @PermissionExigee('schema-comptable:modifier')
  async nouvelleVersion(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DetailSchema> {
    const dateEffet = dateIso(estObjet(corps) ? corps['dateEffet'] : undefined);
    const d = await this.schemas.nouvelleVersion(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      dateEffet,
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.status(201).header('ETag', `"${d.version}"`);
    return d;
  }

  @Put(':id/regles')
  @PermissionExigee('schema-comptable:modifier')
  async enregistrerRegle(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DetailSchema> {
    const d = await this.schemas.enregistrerRegle(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      regleSaisie(corps),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${d.version}"`);
    return d;
  }

  @Delete(':id/regles/:regleId')
  @PermissionExigee('schema-comptable:modifier')
  async supprimerRegle(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Param('regleId') regleId: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DetailSchema> {
    const d = await this.schemas.supprimerRegle(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      uuid(regleId, 'regleId'),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${d.version}"`);
    return d;
  }

  @Post(':id/soumission')
  @HttpCode(200)
  @PermissionExigee('schema-comptable:modifier')
  async soumettre(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
  ): Promise<DetailSchema> {
    return this.schemas.soumettre(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
  }

  @Post(':id/validation')
  @HttpCode(200)
  @PermissionExigee('parametre-comptable:valider')
  async valider(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
  ): Promise<DetailSchema> {
    return this.schemas.decider(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      'VALIDER',
      null,
      contexteTrace(requete),
    );
  }

  @Post(':id/rejet')
  @HttpCode(200)
  @PermissionExigee('parametre-comptable:valider')
  async rejeter(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
  ): Promise<DetailSchema> {
    return this.schemas.decider(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      'REJETER',
      motif(estObjet(corps) ? corps['motif'] : undefined),
      contexteTrace(requete),
    );
  }
}
