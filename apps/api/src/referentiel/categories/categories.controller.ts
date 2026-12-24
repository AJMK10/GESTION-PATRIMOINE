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
  Categorie,
  CreationCategorie,
  Desactivation,
  ModificationCategorie,
  PageCategorie,
  ParametresComptablesCategorie,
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
import { dateIso, entierQuery, estObjet, motif, texte, uuid, versionLue } from '../http.js';
import { CategoriesService } from './categories.service.js';

const NIVEAUX = new Set(['FAMILLE', 'SOUS_FAMILLE', 'CATEGORIE']);
const TYPES_BIEN = new Set(['IMMOBILIER', 'MOBILIER', 'VEHICULE', 'INFORMATIQUE', 'TECHNIQUE', 'INCORPOREL']);
const NATURES = new Set(['IMMOBILISATION', 'FAIBLE_VALEUR', 'CONSOMMABLE']);
const METHODES = new Set(['LINEAIRE', 'DEGRESSIF', 'UNITES_OEUVRE', 'NON_AMORTISSABLE']);
const MONTANT = /^-?\d{1,16}(\.\d{1,2})?$/;

/** Nomenclature famille / sous-famille / catégorie (US-012). */
@Controller('api/v1/referentiels/categories')
@UseGuards(GardeAuthentification)
export class CategoriesController {
  constructor(@Inject(CategoriesService) private readonly categories: CategoriesService) {}

