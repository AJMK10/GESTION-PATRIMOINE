import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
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
  Bien,
  BienResume,
  ConfirmationEtiquetage,
  DemandeImpressionEtiquettes,
  LotConfirmationsEtiquetage,
  ModificationBien,
  CarteBiens,
  EtatsEquipements,
  PageBienResume,
  PageEvenementHistorique,
  ResultatLot,
  SituationBien,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import {
  dateIso,
  entierQuery,
  estObjet,
  montant,
  motif,
  texte,
  uuid,
  versionLue,
} from '../../referentiel/http.js';
import { contexteTrace } from '../../socle/audit/journal.service.js';
import { GardeAuthentification } from '../../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../../socle/identite/entite-de-travail.js';
import { BiensService } from './biens.service.js';
import { CarteBiensService } from './carte-biens.service.js';
import { EtatsBiensService } from './etats-biens.service.js';

/** Biens, étiquetage (US-023), liste (US-027), composants (US-025), modification (US-029). */
@Controller('api/v1/biens')
@UseGuards(GardeAuthentification)
export class BiensController {
  constructor(
    @Inject(BiensService) private readonly biens: BiensService,
    @Inject(CarteBiensService) private readonly carteBiens: CarteBiensService,
    @Inject(EtatsBiensService) private readonly etatsBiens: EtatsBiensService,
  ) {}

