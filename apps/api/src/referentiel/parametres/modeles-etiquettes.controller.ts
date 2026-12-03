import { Body, Controller, Get, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { CreationModeleEtiquette, ModeleEtiquette } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { contexteTrace } from '../../socle/audit/journal.service.js';
import { GardeAuthentification } from '../../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../../socle/identite/entite-de-travail.js';
import { estObjet, texte } from '../http.js';
import { ModelesEtiquettesService } from './modeles-etiquettes.service.js';

const SYMBOLOGIES = new Set(['CODE_128', 'QR', 'LES_DEUX']);

/** Modèles d'étiquettes (US-018). */
@Controller('api/v1/parametres/modeles-etiquettes')
@UseGuards(GardeAuthentification)
export class ModelesEtiquettesController {
  constructor(@Inject(ModelesEtiquettesService) private readonly modeles: ModelesEtiquettesService) {}

  @Get()
  @PermissionExigee('masque-code:lire')
  async lister(@EntiteDeTravail(false) contexte: ContexteEntite): Promise<ModeleEtiquette[]> {
    return this.modeles.lister(contexte.entiteIds[0]!);
  }

  @Post()
  @PermissionExigee('modele-etiquette:gerer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ModeleEtiquette> {
    const modele = await this.modeles.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/parametres/modeles-etiquettes/${modele.id}`)
      .header('ETag', `"${modele.version}"`);
    return modele;
  }
}

function creation(corps: unknown): CreationModeleEtiquette {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps de création attendu.');
  if (typeof corps.symbologie !== 'string' || !SYMBOLOGIES.has(corps.symbologie)) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Symbologie invalide.');
  }
  return {
    libelle: texte(corps.libelle, 100, true),
    symbologie: corps.symbologie as CreationModeleEtiquette['symbologie'],
    ...(corps.largeurMm !== undefined ? { largeurMm: Number(corps.largeurMm) } : {}),
    ...(corps.hauteurMm !== undefined ? { hauteurMm: Number(corps.hauteurMm) } : {}),
    ...(corps.champs !== undefined
      ? {
          champs: Array.isArray(corps.champs)
            ? corps.champs.map((c) => String(c))
            : (() => {
                throw new ErreurMetier('REQUETE_INVALIDE', 'champs doit être un tableau.');
              })(),
        }
      : {}),
    ...(corps.parDefaut !== undefined ? { parDefaut: Boolean(corps.parDefaut) } : {}),
  };
}
