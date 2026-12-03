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
  CreationDefinitionCircuit,
  DefinitionCircuit,
  EtapeCircuit,
  ModificationDefinitionCircuit,
  PageDefinitionCircuit,
  StatutDefinitionCircuit,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { entierQuery, estObjet, texte, uuid, versionLue } from '../../referentiel/http.js';
import { GardeAuthentification } from '../authentification/garde-authentification.js';
import { EntiteDeTravail, PermissionExigee, type ContexteEntite } from '../identite/entite-de-travail.js';
import { CircuitsService } from './circuits.service.js';

/** Circuits de validation (US-090). */
@Controller('api/v1/definitions-circuit')
@UseGuards(GardeAuthentification)
export class CircuitsController {
  constructor(@Inject(CircuitsService) private readonly circuits: CircuitsService) {}

  @Get()
  @PermissionExigee('circuit:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('typeObjet') typeObjet?: string,
    @Query('statut') statut?: string | string[],
    @Query('q') q?: string,
  ): Promise<PageDefinitionCircuit> {
    const statutFiltre = normaliserStatuts(statut);
    return this.circuits.lister(contexte.entiteIds[0]!, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      typeObjet: typeObjet?.trim() || undefined,
      statut: statutFiltre,
      q: q?.trim() || undefined,
    });
  }

  @Post()
  @PermissionExigee('circuit:modifier')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DefinitionCircuit> {
    const circuit = await this.circuits.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/definitions-circuit/${circuit.id}`)
      .header('ETag', `"${circuit.version}"`);
    return circuit;
  }

  @Get(':id')
  @PermissionExigee('circuit:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DefinitionCircuit> {
    const circuit = await this.circuits.lire(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${circuit.version}"`);
    return circuit;
  }

  @Patch(':id')
  @PermissionExigee('circuit:modifier')
  async modifier(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DefinitionCircuit> {
    const circuit = await this.circuits.modifier(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      modification(corps),
    );
    void reponse.status(200).header('ETag', `"${circuit.version}"`);
    return circuit;
  }

  @Post(':id/soumission')
  @PermissionExigee('circuit:modifier')
  async soumettre(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DefinitionCircuit> {
    const circuit = await this.circuits.soumettre(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
    );
    void reponse.status(200).header('ETag', `"${circuit.version}"`);
    return circuit;
  }

  @Post(':id/approbation')
  @PermissionExigee('circuit:valider')
  async approuver(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DefinitionCircuit> {
    const circuit = await this.circuits.approuver(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
    );
    void reponse.status(200).header('ETag', `"${circuit.version}"`);
    return circuit;
  }

  @Post(':id/rejet')
  @PermissionExigee('circuit:valider')
  async rejeter(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<DefinitionCircuit> {
    const motif = estObjet(corps) && corps['motif'] != null ? texte(corps['motif'], 500, false) : undefined;
    const circuit = await this.circuits.rejeter(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      motif || undefined,
    );
    void reponse.status(200).header('ETag', `"${circuit.version}"`);
    return circuit;
  }
}

function normaliserStatuts(brut: string | string[] | undefined): StatutDefinitionCircuit[] | undefined {
  if (brut == null) return undefined;
  const valeurs = (Array.isArray(brut) ? brut : [brut]).flatMap((s) => s.split(','));
  const ok: StatutDefinitionCircuit[] = [];
  for (const v of valeurs) {
    const t = v.trim();
    if (t === 'BROUILLON' || t === 'EN_ATTENTE_APPROBATION' || t === 'EN_VIGUEUR' || t === 'REMPLACEE') {
      ok.push(t);
    }
  }
  return ok.length ? ok : undefined;
}

function creation(corps: unknown): CreationDefinitionCircuit {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  return {
    code: texte(corps['code'], 40, true),
    libelle: texte(corps['libelle'], 150, true),
    typeObjet: texte(corps['typeObjet'], 60, true),
    etapes: lireEtapes(corps['etapes']),
  };
}

function modification(corps: unknown): ModificationDefinitionCircuit {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const patch: ModificationDefinitionCircuit = {};
  if (corps['libelle'] !== undefined) patch.libelle = texte(corps['libelle'], 150, true);
  if (corps['etapes'] !== undefined) patch.etapes = lireEtapes(corps['etapes']);
  return patch;
}

function lireEtapes(brut: unknown): EtapeCircuit[] {
  if (!Array.isArray(brut) || brut.length === 0) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Au moins une étape est requise.');
  }
  return brut.map((item, index) => {
    if (!estObjet(item)) throw new ErreurMetier('REQUETE_INVALIDE', `Étape ${index + 1} invalide.`);
    const affectationBrute = item['affectation'];
    if (!estObjet(affectationBrute)) {
      throw new ErreurMetier('REQUETE_INVALIDE', `Affectation manquante pour l’étape ${index + 1}.`);
    }
    const etape: EtapeCircuit = {
      ordre: typeof item['ordre'] === 'number' ? item['ordre'] : index + 1,
      libelle: texte(item['libelle'], 150, true),
      mode: item['mode'] === 'PARALLELE' ? 'PARALLELE' : 'SEQUENTIEL',
      affectation: {
        type:
          typeof affectationBrute['type'] === 'string'
            ? (affectationBrute['type'] as EtapeCircuit['affectation']['type'])
            : 'PROFIL',
        ...(typeof affectationBrute['profilCode'] === 'string'
          ? { profilCode: affectationBrute['profilCode'] }
          : {}),
        ...(typeof affectationBrute['utilisateurId'] === 'string'
          ? { utilisateurId: affectationBrute['utilisateurId'] }
          : {}),
      },
    };
    if (item['seuilMin'] != null) etape.seuilMin = String(item['seuilMin']);
    if (item['seuilMax'] != null) etape.seuilMax = String(item['seuilMax']);
    return etape;
  });
}
