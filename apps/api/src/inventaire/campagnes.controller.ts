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
  ActiviteInventaire,
  AvancementCampagne,
  CampagneInventaire,
  CreationCampagneInventaire,
  CreationZoneInventaire,
  GenerationZones,
  LotRegularisation,
  PageCampagneInventaire,
  PageEcartInventaire,
  PageResultatRapprochementBien,
  PageZoneInventaire,
  PerimetreCampagne,
  PropositionZone,
  TacheAsynchrone,
  TypeCampagne,
  ZoneInventaire,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { dateIso, entierQuery, estObjet, texte, uuid, versionLue } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { CampagnesService } from './campagnes.service.js';
import { EcartsService } from './ecarts.service.js';

const TYPES: TypeCampagne[] = [
  'GENERAL_ANNUEL',
  'TOURNANT',
  'PARTIEL',
  'CONTRADICTOIRE_PASSATION',
  'INOPINE',
];

/** Campagnes d'inventaire (US-070). */
@Controller('api/v1/campagnes-inventaire')
@UseGuards(GardeAuthentification)
export class CampagnesController {
  constructor(
    @Inject(CampagnesService) private readonly campagnes: CampagnesService,
    @Inject(EcartsService) private readonly ecarts: EcartsService,
  ) {}

  /** Ce qui vient de remonter pendant les inventaires en cours (Agent SIGP, téléphones). */
  @Get('activite')
  @PermissionExigee('campagne:lire')
  async activite(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('depuis') depuis?: string,
    @Query('campagneId') campagneId?: string,
  ): Promise<ActiviteInventaire> {
    let date: Date | undefined;
    if (depuis !== undefined) {
      date = new Date(depuis);
      if (Number.isNaN(date.getTime())) {
        throw new ErreurMetier('REQUETE_INVALIDE', '« depuis » : date et heure attendues (ISO 8601).');
      }
    }
    return this.campagnes.lireActivite(contexte.entiteIds[0]!, {
      ...(date ? { depuis: date } : {}),
      ...(campagneId ? { campagneId: uuid(campagneId, 'campagneId') } : {}),
    });
  }

  @Get()
  @PermissionExigee('campagne:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('statut') statut?: string | string[],
    @Query('typeCampagne') typeCampagne?: string,
    @Query('q') q?: string,
  ): Promise<PageCampagneInventaire> {
    const statuts = statut === undefined ? undefined : Array.isArray(statut) ? statut : [statut];
    return this.campagnes.lister(
      contexte.entiteIds[0]!,
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
      {
        ...(statuts ? { statut: statuts } : {}),
        ...(typeCampagne ? { typeCampagne } : {}),
        ...(q ? { q } : {}),
      },
    );
  }

