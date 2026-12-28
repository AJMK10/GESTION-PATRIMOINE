import { Body, Controller, Get, Headers, Inject, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import type { BienAjoute, DemandeAjoutSimple, EtatDemarrage, Localisation, Parcours } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { dateIso, estObjet, montant, texte, uuid } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { AjoutSimpleService } from './ajout-simple.service.js';
import { DemarrageService } from './demarrage.service.js';

/** Parcours simplifié d'un nouvel espace. */
@Controller('api/v1')
@UseGuards(GardeAuthentification)
export class DemarrageController {
  constructor(
    @Inject(DemarrageService) private readonly demarrage: DemarrageService,
    @Inject(AjoutSimpleService) private readonly ajoutSimple: AjoutSimpleService,
  ) {}

  @Get('demarrage')
  @PermissionExigee('structure:lire')
  async etat(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
  ): Promise<EtatDemarrage> {
    return this.demarrage.etat(contexte.entiteIds[0]!, requete.acteur!.utilisateurId);
  }

  @Get('demarrage/parcours')
  @PermissionExigee('bien:lire')
  async parcours(@EntiteDeTravail(false) contexte: ContexteEntite): Promise<Parcours> {
    return this.demarrage.parcours(contexte.entiteIds[0]!);
  }

  @Put('demarrage/validation')
  @PermissionExigee('parametre-entite:modifier')
  async reglerValidation(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<EtatDemarrage> {
    if (!estObjet(corps) || typeof corps['simple'] !== 'boolean') {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Indiquez le mode de validation choisi.');
    }
    return this.demarrage.reglerValidation(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      corps['simple'],
      contexteTrace(requete),
    );
  }

  @Post('demarrage/lieux')
  @PermissionExigee('localisation:gerer')
  async ajouterLieu(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<Localisation> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    return this.demarrage.ajouterLieu(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      texte(corps['libelle'], 150, true),
      contexteTrace(requete),
    );
  }

  @Post('biens/ajout-simple')
  @PermissionExigee('piece-entree:creer')
  async ajouterBien(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<BienAjoute> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { bien, rejouee } = await this.ajoutSimple.ajouter(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      demandeAjout(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse.status(201).header('Location', `/api/v1/biens/${bien.id}`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return bien;
  }
}

export function demandeAjout(corps: unknown): DemandeAjoutSimple {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const demande: DemandeAjoutSimple = {
    libelle: texte(corps['libelle'], 150, true),
    categorieId: uuid(corps['categorieId'], 'categorieId'),
    localisationId: uuid(corps['localisationId'], 'localisationId'),
    date: dateIso(corps['date']),
  };
  if (corps['valeur'] !== undefined && corps['valeur'] !== null) {
    const valeur = montant(corps['valeur'], 'valeur');
    if (Number(valeur) <= 0) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'La valeur doit être supérieure à zéro.');
    }
    demande.valeur = valeur;
  }
  if (typeof corps['codeBien'] === 'string' && corps['codeBien'].trim()) {
    demande.codeBien = texte(corps['codeBien'], 60, true);
  }
  return demande;
}
