import { Body, Controller, Delete, Get, HttpCode, Inject, Put, Req, UseGuards } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

import { GardeAuthentification } from '../authentification/garde-authentification.js';
import { BaseDeDonnees } from '../base-de-donnees.service.js';
import { EntiteDeTravail, type ContexteEntite } from '../identite/entite-de-travail.js';
import { lireDisposition, type DispositionAccueil } from './disposition-accueil.js';

/** Accueil personnalisé : chaque personne range son tableau de bord comme elle veut, par entité. */
@Controller('api/v1/moi/accueil')
@UseGuards(GardeAuthentification)
export class DispositionAccueilController {
  constructor(@Inject(BaseDeDonnees) private readonly base: BaseDeDonnees) {}

  @Get()
  async lire(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
  ): Promise<{ disposition: DispositionAccueil | null }> {
    const entiteId = contexte.entiteIds[0]!;
    const r = await this.base.avecEntites([entiteId], (client) =>
      client.query<{ disposition: unknown }>(
        `SELECT disposition FROM identite.disposition_accueil WHERE utilisateur_id = $1 AND entite_id = $2`,
        [requete.acteur!.utilisateurId, entiteId],
      ),
    );
    const brute = r.rows[0]?.disposition;
    if (!brute) return { disposition: null };
    try {
      return { disposition: lireDisposition(brute) };
    } catch {
      return { disposition: null };
    }
  }

  @Put()
  async enregistrer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<{ disposition: DispositionAccueil }> {
    const entiteId = contexte.entiteIds[0]!;
    const disposition = lireDisposition(corps);
    await this.base.avecEntites([entiteId], (client) =>
      client.query(
        `INSERT INTO identite.disposition_accueil (utilisateur_id, entite_id, disposition)
         VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (utilisateur_id, entite_id)
         DO UPDATE SET disposition = EXCLUDED.disposition, modifie_le = now()`,
        [requete.acteur!.utilisateurId, entiteId, JSON.stringify(disposition)],
      ),
    );
    return { disposition };
  }

  /** Remettre l'accueil par défaut. */
  @Delete()
  @HttpCode(204)
  async effacer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Req() requete: FastifyRequest,
  ): Promise<void> {
    const entiteId = contexte.entiteIds[0]!;
    await this.base.avecEntites([entiteId], (client) =>
      client.query(`DELETE FROM identite.disposition_accueil WHERE utilisateur_id = $1 AND entite_id = $2`, [
        requete.acteur!.utilisateurId,
        entiteId,
      ]),
    );
  }
}