  @Post()
  @PermissionExigee('campagne:creer')
  async creer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<CampagneInventaire> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { campagne, rejouee } = await this.campagnes.creer(
      contexte.entiteIds[0]!,
      requete.acteur!.utilisateurId,
      creation(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/campagnes-inventaire/${campagne.id}`)
      .header('ETag', `"${campagne.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return campagne;
  }

  @Get(':id/zones')
  @PermissionExigee('campagne:lire')
  async listerZones(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
  ): Promise<PageZoneInventaire> {
    return this.campagnes.listerZones(contexte.entiteIds[0]!, uuid(id, 'id'));
  }

  @Post(':id/zones')
  @PermissionExigee('campagne:creer')
  async creerZone(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ZoneInventaire> {
    const { zone, rejouee } = await this.campagnes.creerZone(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      requete.acteur!.utilisateurId,
      creationZone(corps),
      cle?.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/zones-inventaire/${zone.id}`)
      .header('ETag', `"${zone.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return zone;
  }

  @Post(':id/zones:generer')
  @PermissionExigee('campagne:creer')
  async proposerZones(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Body() corps: unknown,
  ): Promise<PropositionZone[]> {
    return this.campagnes.proposerZones(contexte.entiteIds[0]!, uuid(id, 'id'), generationZones(corps));
  }

  @Post(':id/ouverture')
  @PermissionExigee('campagne:ouvrir')
  async ouvrir(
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
    const { tache, rejouee } = await this.campagnes.ouvrir(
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

  @Post(':id/commission/signatures')
  @HttpCode(200)
  @PermissionExigee('campagne:cloturer')
  async signerCommission(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<CampagneInventaire> {
    const campagne = await this.campagnes.signerCommission(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${campagne.version}"`);
    return campagne;
  }

  @Post(':id/validation')
  @PermissionExigee('campagne:cloturer')
  async validation(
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
    const { tache, rejouee } = await this.campagnes.validerCampagne(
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

  @Post(':id/rapprochement')
  @PermissionExigee('campagne:creer')
  async rapprochement(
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
    const { tache, rejouee } = await this.campagnes.lancerRapprochement(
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

  @Get(':id/constats')
  @PermissionExigee('campagne:lire')
  async listerConstats(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('zoneId') zoneId?: string,
  ) {
    return this.campagnes.listerConstats(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
      zoneId ? { zoneId: uuid(zoneId, 'zoneId') } : {},
    );
  }

  @Get(':id/avancement')
  @PermissionExigee('campagne:lire')
  async avancement(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
  ): Promise<AvancementCampagne> {
    return this.campagnes.lireAvancement(contexte.entiteIds[0]!, uuid(id, 'id'));
  }

  @Get(':id/resultats')
  @PermissionExigee('campagne:lire')
  async resultats(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
  ): Promise<PageResultatRapprochementBien> {
    return this.campagnes.listerResultats(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
    );
  }

  @Get(':id/ecarts')
  @PermissionExigee('campagne:lire')
  async listerEcarts(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Query('page') page = '1',
    @Query('taille') taille = '50',
    @Query('statut') statut?: string,
  ): Promise<PageEcartInventaire> {
    return this.ecarts.lister(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      entierQuery(page, 1, 1),
      entierQuery(taille, 50, 1, 200),
      { statut },
    );
  }

  @Post(':id/lots-regularisation')
  @PermissionExigee('ecart:traiter')
  async creerLot(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<LotRegularisation> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    if (!estObjet(corps) || !Array.isArray(corps['ecartIds'])) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'ecartIds obligatoire.');
    }
    const { lot, rejouee } = await this.ecarts.creerLot(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      requete.acteur!.utilisateurId,
      corps['ecartIds'].map((x) => uuid(String(x), 'ecartIds')),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/lots-regularisation/${lot.id}`)
      .header('ETag', `"${lot.version}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return lot;
  }

  @Get(':id')
  @PermissionExigee('campagne:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<CampagneInventaire> {
    const campagne = await this.campagnes.lire(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${campagne.version}"`);
    return campagne;
  }
}

function generationZones(corps: unknown): GenerationZones {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const critere = texte(corps['critere'], 20, true);
  if (!['SITE', 'BATIMENT', 'ETAGE', 'LOCAL'].includes(critere)) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'critere invalide (SITE|BATIMENT|ETAGE|LOCAL).');
  }
  const out: GenerationZones = { critere: critere as GenerationZones['critere'] };
  if (corps['tailleMaxBiens'] != null) {
    const n = Number(corps['tailleMaxBiens']);
    if (!Number.isFinite(n) || n < 1) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'tailleMaxBiens invalide.');
    }
    out.tailleMaxBiens = Math.floor(n);
  }
  return out;
}

function creationZone(corps: unknown): CreationZoneInventaire {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  if (!estObjet(corps['equipe'])) throw new ErreurMetier('REQUETE_INVALIDE', 'equipe obligatoire.');
  const equipe = corps['equipe'];
  if (!Array.isArray(corps['localisationIds']) || corps['localisationIds'].length === 0) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'localisationIds obligatoire.');
  }
  if (!Array.isArray(equipe['inventoristeAgentIds'])) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'inventoristeAgentIds obligatoire.');
  }
  return {
    code: texte(corps['code'], 30, true),
    libelle: texte(corps['libelle'], 150, true),
    localisationIds: corps['localisationIds'].map((x) => uuid(x, 'localisationIds')),
    equipe: {
      chefEquipeAgentId: uuid(equipe['chefEquipeAgentId'], 'chefEquipeAgentId'),
      inventoristeAgentIds: equipe['inventoristeAgentIds'].map((x) => uuid(x, 'inventoristeAgentIds')),
      ...(Array.isArray(equipe['equipeSecondComptageAgentIds'])
        ? {
            equipeSecondComptageAgentIds: equipe['equipeSecondComptageAgentIds'].map((x) =>
              uuid(x, 'equipeSecondComptageAgentIds'),
            ),
          }
        : {}),
    },
  };
}

function creation(corps: unknown): CreationCampagneInventaire {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  const type = texte(corps['typeCampagne'], 40, true);
  if (!TYPES.includes(type as TypeCampagne)) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'typeCampagne invalide.');
  }
  const mode = texte(corps['modeComptage'], 10, true);
  if (mode !== 'SIMPLE' && mode !== 'DOUBLE') {
    throw new ErreurMetier('REQUETE_INVALIDE', 'modeComptage invalide.');
  }
  if (!estObjet(corps['perimetre'])) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'perimetre obligatoire.');
  }
  const perimetre = perimetreDepuis(corps['perimetre']);
  const out: CreationCampagneInventaire = {
    code: texte(corps['code'], 40, true),
    libelle: texte(corps['libelle'], 200, true),
    typeCampagne: type as TypeCampagne,
    perimetre,
    modeComptage: mode,
    dateDebutPrevue: dateIso(corps['dateDebutPrevue']),
    dateFinPrevue: dateIso(corps['dateFinPrevue']),
  };
  if (corps['politiqueMouvements'] === 'BLOQUER' || corps['politiqueMouvements'] === 'AVERTIR') {
    out.politiqueMouvements = corps['politiqueMouvements'];
  }
  if (Array.isArray(corps['membresCommission'])) {
    out.membresCommission = corps['membresCommission'].map((m) => {
      if (!estObjet(m)) throw new ErreurMetier('REQUETE_INVALIDE', 'membre invalide.');
      const role = texte(m['role'], 20, true);
      if (role !== 'PRESIDENT' && role !== 'MEMBRE' && role !== 'SECRETAIRE') {
        throw new ErreurMetier('REQUETE_INVALIDE', 'rôle commission invalide.');
      }
      return { agentId: uuid(m['agentId'], 'agentId'), role };
    });
  }
  return out;
}

function perimetreDepuis(corps: Record<string, unknown>): PerimetreCampagne {
  const out: PerimetreCampagne = {};
  for (const [cleApi, cle] of [
    ['siteIds', 'siteIds'],
    ['localisationIds', 'localisationIds'],
    ['structureIds', 'structureIds'],
    ['categorieIds', 'categorieIds'],
  ] as const) {
    const v = corps[cleApi];
    if (Array.isArray(v) && v.length) {
      out[cle] = v.map((id) => uuid(id, cleApi));
    }
  }
  return out;
}
