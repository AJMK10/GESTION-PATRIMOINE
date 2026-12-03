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
  CreationStructure,
  DeplacementStructure,
  Desactivation,
  ModificationStructure,
  PageStructure,
  Structure,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { contexteTrace } from '../../socle/audit/journal.service.js';
import { GardeAuthentification } from '../../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../../socle/identite/entite-de-travail.js';
import { StructuresService } from './structures.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Organisation — arborescence des structures (US-010). */
@Controller('api/v1/referentiels/structures')
@UseGuards(GardeAuthentification)
export class StructuresController {
  constructor(@Inject(StructuresService) private readonly structures: StructuresService) {}

  @Get()
  @PermissionExigee('structure:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('q') q?: string,
    @Query('statut') statut?: string,
    @Query('parentId') parentId?: string,
    @Query('niveau') niveau?: string,
    @Query('dateValidite') dateValidite?: string,
  ): Promise<PageStructure> {
    return this.structures.lister(contexte.entiteIds[0]!, {
      page: entier(page, 1, 1),
      taille: entier(taille, 50, 1, 200),
      ...(q ? { q } : {}),
      ...(statut ? { statut } : {}),
      ...(parentId ? { parentId } : {}),
      ...(niveau ? { niveau } : {}),
      ...(dateValidite ? { dateValidite } : {}),
    });
  }

  @Get(':id')
  @PermissionExigee('structure:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Structure> {
    const structure = await this.structures.lire(contexte.entiteIds[0]!, id);
    void reponse.header('ETag', `"${structure.version}"`);
    return structure;
  }

  @Post()
  @PermissionExigee('structure:gerer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Structure> {
    const structure = await this.structures.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/referentiels/structures/${structure.id}`)
      .header('ETag', `"${structure.version}"`);
    return structure;
  }

  @Patch(':id')
  @PermissionExigee('structure:gerer')
  async modifier(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Structure> {
    const structure = await this.structures.modifier(
      contexte.entiteIds[0]!,
      id,
      version(ifMatch),
      requete.acteur!.utilisateurId,
      modification(corps),
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${structure.version}"`);
    return structure;
  }

  @Post(':id/desactivation')
  @PermissionExigee('structure:gerer')
  async desactiver(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Structure> {
    const demande = desactivation(corps);
    const structure = await this.structures.desactiver(
      contexte.entiteIds[0]!,
      id,
      version(ifMatch),
      requete.acteur!.utilisateurId,
      demande.dateEffet,
      demande.motif,
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${structure.version}"`);
    return structure;
  }

  @Post(':id/deplacement')
  @PermissionExigee('structure:gerer')
  async deplacer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Structure> {
    const demande = deplacement(corps);
    const structure = await this.structures.deplacer(
      contexte.entiteIds[0]!,
      id,
      version(ifMatch),
      requete.acteur!.utilisateurId,
      demande.nouveauParentId,
      demande.dateEffet,
      demande.motif,
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${structure.version}"`);
    return structure;
  }
}

function version(ifMatch: string | undefined): number {
  if (!ifMatch)
    throw new ErreurMetier('REQUETE_INVALIDE', 'L’en-tête If-Match (version lue) est obligatoire.');
  const texte = ifMatch.replaceAll('"', '').trim();
  if (!/^\d+$/.test(texte))
    throw new ErreurMetier('REQUETE_INVALIDE', 'If-Match doit contenir le numéro de version.');
  return Number(texte);
}

function entier(valeur: string, defaut: number, mini: number, maxi = Number.MAX_SAFE_INTEGER): number {
  const n = Number(valeur);
  if (!Number.isInteger(n) || n < mini || n > maxi) return defaut;
  return n;
}

function creation(corps: unknown): CreationStructure {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de création attendu.');
  const code = texte(corps.code, 20, true);
  const libelle = texte(corps.libelle, 150, true);
  const niveau = corps.niveau;
  if (niveau !== 'DIRECTION' && niveau !== 'SERVICE' && niveau !== 'SOUS_SERVICE') {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Niveau de structure invalide.');
  }
  const parentId = uuid(corps.parentId, 'parentId');
  return {
    code,
    libelle,
    niveau,
    parentId,
    ...(corps.responsableAgentId !== undefined
      ? { responsableAgentId: uuid(corps.responsableAgentId, 'responsableAgentId') }
      : {}),
    ...(corps.centreCout !== undefined ? { centreCout: texte(corps.centreCout, 40, false) } : {}),
    ...(corps.programmeBudgetaire !== undefined
      ? { programmeBudgetaire: texte(corps.programmeBudgetaire, 40, false) }
      : {}),
    ...(corps.adresse !== undefined ? { adresse: texte(corps.adresse, 300, false) } : {}),
    ...(corps.dateDebutValidite !== undefined ? { dateDebutValidite: date(corps.dateDebutValidite) } : {}),
  };
}

function modification(corps: unknown): ModificationStructure {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de modification attendu.');
  return {
    ...(corps.libelle !== undefined ? { libelle: texte(corps.libelle, 150, true) } : {}),
    ...(corps.responsableAgentId !== undefined
      ? {
          responsableAgentId:
            corps.responsableAgentId === null ? null : uuid(corps.responsableAgentId, 'responsableAgentId'),
        }
      : {}),
    ...(corps.centreCout !== undefined ? { centreCout: texte(corps.centreCout, 40, false) } : {}),
    ...(corps.programmeBudgetaire !== undefined
      ? { programmeBudgetaire: texte(corps.programmeBudgetaire, 40, false) }
      : {}),
    ...(corps.adresse !== undefined ? { adresse: texte(corps.adresse, 300, false) } : {}),
  };
}

function desactivation(corps: unknown): Desactivation {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de désactivation attendu.');
  return { dateEffet: date(corps.dateEffet), motif: motif(corps.motif) };
}

function deplacement(corps: unknown): DeplacementStructure {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de déplacement attendu.');
  return {
    nouveauParentId: uuid(corps.nouveauParentId, 'nouveauParentId'),
    dateEffet: date(corps.dateEffet),
    motif: motif(corps.motif),
  };
}

function estObjet(valeur: unknown): valeur is Record<string, unknown> {
  return typeof valeur === 'object' && valeur !== null && !Array.isArray(valeur);
}

function texte(valeur: unknown, max: number, obligatoire: boolean): string {
  if (typeof valeur !== 'string' || (obligatoire && !valeur.trim())) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Champ texte obligatoire manquant.');
  }
  const t = valeur.trim();
  if (t.length > max) throw new ErreurMetier('REQUETE_INVALIDE', `Texte trop long (maximum ${max}).`);
  return t;
}

function uuid(valeur: unknown, champ: string): string {
  if (typeof valeur !== 'string' || !UUID.test(valeur)) {
    throw new ErreurMetier('REQUETE_INVALIDE', `Identifiant « ${champ} » invalide.`);
  }
  return valeur;
}

function date(valeur: unknown): string {
  if (typeof valeur !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valeur)) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Date attendue au format AAAA-MM-JJ.');
  }
  return valeur;
}

function motif(valeur: unknown): string {
  const t = texte(valeur, 500, true);
  if (t.length < 3)
    throw new ErreurMetier('REQUETE_INVALIDE', 'Le motif doit contenir au moins 3 caractères.');
  return t;
}