  @Get()
  @PermissionExigee('categorie:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('q') q?: string,
    @Query('statut') statut?: string,
    @Query('parentId') parentId?: string,
    @Query('niveau') niveau?: string,
    @Query('utilisable') utilisable?: string,
  ): Promise<PageCategorie> {
    return this.categories.lister(contexte.entiteIds[0]!, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      ...(q ? { q } : {}),
      ...(statut ? { statut } : {}),
      ...(parentId ? { parentId } : {}),
      ...(niveau ? { niveau } : {}),
      ...(utilisable === 'true' ? { utilisable: true } : utilisable === 'false' ? { utilisable: false } : {}),
    });
  }

  @Get(':id')
  @PermissionExigee('categorie:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Categorie> {
    const categorie = await this.categories.lire(contexte.entiteIds[0]!, id);
    void reponse.header('ETag', `"${categorie.version}"`);
    return categorie;
  }

  @Post()
  @PermissionExigee('categorie:gerer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Categorie> {
    const categorie = await this.categories.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/referentiels/categories/${categorie.id}`)
      .header('ETag', `"${categorie.version}"`);
    return categorie;
  }

  @Patch(':id')
  @PermissionExigee('categorie:gerer')
  async modifier(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Categorie> {
    const categorie = await this.categories.modifier(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      modification(corps),
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${categorie.version}"`);
    return categorie;
  }

  @Post(':id/desactivation')
  @PermissionExigee('categorie:gerer')
  async desactiver(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Categorie> {
    const demande = desactivation(corps);
    const categorie = await this.categories.desactiver(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      demande.motif,
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${categorie.version}"`);
    return categorie;
  }

  @Post(':id/parametres-comptables')
  @PermissionExigee('categorie:gerer')
  async soumettre(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Categorie> {
    const categorie = await this.categories.soumettreParametres(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      parametres(corps),
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${categorie.version}"`);
    return categorie;
  }

  @Post(':id/parametres-comptables/validation')
  @PermissionExigee('parametre-comptable:valider')
  async valider(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Categorie> {
    const commentaire =
      estObjet(corps) && corps.commentaire !== undefined ? texte(corps.commentaire, 2000, false) : null;
    const categorie = await this.categories.validerParametres(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      commentaire,
      contexteTrace(requete),
    );
    void reponse.status(200).header('ETag', `"${categorie.version}"`);
    return categorie;
  }
}

function creation(corps: unknown): CreationCategorie {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de création attendu.');
  const niveau = corps.niveau;
  if (typeof niveau !== 'string' || !NIVEAUX.has(niveau)) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Niveau de catégorie invalide.');
  }
  return {
    code: texte(corps.code, 10, true),
    libelle: texte(corps.libelle, 150, true),
    niveau: niveau as CreationCategorie['niveau'],
    ...(corps.parentId !== undefined ? { parentId: uuid(corps.parentId, 'parentId') } : {}),
    ...(corps.typeBien !== undefined
      ? {
          typeBien: (TYPES_BIEN.has(String(corps.typeBien))
            ? corps.typeBien
            : (() => {
                throw new ErreurMetier('REQUETE_INVALIDE', 'typeBien invalide.');
              })()) as CreationCategorie['typeBien'],
        }
      : {}),
    ...(corps.natureParDefaut !== undefined
      ? {
          natureParDefaut: (NATURES.has(String(corps.natureParDefaut))
            ? corps.natureParDefaut
            : (() => {
                throw new ErreurMetier('REQUETE_INVALIDE', 'natureParDefaut invalide.');
              })()) as CreationCategorie['natureParDefaut'],
        }
      : {}),
    ...(corps.gestion !== undefined ? { gestion: corps.gestion as CreationCategorie['gestion'] } : {}),
    ...(corps.unite !== undefined ? { unite: texte(corps.unite, 40, true) } : {}),
    ...(corps.typeEtiquette !== undefined
      ? { typeEtiquette: corps.typeEtiquette as CreationCategorie['typeEtiquette'] }
      : {}),
  };
}

function modification(corps: unknown): ModificationCategorie {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de modification attendu.');
  return {
    ...(corps.libelle !== undefined ? { libelle: texte(corps.libelle, 150, true) } : {}),
    ...(corps.typeEtiquette !== undefined
      ? { typeEtiquette: corps.typeEtiquette as ModificationCategorie['typeEtiquette'] }
      : {}),
    ...(corps.unite !== undefined ? { unite: texte(corps.unite, 40, true) } : {}),
    ...(corps.codeNomenclatureMatieres !== undefined
      ? { codeNomenclatureMatieres: texte(corps.codeNomenclatureMatieres, 30, false) }
      : {}),
  };
}

function desactivation(corps: unknown): Desactivation {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de désactivation attendu.');
  return { dateEffet: dateIso(corps.dateEffet), motif: motif(corps.motif) };
}

function parametres(corps: unknown): ParametresComptablesCategorie {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Paramètres comptables attendus.');
  if (typeof corps.seuilImmobilisation !== 'string' || !MONTANT.test(corps.seuilImmobilisation)) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'seuilImmobilisation invalide (montant décimal en chaîne).');
  }
  if (corps.devise !== undefined && typeof corps.devise !== 'string') {
    throw new ErreurMetier('REQUETE_INVALIDE', 'devise invalide.');
  }
  if (
    !estObjet(corps.planComptable) ||
    typeof corps.planComptable.methode !== 'string' ||
    !METHODES.has(corps.planComptable.methode)
  ) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'planComptable.methode invalide.');
  }
  const planComptable: ParametresComptablesCategorie['planComptable'] = {
    methode: corps.planComptable.methode as ParametresComptablesCategorie['planComptable']['methode'],
    ...(corps.planComptable.dureeMois !== undefined
      ? { dureeMois: Number(corps.planComptable.dureeMois) }
      : {}),
  };
  let planFiscal: ParametresComptablesCategorie['planFiscal'];
  if (corps.planFiscal !== undefined) {
    if (
      !estObjet(corps.planFiscal) ||
      typeof corps.planFiscal.methode !== 'string' ||
      !METHODES.has(corps.planFiscal.methode)
    ) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'planFiscal.methode invalide.');
    }
    planFiscal = {
      methode: corps.planFiscal.methode as NonNullable<
        ParametresComptablesCategorie['planFiscal']
      >['methode'],
      ...(corps.planFiscal.dureeMois !== undefined ? { dureeMois: Number(corps.planFiscal.dureeMois) } : {}),
    };
  }
  return {
    seuilImmobilisation: corps.seuilImmobilisation,
    devise:
      typeof corps.devise === 'string' ? (corps.devise as ParametresComptablesCategorie['devise']) : 'XOF',
    ...(corps.compteImmobilisation !== undefined
      ? { compteImmobilisation: texte(corps.compteImmobilisation, 20, true) }
      : {}),
    ...(corps.compteAmortissement !== undefined
      ? { compteAmortissement: texte(corps.compteAmortissement, 20, true) }
      : {}),
    ...(corps.compteDotation !== undefined ? { compteDotation: texte(corps.compteDotation, 20, true) } : {}),
    ...(corps.compteDepreciation !== undefined
      ? { compteDepreciation: texte(corps.compteDepreciation, 20, true) }
      : {}),
    ...(corps.tvaRecuperable !== undefined ? { tvaRecuperable: corps.tvaRecuperable === true } : {}),
    planComptable,
    ...(planFiscal ? { planFiscal } : {}),
    // Unités d'œuvre (V084) : unité (KM, HEURE…) et total attendu sur la vie d'un bien.
    ...(typeof corps.uniteOeuvre === 'string' && corps.uniteOeuvre.trim()
      ? { uniteOeuvre: corps.uniteOeuvre.trim().toUpperCase() }
      : {}),
    ...(corps.unitesTotales !== undefined && corps.unitesTotales !== null && corps.unitesTotales !== ''
      ? { unitesTotales: String(corps.unitesTotales).replace(/\s/g, '').replace(',', '.') }
      : {}),
    ...(corps.dateEffet !== undefined ? { dateEffet: dateIso(corps.dateEffet) } : {}),
  };
}
