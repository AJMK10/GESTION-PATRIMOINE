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
  DemandeAffectation,
  DemandeRestitution,
  DemandeSignature,
  DemandeTransfert,
  PageAffectation,
  PieceMouvement,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { dateIso, entierQuery, estObjet, motif, texte, uuid, versionLue } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { DocumentsService } from '../socle/documents/documents.service.js';
import { PiecesMouvementService } from './pieces-mouvement.service.js';

/** Mouvements — PV prise en charge (US-040) + transfert local (US-041 T1). */
@Controller('api/v1')
@UseGuards(GardeAuthentification)
export class PiecesMouvementController {
  constructor(
    @Inject(PiecesMouvementService) private readonly pieces: PiecesMouvementService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
  ) {}

  @Get('biens/:id/affectations')
  @PermissionExigee('bien:lire')
  async listerAffectations(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
  ): Promise<PageAffectation> {
    return this.pieces.listerAffectationsBien(
      contexte.entiteIds[0]!,
      id,
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
    );
  }

  @Get('biens/:id/piece-mouvement-courante')
  @PermissionExigee('bien:lire')
  async lirePieceCourante(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceMouvement | Record<string, never>> {
    const piece = await this.pieces.lirePieceEngagement(contexte.entiteIds[0]!, uuid(id, 'id'));
    if (!piece) {
      void reponse.status(204);
      return {};
    }
    void reponse.header('ETag', `"${piece.version}"`);
    return piece;
  }

  @Post('biens/:id/affectations')
  @PermissionExigee('piece-mouvement:creer')
  async affecter(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceMouvement> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { piece, rejouee } = await this.pieces.affecterBien(
      contexte.entiteIds[0]!,
      id,
      requete.acteur!.utilisateurId,
      demandeAffectation(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/pieces-mouvement/${piece.id}`)
      .header('ETag', `"${piece.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return piece;
  }

  @Post('biens/:id/restitutions')
  @PermissionExigee('piece-mouvement:creer')
  async restituer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceMouvement> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { piece, rejouee } = await this.pieces.restituerBien(
      contexte.entiteIds[0]!,
      id,
      requete.acteur!.utilisateurId,
      demandeRestitution(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/pieces-mouvement/${piece.id}`)
      .header('ETag', `"${piece.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return piece;
  }

  @Post('biens/:id/transferts')
  @PermissionExigee('piece-mouvement:creer')
  async transferer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceMouvement> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { piece, rejouee } = await this.pieces.transfererBien(
      contexte.entiteIds[0]!,
      id,
      requete.acteur!.utilisateurId,
      demandeTransfert(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/pieces-mouvement/${piece.id}`)
      .header('ETag', `"${piece.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return piece;
  }

  @Get('pieces-mouvement/:id')
  @PermissionExigee('piece-mouvement:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceMouvement> {
    const piece = await this.pieces.lire(contexte.entiteIds[0]!, id);
    void reponse.header('ETag', `"${piece.version}"`);
    return piece;
  }

  @Post('pieces-mouvement/:id/soumission')
  @HttpCode(200)
  @PermissionExigee('piece-mouvement:creer')
  async soumettre(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceMouvement> {
    const piece = await this.pieces.soumettre(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${piece.version}"`);
    return piece;
  }

  @Post('pieces-mouvement/:id/validation')
  @HttpCode(200)
  @PermissionExigee('piece-mouvement:valider')
  async valider(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceMouvement> {
    const piece = await this.pieces.valider(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${piece.version}"`);
    return piece;
  }

  @Post('biens/:id/reception-transfert')
  @HttpCode(200)
  @PermissionExigee('piece-mouvement:valider')
  async receptionnerBien(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') bienId: string,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<PieceMouvement> {
    const entiteId = contexte.entiteIds[0]!;
    const piece = await this.pieces.bordereauEnTransit(entiteId, uuid(bienId, 'id'));
    const date =
      corps && typeof corps === 'object' && (corps as Record<string, unknown>)['dateReception'] != null
        ? dateIso((corps as Record<string, unknown>)['dateReception'])
        : null;
    return this.pieces.receptionner(
      entiteId,
      piece.id,
      piece.version,
      requete.acteur!.utilisateurId,
      date,
      contexteTrace(requete),
    );
  }

  @Post('pieces-mouvement/:id/reception')
  @HttpCode(200)
  @PermissionExigee('piece-mouvement:valider')
  async receptionner(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceMouvement> {
    const date =
      corps && typeof corps === 'object' && (corps as Record<string, unknown>)['dateReception'] != null
        ? dateIso((corps as Record<string, unknown>)['dateReception'])
        : null;
    const piece = await this.pieces.receptionner(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      date,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${piece.version}"`);
    return piece;
  }

  @Post('pieces-mouvement/:id/rejet')
  @HttpCode(200)
  @PermissionExigee('piece-mouvement:valider')
  async rejeter(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceMouvement> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const piece = await this.pieces.rejeter(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      motif(corps['motif']),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${piece.version}"`);
    return piece;
  }

  @Post('pieces-mouvement/:id/annulation')
  @PermissionExigee('piece-mouvement:annuler')
  async annuler(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceMouvement> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const ligneIds = Array.isArray(corps['ligneIds'])
      ? corps['ligneIds'].map((x) => uuid(x, 'ligneIds'))
      : undefined;
    const { piece, creee, rejouee } = await this.pieces.annuler(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      motif(corps['motif']),
      ligneIds,
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse.status(creee ? 201 : 200).header('ETag', `"${piece.version}"`);
    if (creee) void reponse.header('Location', `/api/v1/pieces-mouvement/${piece.id}`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return piece;
  }

  /**
   * Remise en main propre signée à l'écran : le détenteur relit le PV, le signe du doigt et une à
   * trois photos montrent l'état du bien. Le PV est clos aussitôt, signature et photos dedans.
   */
  @Post('pieces-mouvement/:id/remise-signee')
  @HttpCode(200)
  @PermissionExigee('piece-mouvement:signer')
  async remiseSignee(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceMouvement> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const pieceId = uuid(id, 'id');
    if (!requete.isMultipart()) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Envoi attendu au format multipart/form-data.');
    }
    const champs: Record<string, string> = {};
    let signature: Buffer | null = null;
    const photos: { fichier: Buffer; typeMime: string; nomFichier: string }[] = [];
    for await (const partie of requete.parts({
      limits: { files: MAX_PHOTOS_REMISE + 1, fileSize: 8 * 1024 * 1024, fields: 10 },
    })) {
      if (partie.type === 'file') {
        const fichier = await partie.toBuffer();
        if (fichier.length === 0) continue;
        if (partie.fieldname === 'signature') {
          signature = fichier;
        } else if (photos.length < MAX_PHOTOS_REMISE) {
          photos.push({ fichier, typeMime: partie.mimetype, nomFichier: partie.filename || 'photo.jpg' });
        }
      } else {
        champs[partie.fieldname] = String(partie.value ?? '').trim();
      }
    }
    if (!signature || !estPng(signature) || signature.length > 400 * 1024) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'La signature dessinée est absente ou illisible.');
    }
    if (photos.length === 0) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Prenez au moins une photo du bien remis.');
    }
    if (photos.some((p) => !['image/jpeg', 'image/png', 'image/webp'].includes(p.typeMime))) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Les photos doivent être des images (JPEG, PNG ou WebP).');
    }
    const empreinte = texte(champs['empreinteDocument'], 64, true);
    if (!/^[0-9a-f]{64}$/i.test(empreinte)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'empreinteDocument SHA-256 attendue.');
    }
    const entiteId = contexte.entiteIds[0]!;
    const utilisateurId = requete.acteur!.utilisateurId;
    const trace = contexteTrace(requete);
    const avant = await this.pieces.lire(entiteId, pieceId);
    if (avant.statut !== 'VALIDEE' && !(avant.statut === 'CLOTUREE' && avant.modeSignature === 'TABLETTE')) {
      throw new ErreurMetier('TRANSITION_INTERDITE', 'Ce PV n’est pas prêt à être signé.');
    }
    // Les photos sont rangées avec la pièce (clés dérivées : un nouvel essai ne les duplique pas).
    const photosIds: string[] = [];
    for (const [rang, photo] of photos.entries()) {
      const { document } = await this.documents.deposer(
        entiteId,
        utilisateurId,
        {
          objetType: 'PIECE_MOUVEMENT',
          objetId: pieceId,
          typeDocument: 'PHOTO',
          titre: `Photo à la remise ${rang + 1}`,
          fichier: photo.fichier,
          nomFichier: photo.nomFichier,
          typeMime: photo.typeMime,
        },
        `${cle.trim()}:photo:${rang}`,
        trace,
      );
      photosIds.push(document.id);
    }
    const { piece, rejouee } = await this.pieces.signer(
      entiteId,
      pieceId,
      utilisateurId,
      {
        decision: 'SIGNER',
        empreinteDocument: empreinte,
        mode: 'TABLETTE',
        attestationVerification: champs['attestationVerification'] === 'true',
      },
      cle.trim(),
      trace,
      { signaturePng: `data:image/png;base64,${signature.toString('base64')}`, photosDocumentIds: photosIds },
    );
    void reponse.header('ETag', `"${piece.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return piece;
  }

  @Post('pieces-mouvement/:id/signatures')
  @HttpCode(200)
  @PermissionExigee('piece-mouvement:signer')
  async signer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PieceMouvement> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { piece, rejouee } = await this.pieces.signer(
      contexte.entiteIds[0]!,
      id,
      requete.acteur!.utilisateurId,
      demandeSignature(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${piece.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return piece;
  }
}

const MAX_PHOTOS_REMISE = 3;

function estPng(buf: Buffer): boolean {
  return buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
}

function demandeAffectation(corps: unknown): DemandeAffectation {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  if (!estObjet(corps['detenteur'])) throw new ErreurMetier('REQUETE_INVALIDE', 'detenteur obligatoire.');
  const typeDet = texte(corps['detenteur']['type'], 20, true);
  if (typeDet !== 'AGENT' && typeDet !== 'STRUCTURE') {
    throw new ErreurMetier('REQUETE_INVALIDE', 'type de détenteur invalide.');
  }
  const typeAff = texte(corps['typeAffectation'], 20, true);
  if (typeAff !== 'INDIVIDUELLE' && typeAff !== 'COLLECTIVE' && typeAff !== 'POOL') {
    throw new ErreurMetier('REQUETE_INVALIDE', 'typeAffectation invalide.');
  }
  const mode = texte(corps['modeSignature'], 20, true);
  if (mode !== 'PORTAIL' && mode !== 'TABLETTE' && mode !== 'PAPIER_SCANNE') {
    throw new ErreurMetier('REQUETE_INVALIDE', 'modeSignature invalide.');
  }
  return {
    typeAffectation: typeAff,
    detenteur: { type: typeDet, id: uuid(corps['detenteur']['id'], 'detenteur.id') },
    ...(corps['structureId'] !== undefined ? { structureId: uuid(corps['structureId'], 'structureId') } : {}),
    localisationId: uuid(corps['localisationId'], 'localisationId'),
    ...(corps['projetId'] !== undefined ? { projetId: uuid(corps['projetId'], 'projetId') } : {}),
    dateEffet: dateIso(corps['dateEffet']),
    etatConstate: texte(corps['etatConstate'], 40, true),
    ...(corps['dateMiseEnService'] !== undefined
      ? { dateMiseEnService: dateIso(corps['dateMiseEnService']) }
      : {}),
    modeSignature: mode,
    ...(corps['motif'] !== undefined ? { motif: texte(corps['motif'], 500, false) } : {}),
    soumettreDirectement: corps['soumettreDirectement'] === true,
  };
}

function demandeRestitution(corps: unknown): DemandeRestitution {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const constat = texte(corps['constat'], 20, true);
  if (constat !== 'RESTITUE' && constat !== 'ENDOMMAGE' && constat !== 'NON_RESTITUE') {
    throw new ErreurMetier('REQUETE_INVALIDE', 'constat invalide.');
  }
  return {
    dateEffet: dateIso(corps['dateEffet']),
    localisationRetourId: uuid(corps['localisationRetourId'], 'localisationRetourId'),
    etatConstate: texte(corps['etatConstate'], 40, true),
    constat,
    ...(corps['observations'] !== undefined
      ? { observations: texte(corps['observations'], 2000, false) }
      : {}),
    ...(corps['modeSignature'] !== undefined
      ? { modeSignature: texte(corps['modeSignature'], 20, true) as DemandeRestitution['modeSignature'] }
      : {}),
    soumettreDirectement: corps['soumettreDirectement'] === true,
  };
}

function demandeTransfert(corps: unknown): DemandeTransfert {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  if (!estObjet(corps['destination'])) throw new ErreurMetier('REQUETE_INVALIDE', 'destination obligatoire.');
  const dest = corps['destination'];
  return {
    destination: {
      ...(dest['localisationId'] !== undefined
        ? { localisationId: uuid(dest['localisationId'], 'destination.localisationId') }
        : {}),
      ...(dest['structureId'] !== undefined
        ? { structureId: uuid(dest['structureId'], 'destination.structureId') }
        : {}),
      ...(dest['siteId'] !== undefined ? { siteId: uuid(dest['siteId'], 'destination.siteId') } : {}),
      ...(dest['entiteId'] !== undefined ? { entiteId: uuid(dest['entiteId'], 'destination.entiteId') } : {}),
      ...(estObjet(dest['detenteur'])
        ? {
            detenteur: {
              type: texte(dest['detenteur']['type'], 20, true) as 'AGENT' | 'STRUCTURE',
              id: uuid(dest['detenteur']['id'], 'destination.detenteur.id'),
            },
          }
        : {}),
    },
    dateEffet: dateIso(corps['dateEffet']),
    motif: texte(corps['motif'], 500, true),
    ...(corps['etatConstate'] !== undefined ? { etatConstate: texte(corps['etatConstate'], 40, true) } : {}),
    ...(corps['transporteur'] !== undefined
      ? { transporteur: texte(corps['transporteur'], 150, false) }
      : {}),
    ...(corps['referenceTransport'] !== undefined
      ? { referenceTransport: texte(corps['referenceTransport'], 100, false) }
      : {}),
    ...(corps['dateExpeditionPrevue'] !== undefined
      ? { dateExpeditionPrevue: dateIso(corps['dateExpeditionPrevue']) }
      : {}),
    soumettreDirectement: corps['soumettreDirectement'] === true,
  };
}

function demandeSignature(corps: unknown): DemandeSignature {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const decision = texte(corps['decision'], 20, true);
  if (decision !== 'SIGNER' && decision !== 'REFUSER') {
    throw new ErreurMetier('REQUETE_INVALIDE', 'decision invalide.');
  }
  const mode = texte(corps['mode'], 20, true);
  if (mode !== 'PORTAIL' && mode !== 'TABLETTE' && mode !== 'PAPIER_SCANNE') {
    throw new ErreurMetier('REQUETE_INVALIDE', 'mode de signature invalide.');
  }
  const empreinte = texte(corps['empreinteDocument'], 64, true);
  if (!/^[0-9a-f]{64}$/i.test(empreinte)) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'empreinteDocument SHA-256 attendue.');
  }
  return {
    decision,
    empreinteDocument: empreinte,
    mode,
    ...(corps['documentSignatureManuscriteId'] !== undefined
      ? {
          documentSignatureManuscriteId: uuid(
            corps['documentSignatureManuscriteId'],
            'documentSignatureManuscriteId',
          ),
        }
      : {}),
    ...(corps['attestationVerification'] === true ? { attestationVerification: true } : {}),
    ...(corps['motif'] !== undefined ? { motif: texte(corps['motif'], 500, false) } : {}),
  };
}