  @Get('etats')
  @PermissionExigee('bien:lire')
  async etats(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('etat') etat?: string,
    @Query('categorieId') categorieId?: string,
    @Query('localisationId') localisationId?: string,
    @Query('q') q?: string,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
  ): Promise<EtatsEquipements> {
    return this.etatsBiens.lire(contexte.entiteIds[0]!, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      ...(etat?.trim() ? { etat: etat.trim().toUpperCase() } : {}),
      ...(categorieId ? { categorieId } : {}),
      ...(localisationId ? { localisationId } : {}),
      ...(q?.trim() ? { q: q.trim() } : {}),
    });
  }

  @Get('carte')
  @PermissionExigee('bien:lire')
  async carte(@EntiteDeTravail(false) contexte: ContexteEntite): Promise<CarteBiens> {
    return this.carteBiens.lire(contexte.entiteIds[0]!);
  }

  @Get()
  @PermissionExigee('bien:lire')
  async lister(
    @EntiteDeTravail(true) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('q') q?: string,
    @Query('statut') statut?: string | string[],
    @Query('statutEtiquetage') statutEtiquetage?: string,
    @Query('pieceEntreeId') pieceEntreeId?: string,
    @Query('nature') nature?: string,
    @Query('categorieId') categorieId?: string,
    @Query('localisationId') localisationId?: string,
    @Query('siteId') siteId?: string,
    @Query('sansDetenteur') sansDetenteur?: string,
    @Query('bienParentId') bienParentId?: string,
    @Query('fournisseurId') fournisseurId?: string,
  ): Promise<PageBienResume> {
    const statuts = statut === undefined ? undefined : Array.isArray(statut) ? statut : [statut];
    const parentFiltre =
      bienParentId === undefined
        ? {}
        : bienParentId === '' || bienParentId.toLowerCase() === 'null'
          ? { bienParentId: null as null }
          : { bienParentId };
    return this.biens.lister(contexte.entiteIds, {
      page: entierQuery(page, 1, 1),
      taille: entierQuery(taille, 50, 1, 200),
      ...(q ? { q } : {}),
      ...(statuts ? { statut: statuts } : {}),
      ...(statutEtiquetage ? { statutEtiquetage } : {}),
      ...(pieceEntreeId ? { pieceEntreeId } : {}),
      ...(nature ? { nature } : {}),
      ...(categorieId ? { categorieId } : {}),
      ...(localisationId ? { localisationId } : {}),
      ...(siteId ? { siteId } : {}),
      ...(sansDetenteur === 'true' || sansDetenteur === '1' ? { sansDetenteur: true } : {}),
      ...(fournisseurId ? { fournisseurId } : {}),
      ...parentFiltre,
    });
  }

  @Post('exports')
  @PermissionExigee('bien:exporter')
  async exporter(
    @EntiteDeTravail(true) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res() reponse: FastifyReply,
  ): Promise<void> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const format = texte(corps['format'], 10, true);
    const resultat = await this.biens.exporter(contexte.entiteIds, requete.acteur!.utilisateurId, {
      format,
      ...(estObjet(corps['filtres']) ? { filtres: corps['filtres'] as Record<string, unknown> } : {}),
      ...(Array.isArray(corps['colonnes'])
        ? { colonnes: corps['colonnes'].filter((c): c is string => typeof c === 'string') }
        : {}),
    });
    if ('tacheId' in resultat) {
      void reponse
        .status(202)
        .header('Location', `/api/v1/taches-asynchrones/${resultat.tacheId}`)
        .send({ id: resultat.tacheId });
      return;
    }
    void reponse
      .status(200)
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', 'attachment; filename="biens.csv"')
      // Marque UTF-8 : Excel affiche ainsi correctement les accents.
      .send(`\uFEFF${resultat.csv}`);
  }

  @Post('etiquettes')
  @PermissionExigee('etiquette:imprimer')
  async imprimer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res() reponse: FastifyReply,
  ): Promise<void> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const resultat = await this.biens.imprimer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      demandeImpression(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    if ('tacheId' in resultat) {
      void reponse
        .status(202)
        .header('Location', `/api/v1/taches-asynchrones/${resultat.tacheId}`)
        .send({ id: resultat.tacheId });
      return;
    }
    void reponse
      .status(200)
      .header('content-type', 'application/pdf')
      .header('content-disposition', 'attachment; filename="etiquettes-biens.pdf"')
      .send(resultat.pdf);
  }

  @Post('confirmations-etiquetage')
  @HttpCode(200)
  @PermissionExigee('etiquette:confirmer')
  async confirmerLot(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ResultatLot> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { resultat, rejouee } = await this.biens.confirmerLot(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      lotConfirmations(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return resultat;
  }

  @Get('par-etiquette/:identifiantEtiquette')
  @PermissionExigee('bien:lire')
  async parEtiquette(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('identifiantEtiquette') identifiant: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Bien> {
    const bien = await this.biens.parEtiquette(contexte.entiteIds[0]!, decodeURIComponent(identifiant));
    void reponse.header('ETag', `"${bien.version}"`);
    return bien;
  }

  @Get(':id/composants')
  @PermissionExigee('bien:lire')
  async listerComposants(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
  ): Promise<BienResume[]> {
    return this.biens.listerComposants(contexte.entiteIds[0]!, id);
  }

  @Post(':id/rfid')
  @HttpCode(200)
  @PermissionExigee('etiquette:imprimer')
  async associerRfid(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Bien> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const supportBrut = typeof corps['support'] === 'string' ? corps['support'] : 'RFID';
    if (!['RFID', 'NFC', 'RFID_QR'].includes(supportBrut)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'support RFID|NFC|RFID_QR attendu.');
    }
    const bien = await this.biens.associerRfid(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      texte(corps['identifiantRfid'], 200, true),
      supportBrut as 'RFID' | 'NFC' | 'RFID_QR',
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${bien.version}"`);
    return bien;
  }

  @Post(':id/composants')
  @HttpCode(200)
  @PermissionExigee('composant:rattacher')
  async rattacher(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Bien> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const bien = await this.biens.rattacherComposant(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      uuid(corps['bienEnfantId'], 'bienEnfantId'),
      typeof corps['motif'] === 'string' ? texte(corps['motif'], 500, false) : undefined,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${bien.version}"`);
    return bien;
  }

  @Post(':id/detachement')
  @HttpCode(200)
  @PermissionExigee('composant:rattacher')
  async detacher(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Bien> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const bien = await this.biens.detacherComposant(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      uuid(corps['bienEnfantId'], 'bienEnfantId'),
      motif(corps['motif']),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${bien.version}"`);
    return bien;
  }

  @Get(':id/historique')
  @PermissionExigee('bien:lire')
  async historique(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('type') type?: string | string[],
    @Query('du') du?: string,
    @Query('au') au?: string,
  ): Promise<PageEvenementHistorique> {
    const types = type === undefined ? undefined : Array.isArray(type) ? type : [type];
    return this.biens.historique(
      contexte.entiteIds[0]!,
      id,
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
      {
        ...(types ? { types } : {}),
        ...(du ? { du: dateIso(du) } : {}),
        ...(au ? { au: dateIso(au) } : {}),
      },
    );
  }

  @Get(':id/situation')
  @PermissionExigee('bien:lire')
  async situation(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Query('date') date: string,
  ): Promise<SituationBien> {
    return this.biens.situation(contexte.entiteIds[0]!, id, dateIso(date));
  }

  @Get(':id')
  @PermissionExigee('bien:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Bien> {
    const bien = await this.biens.lire(contexte.entiteIds[0]!, id);
    void reponse.header('ETag', `"${bien.version}"`);
    return bien;
  }

  @Patch(':id')
  @PermissionExigee('bien:modifier')
  async modifier(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Bien> {
    const bien = await this.biens.modifier(
      contexte.entiteIds[0]!,
      id,
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      modificationBien(corps),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${bien.version}"`);
    return bien;
  }

  /** Déclassement du domaine public vers le domaine privé, sur acte (PUB-03). */
  @Post(':id/declassement')
  @HttpCode(200)
  @PermissionExigee('bien:declasser')
  async declasser(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Bien> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const bien = await this.biens.declasser(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      {
        acteReference: texte(corps['acteReference'], 120, true),
        dateActe: dateIso(corps['dateActe']),
        motif: corps['motif'] === undefined || corps['motif'] === null ? null : motif(corps['motif']),
      },
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${bien.version}"`);
    return bien;
  }

  /** Levée de l'option d'achat d'un bien en crédit-bail (AJ-09, ACQ-05). */
  @Post(':id/levee-option')
  @HttpCode(200)
  @PermissionExigee('bien:regime')
  async leverOption(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Bien> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const bien = await this.biens.leverOption(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      {
        dateLevee: dateIso(corps['dateLevee']),
        reference: texte(corps['reference'], 120, true),
        prix:
          corps['prix'] === undefined || corps['prix'] === null || corps['prix'] === ''
            ? null
            : montant(corps['prix'], 'prix'),
      },
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${bien.version}"`);
    return bien;
  }

  /** Restitution au bailleur ou au propriétaire en fin de contrat (AJ-09, ACQ-05). */
  @Post(':id/restitution')
  @HttpCode(200)
  @PermissionExigee('bien:regime')
  async restituer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Bien> {
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const bien = await this.biens.restituer(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      {
        dateRestitution: dateIso(corps['dateRestitution']),
        reference: texte(corps['reference'], 120, true),
        motif: corps['motif'] === undefined || corps['motif'] === null ? null : motif(corps['motif']),
      },
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${bien.version}"`);
    return bien;
  }

  @Post(':id/confirmation-etiquetage')
  @HttpCode(200)
  @PermissionExigee('etiquette:confirmer')
  async confirmer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<Bien> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { bien, rejouee } = await this.biens.confirmer(
      contexte.entiteIds[0]!,
      id,
      requete.acteur!.utilisateurId,
      confirmation(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${bien.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return bien;
  }
}

function demandeImpression(corps: unknown): DemandeImpressionEtiquettes & { etiquetteRemplacee?: boolean } {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps attendu.');
  if (!Array.isArray(corps.bienIds) || corps.bienIds.length < 1) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Au moins un bien est obligatoire.');
  }
  const motifImp = texte(corps.motif, 40, true);
  if (motifImp !== 'PREMIERE_IMPRESSION' && motifImp !== 'REIMPRESSION') {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Motif d’impression invalide.');
  }
  return {
    bienIds: corps.bienIds.map((id) => uuid(id, 'bienId')),
    motif: motifImp,
    ...(corps.modeleEtiquetteId !== undefined
      ? { modeleEtiquetteId: uuid(corps.modeleEtiquetteId, 'modeleEtiquetteId') }
      : {}),
    ...(corps.commentaire !== undefined ? { commentaire: texte(corps.commentaire, 500, false) } : {}),
    ...(corps.etiquetteRemplacee === true ? { etiquetteRemplacee: true } : {}),
  };
}

function confirmation(
  corps: unknown,
): ConfirmationEtiquetage & { sansEtiquettePhysique?: boolean; numeroSerie?: string } {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps attendu.');
  const sansEtiquette = corps.sansEtiquettePhysique === true;
  return {
    identifiantEtiquetteScanne: sansEtiquette
      ? texte(corps.identifiantEtiquetteScanne ?? '', 200, false)
      : texte(corps.identifiantEtiquetteScanne, 200, true),
    ...(sansEtiquette ? { sansEtiquettePhysique: true } : {}),
    ...(corps.numeroSerie !== undefined ? { numeroSerie: texte(corps.numeroSerie, 100, false) } : {}),
  };
}

function lotConfirmations(corps: unknown): LotConfirmationsEtiquetage['confirmations'] {
  if (!estObjet(corps) || !Array.isArray(corps.confirmations) || corps.confirmations.length < 1) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'confirmations[] obligatoire.');
  }
  return corps.confirmations.map((c) => {
    if (!estObjet(c)) throw new ErreurMetier('REQUETE_INVALIDE', 'Confirmation invalide.');
    return {
      idLocal: uuid(c.idLocal, 'idLocal'),
      ...(c.bienId !== undefined ? { bienId: uuid(c.bienId, 'bienId') } : {}),
      ...(c.codeBien !== undefined ? { codeBien: texte(c.codeBien, 80, true) } : {}),
      identifiantEtiquetteScanne: texte(c.identifiantEtiquetteScanne, 200, true),
    };
  });
}

function modificationBien(corps: unknown): ModificationBien {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const patch: ModificationBien = {};
  if (corps['libelle'] !== undefined) patch.libelle = texte(corps['libelle'], 150, true);
  if (corps['description'] !== undefined) {
    patch.description = corps['description'] === null ? '' : texte(corps['description'], 4000, false);
  }
  if (corps['ancienCode'] !== undefined) {
    patch.ancienCode = corps['ancienCode'] === null ? '' : texte(corps['ancienCode'], 50, false);
  }
  if (corps['marqueId'] !== undefined) {
    patch.marqueId = corps['marqueId'] === null ? null : uuid(corps['marqueId'], 'marqueId');
  }
  if (corps['modeleId'] !== undefined) {
    patch.modeleId = corps['modeleId'] === null ? null : uuid(corps['modeleId'], 'modeleId');
  }
  if (corps['numeroSerie'] !== undefined) {
    patch.numeroSerie = corps['numeroSerie'] === null ? '' : texte(corps['numeroSerie'], 100, false);
  }
  if (corps['garantie'] !== undefined) {
    if (!estObjet(corps['garantie'])) throw new ErreurMetier('REQUETE_INVALIDE', 'garantie invalide.');
    const g = corps['garantie'];
    patch.garantie = {
      ...(g['dateFin'] !== undefined ? { dateFin: dateIso(g['dateFin']) } : {}),
      ...(g['conditions'] !== undefined ? { conditions: texte(g['conditions'], 2000, false) } : {}),
      ...(g['contratId'] !== undefined ? { contratId: uuid(g['contratId'], 'contratId') } : {}),
    };
  }
  if (corps['attributs'] !== undefined) {
    if (!estObjet(corps['attributs'])) throw new ErreurMetier('REQUETE_INVALIDE', 'attributs invalides.');
    patch.attributs = corps['attributs'];
  }
  if (corps['photoPrincipaleDocumentId'] !== undefined) {
    patch.photoPrincipaleDocumentId =
      corps['photoPrincipaleDocumentId'] === null
        ? null
        : uuid(corps['photoPrincipaleDocumentId'], 'photoPrincipaleDocumentId');
  }
  if (corps['domaine'] !== undefined) {
    const d = corps['domaine'];
    if (d !== null && d !== 'PUBLIC' && d !== 'PRIVE') {
      throw new ErreurMetier('REQUETE_INVALIDE', 'domaine : PUBLIC, PRIVE ou null.');
    }
    patch.domaine = d;
  }
  for (const cle of Object.keys(corps)) {
    if (
      ![
        'libelle',
        'description',
        'ancienCode',
        'marqueId',
        'modeleId',
        'numeroSerie',
        'garantie',
        'attributs',
        'photoPrincipaleDocumentId',
        'domaine',
      ].includes(cle)
    ) {
      throw new ErreurMetier(
        'STATUT_NON_MODIFIABLE',
        `Le champ « ${cle} » n’est pas libre : utiliser une correction d’acquisition.`,
      );
    }
  }
  return patch;
}
