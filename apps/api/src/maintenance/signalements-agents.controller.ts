import { randomBytes } from 'node:crypto';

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
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { entierQuery, estObjet, parmi, texte, uuid, versionLue } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { pdfAfficheSignalement } from './affiche-signalement-pdf.js';
import {
  type CibleSignalement,
  type EnvoiSignalement,
  NATURES_SIGNALEMENT,
  type PageSignalementsAgents,
  type PhotoSignalement,
  type ReglageSignalement,
  type SignalementAgent,
  SignalementsAgentsService,
  STATUTS_SUGGESTION,
  type SuiviSignalement,
} from './signalements-agents.service.js';

const URGENCES = ['NORMALE', 'HAUTE'] as const;

function jetonValide(jeton: string): string {
  const j = jeton.trim().toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(j)) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Étiquette inconnue.');
  return j;
}

/**
 * Signalement sans compte (routes publiques, débit limité par adresse IP) : lecture de la cible d'un
 * QR, envoi d'un signalement avec photo, suivi par le déclarant à partir de ses codes de suivi.
 */
@Controller('api/v1/public/signalements')
export class SignalementsPublicsController {
  constructor(@Inject(SignalementsAgentsService) private readonly service: SignalementsAgentsService) {}

  @Get('cibles/:jeton')
  async cible(@Param('jeton') jeton: string): Promise<CibleSignalement> {
    return this.service.cible(jetonValide(jeton));
  }

  @Post()
  async signaler(
    @Req() requete: FastifyRequest,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<{ numero: string; suivi: string; photoEnregistree: boolean }> {
    const champs: Record<string, string> = {};
    let photo: PhotoSignalement | null = null;
    if (!requete.isMultipart()) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Envoi attendu au format multipart/form-data.');
    }
    for await (const partie of requete.parts()) {
      if (partie.type === 'file') {
        const fichier = await partie.toBuffer();
        if (fichier.length > 0) {
          photo = { fichier, typeMime: partie.mimetype, nomFichier: partie.filename || 'photo.jpg' };
        }
      } else {
        champs[partie.fieldname] = String(partie.value ?? '').trim();
      }
    }
    // Champ piège invisible pour les personnes : seul un robot le remplit. On répond comme d'habitude
    // sans rien enregistrer.
    if (champs['site']) {
      void reponse.status(201);
      return { numero: 'SIG-ENREGISTRE', suivi: randomBytes(16).toString('hex'), photoEnregistree: false };
    }
    const nature = parmi(champs['nature'], 'nature', NATURES_SIGNALEMENT);
    const description = texte(champs['description'], 2000, true);
    if (description.length < 3) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Décrivez le problème en quelques mots.');
    }
    const envoi: EnvoiSignalement = {
      nature,
      description,
      urgence: champs['urgence'] ? parmi(champs['urgence'], 'urgence', URGENCES) : 'NORMALE',
      ...(champs['nom'] ? { nom: texte(champs['nom'], 120, false) } : {}),
      ...(champs['contact'] ? { contact: texte(champs['contact'], 160, false) } : {}),
    };
    const r = await this.service.signaler(
      jetonValide(champs['jeton'] ?? ''),
      envoi,
      photo,
      contexteTrace(requete),
    );
    void reponse.status(201);
    return r;
  }

  /** POST pour garder les codes de suivi hors des journaux d'accès. */
  @Post('suivi')
  @HttpCode(200)
  async suivi(@Body() corps: unknown): Promise<SuiviSignalement[]> {
    if (!estObjet(corps) || !Array.isArray(corps['codes'])) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Liste des codes de suivi attendue.');
    }
    return this.service.suivi(corps['codes'].filter((c): c is string => typeof c === 'string'));
  }
}

/** Côté organisation : signalements et boîte à suggestions, réglage et affiche du service. */
@Controller('api/v1/signalements-agents')
@UseGuards(GardeAuthentification)
export class SignalementsAgentsController {
  constructor(@Inject(SignalementsAgentsService) private readonly service: SignalementsAgentsService) {}

  @Get()
  @PermissionExigee('signalement-agent:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('type') type?: string,
    @Query('statut') statut?: string,
  ): Promise<PageSignalementsAgents> {
    return this.service.lister(
      contexte.entiteIds[0]!,
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
      {
        ...(type ? { type: parmi(type, 'type', ['PROBLEMES', 'SUGGESTIONS'] as const) } : {}),
        ...(statut ? { statut: parmi(statut, 'statut', STATUTS_SUGGESTION) } : {}),
      },
    );
  }

  @Post(':id/statut')
  @HttpCode(200)
  @PermissionExigee('signalement-agent:traiter')
  async statut(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
  ): Promise<SignalementAgent> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps invalide.');
    return this.service.changerStatut(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      parmi(corps['statut'], 'statut', STATUTS_SUGGESTION),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
  }

  @Get('reglage')
  @PermissionExigee('signalement-agent:lire')
  async reglage(@EntiteDeTravail(false) contexte: ContexteEntite): Promise<ReglageSignalement> {
    return this.service.reglage(contexte.entiteIds[0]!);
  }

  @Put('reglage')
  @PermissionExigee('signalement-agent:traiter')
  async regler(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<ReglageSignalement> {
    if (!estObjet(corps) || typeof corps['actif'] !== 'boolean') {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Indiquez si le signalement sans compte est actif.');
    }
    return this.service.regler(
      contexte.entiteIds[0]!,
      corps['actif'],
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
  }

  @Get('affiche')
  @PermissionExigee('signalement-agent:lire')
  async affiche(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Buffer> {
    const r = await this.service.reglage(contexte.entiteIds[0]!);
    const pdf = await pdfAfficheSignalement(r.organisation, r.lienAffiche);
    void reponse
      .header('content-type', 'application/pdf')
      .header('content-disposition', 'attachment; filename="affiche-signalement.pdf"');
    return pdf;
  }
}
