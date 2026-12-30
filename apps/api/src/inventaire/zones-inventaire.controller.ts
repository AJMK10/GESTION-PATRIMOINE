import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type {
  AccuseSynchronisation,
  LotSynchronisation,
  PaquetSynchronisation,
  ZoneInventaire,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { estObjet, texte, uuid, versionLue } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { CampagnesService } from './campagnes.service.js';

/** Zones d’inventaire / paquet / sync (US-072, US-073, US-075). */
@Controller('api/v1/zones-inventaire')
@UseGuards(GardeAuthentification)
export class ZonesInventaireController {
  constructor(@Inject(CampagnesService) private readonly campagnes: CampagnesService) {}

  @Post(':id/validation')
  @HttpCode(200)
  @PermissionExigee('synchronisation:arbitrer')
  async valider(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<ZoneInventaire> {
    const zone = await this.campagnes.validerZone(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      versionLue(ifMatch),
      requete.acteur!.utilisateurId,
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${zone.version}"`);
    return zone;
  }

  @Get(':id/paquet-synchronisation')
  @PermissionExigee('zone:telecharger')
  async paquet(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<PaquetSynchronisation> {
    const paquet = await this.campagnes.paquetSynchronisation(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${paquet.versionPaquet}"`);
    return paquet;
  }

  @Post(':id/constats:synchroniser')
  @HttpCode(200)
  @PermissionExigee('constat:saisir')
  async synchroniser(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<AccuseSynchronisation> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const accuse = await this.campagnes.synchroniserConstats(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      requete.acteur!.utilisateurId,
      lot(corps),
      cle.trim(),
    );
    if (accuse.rejoue) void reponse.header('Idempotency-Replayed', 'true');
    return accuse;
  }
}

function lot(corps: unknown): LotSynchronisation {
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  if (!Array.isArray(corps['constats'])) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'constats[] obligatoire.');
  }
  return {
    lotId: uuid(corps['lotId'], 'lotId'),
    terminalId: texte(corps['terminalId'], 100, true),
    constats: corps['constats'].map((c: unknown) => {
      if (!estObjet(c)) throw new ErreurMetier('REQUETE_INVALIDE', 'Constat invalide.');
      return {
        id: uuid(c['id'], 'constat.id'),
        zoneId: uuid(c['zoneId'], 'constat.zoneId'),
        localisationId: uuid(c['localisationId'], 'constat.localisationId'),
        numeroComptage: typeof c['numeroComptage'] === 'number' ? c['numeroComptage'] : 1,
        horodatage: typeof c['horodatage'] === 'string' ? c['horodatage'] : new Date().toISOString(),
        agentId: typeof c['agentId'] === 'string' ? c['agentId'] : '00000000-0000-0000-0000-000000000000',
        ...(c['bienId'] != null ? { bienId: uuid(c['bienId'], 'constat.bienId') } : {}),
        ...(typeof c['identifiantEtiquetteScanne'] === 'string'
          ? { identifiantEtiquetteScanne: c['identifiantEtiquetteScanne'] }
          : {}),
        ...(typeof c['observation'] === 'string' ? { observation: c['observation'] } : {}),
        ...(typeof c['etatPhysique'] === 'string' &&
        /^[A-Z0-9_]{1,60}$/.test(c['etatPhysique'].trim().toUpperCase())
          ? { etatPhysique: c['etatPhysique'].trim().toUpperCase() }
          : {}),
        ...(Array.isArray(c['photoIds']) ? { photoIds: photosAnnoncees(c['photoIds']) } : {}),
        ...positionRelevee(c),
      };
    }),
    ...(typeof corps['numeroComptage'] === 'number' ? { numeroComptage: corps['numeroComptage'] } : {}),
    ...(Array.isArray(corps['fichesProvisoires'])
      ? {
          fichesProvisoires: corps['fichesProvisoires'].map((f: unknown) => {
            if (!estObjet(f)) throw new ErreurMetier('REQUETE_INVALIDE', 'Fiche provisoire invalide.');
            return {
              id: uuid(f['id'], 'fiche.id'),
              libelle: texte(f['libelle'], 150, true),
              localisationId: uuid(f['localisationId'], 'fiche.localisationId'),
              ...(f['categorieId'] != null
                ? { categorieId: uuid(f['categorieId'], 'fiche.categorieId') }
                : {}),
              ...(typeof f['marque'] === 'string' ? { marque: f['marque'] } : {}),
              ...(typeof f['numeroSerie'] === 'string' ? { numeroSerie: f['numeroSerie'] } : {}),
            };
          }),
        }
      : {}),
  };
}

/** Photos annoncées par un constat : identifiants choisis par le téléphone, trois au plus. */
function photosAnnoncees(valeur: unknown[]): string[] {
  if (valeur.length > 3) throw new ErreurMetier('REQUETE_INVALIDE', 'Trois photos au plus par constat.');
  return [...new Set(valeur.map((v) => uuid(v, 'constat.photoIds')))];
}

/**
 * Position GPS relevée au scan : gardée seulement si elle est plausible. Une position douteuse est
 * ignorée sans refuser le constat (le comptage compte plus que la position).
 */
function positionRelevee(c: Record<string, unknown>): {
  latitude?: number;
  longitude?: number;
  precisionMetres?: number | null;
} {
  const lat = c['latitude'];
  const lon = c['longitude'];
  if (typeof lat !== 'number' || typeof lon !== 'number') return {};
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return {};
  if (lat === 0 && lon === 0) return {};
  const precision = c['precisionMetres'];
  return {
    latitude: lat,
    longitude: lon,
    precisionMetres:
      typeof precision === 'number' && Number.isFinite(precision) && precision >= 0
        ? Math.min(precision, 9_999_999)
        : null,
  };
}
