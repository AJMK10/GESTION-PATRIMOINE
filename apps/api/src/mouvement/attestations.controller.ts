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
  AttestationNonDetention,
  CreationAttestationNonDetention,
  DemandeSignature,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { estObjet, texte, uuid } from '../referentiel/http.js';
import { contexteTrace } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { AttestationsService } from './attestations.service.js';

/** Quitus / attestation de non-détention (US-042). */
@Controller('api/v1')
@UseGuards(GardeAuthentification)
export class AttestationsController {
  constructor(@Inject(AttestationsService) private readonly attestations: AttestationsService) {}

  @Post('agents/:id/attestations-non-detention')
  @PermissionExigee('attestation:demander')
  async demander(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<AttestationNonDetention> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { attestation, rejouee } = await this.attestations.demander(
      contexte.entiteIds[0]!,
      uuid(id, 'agentId'),
      requete.acteur!.utilisateurId,
      creation(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse
      .status(201)
      .header('Location', `/api/v1/attestations-non-detention/${attestation.id}`)
      .header('ETag', `"${attestation.version ?? 1}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return attestation;
  }

  @Get('attestations-non-detention/:id')
  @PermissionExigee('piece-mouvement:lire')
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<AttestationNonDetention> {
    const attestation = await this.attestations.lire(contexte.entiteIds[0]!, uuid(id, 'id'));
    void reponse.header('ETag', `"${attestation.version ?? 1}"`);
    return attestation;
  }

  @Post('attestations-non-detention/:id/signature')
  @HttpCode(200)
  @PermissionExigee('attestation:signer')
  async signer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Headers('idempotency-key') cle: string | undefined,
    @Body() corps: unknown,
    @Res({ passthrough: true }) reponse: FastifyReply,
  ): Promise<AttestationNonDetention> {
    if (!cle?.trim()) {
      throw new ErreurMetier('IDEMPOTENCY_KEY_OBLIGATOIRE', 'L’en-tête Idempotency-Key est obligatoire.');
    }
    const { attestation, rejouee } = await this.attestations.signer(
      contexte.entiteIds[0]!,
      uuid(id, 'id'),
      requete.acteur!.utilisateurId,
      signature(corps),
      cle.trim(),
      contexteTrace(requete),
    );
    void reponse.header('ETag', `"${attestation.version ?? 1}"`);
    if (rejouee) void reponse.header('Idempotency-Replayed', 'true');
    return attestation;
  }
}

function creation(corps: unknown): CreationAttestationNonDetention {
  if (corps === undefined || corps === null) return {};
  if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
  return {
    ...(typeof corps['motif'] === 'string' ? { motif: texte(corps['motif'], 500, false) } : {}),
  };
}

function signature(corps: unknown): DemandeSignature {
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
    ...(corps['motif'] !== undefined ? { motif: texte(corps['motif'], 500, false) } : {}),
  };
}
