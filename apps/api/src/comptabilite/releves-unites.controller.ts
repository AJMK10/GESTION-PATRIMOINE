import { randomUUID } from 'node:crypto';

import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyRequest } from 'fastify';

import { dateIso, estObjet, uuid } from '../referentiel/http.js';
import { type ContexteTrace, contexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { GardeAuthentification } from '../socle/authentification/garde-authentification.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import {
  EntiteDeTravail,
  PermissionExigee,
  type ContexteEntite,
} from '../socle/identite/entite-de-travail.js';
import { jour } from '../socle/jour.js';

export interface ReleveUnites {
  id: string;
  dateReleve: string;
  unites: string;
  /** Faux dès qu'une dotation a pris le relevé en compte : il ne peut plus être supprimé. */
  modifiable: boolean;
}

export interface SuiviUnites {
  /** Code et libellé de l'unité (KM, Kilomètres parcourus…) ; null si le bien n'est pas amorti à l'usage. */
  unite: { code: string; libelle: string } | null;
  unitesTotales: string | null;
  unitesConsommees: string;
  releves: ReleveUnites[];
}

/**
 * Relevés d'unités d'œuvre d'un bien (km, heures…) : base des dotations par unités d'œuvre.
 * Chaque relevé donne les unités consommées depuis le précédent.
 */
@Controller('api/v1/biens/:id/releves-unites')
@UseGuards(GardeAuthentification)
export class RelevesUnitesController {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  @Get()
  @PermissionExigee('bien:lire')
  async lister(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
  ): Promise<SuiviUnites> {
    const entiteId = contexte.entiteIds[0]!;
    return this.base.avecEntites([entiteId], (client) => this.suivi(client, entiteId, uuid(id, 'id')));
  }

  @Post()
  @PermissionExigee('bien:modifier')
  async ajouter(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Req() requete: FastifyRequest,
    @Body() corps: unknown,
  ): Promise<SuiviUnites> {
    const entiteId = contexte.entiteIds[0]!;
    const bienId = uuid(id, 'id');
    if (!estObjet(corps)) throw new ErreurMetier('REQUETE_INVALIDE', 'Corps JSON attendu.');
    const dateReleve = dateIso(corps['dateReleve']);
    const brut = String(corps['unites'] ?? '')
      .replace(/\s/g, '')
      .replace(',', '.');
    if (!/^\d{1,15}(\.\d{1,3})?$/.test(brut)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Nombre d’unités invalide (ex. 4500 ou 12,5).');
    }
    if (dateReleve > new Date().toISOString().slice(0, 10)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'La date du relevé ne peut pas être dans le futur.');
    }
    const utilisateurId = requete.acteur!.utilisateurId;
    return this.base.avecEntites([entiteId], async (client) => {
      const plan = await this.planCourant(client, bienId);
      if (!plan) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Ce bien n’est pas amorti par unités d’œuvre : aucun relevé n’est nécessaire.',
        );
      }
      if (dateReleve < plan.date_debut) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Le relevé précède la mise en service du bien.');
      }
      if (plan.derniere && dateReleve <= plan.derniere) {
        throw new ErreurMetier(
          'PERIODE_CLOTUREE',
          `Les amortissements sont déjà calculés jusqu’au ${plan.derniere} : datez le relevé après.`,
        );
      }
      const existe = await client.query(
        `SELECT 1 FROM comptabilite.releve_unite_oeuvre WHERE bien_id = $1 AND date_releve = $2::date`,
        [bienId, dateReleve],
      );
      if (existe.rows[0]) {
        throw new ErreurMetier('DOUBLON', 'Un relevé existe déjà à cette date pour ce bien.');
      }
      const releveId = randomUUID();
      await client.query(
        `INSERT INTO comptabilite.releve_unite_oeuvre (id, entite_id, bien_id, date_releve, unites, source, cree_par, version)
         VALUES ($1,$2,$3,$4::date,$5::numeric,'SAISIE',$6,1)`,
        [releveId, entiteId, bienId, dateReleve, brut, utilisateurId],
      );
      await this.tracer(
        client,
        entiteId,
        utilisateurId,
        releveId,
        { bienId, dateReleve, unites: brut },
        contexteTrace(requete),
      );
      return this.suivi(client, entiteId, bienId);
    });
  }

  @Delete(':releveId')
  @HttpCode(200)
  @PermissionExigee('bien:modifier')
  async supprimer(
    @EntiteDeTravail(false) contexte: ContexteEntite,
    @Param('id') id: string,
    @Param('releveId') releveId: string,
    @Req() requete: FastifyRequest,
  ): Promise<SuiviUnites> {
    const entiteId = contexte.entiteIds[0]!;
    const bienId = uuid(id, 'id');
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{ date_releve: Date }>(
        `SELECT date_releve FROM comptabilite.releve_unite_oeuvre WHERE id = $1 AND bien_id = $2`,
        [uuid(releveId, 'releveId'), bienId],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Relevé introuvable.');
      const plan = await this.planCourant(client, bienId);
      if (plan?.derniere && jour(r.rows[0].date_releve) <= plan.derniere) {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Relevé déjà pris en compte dans un amortissement.');
      }
      await client.query(`DELETE FROM comptabilite.releve_unite_oeuvre WHERE id = $1`, [releveId]);
      await this.tracer(
        client,
        entiteId,
        requete.acteur!.utilisateurId,
        releveId,
        { supprime: true },
        contexteTrace(requete),
      );
      return this.suivi(client, entiteId, bienId);
    });
  }

  private async tracer(
    client: Parameters<Parameters<BaseDeDonnees['avecEntites']>[1]>[0],
    entiteId: string,
    utilisateurId: string,
    releveId: string,
    apres: unknown,
    contexte: ContexteTrace,
  ): Promise<void> {
    await this.journal.insererCreation(
      client,
      entiteId,
      utilisateurId,
      'releve_unite_oeuvre',
      releveId,
      apres,
      contexte,
    );
  }

  /** Plan comptable courant par unités d'œuvre, et date de sa dernière dotation. */
  private async planCourant(
    client: Parameters<Parameters<BaseDeDonnees['avecEntites']>[1]>[0],
    bienId: string,
  ): Promise<{ date_debut: string; derniere: string | null } | null> {
    const p = await client.query<{ date_debut: string; derniere: string | null }>(
      `SELECT p.date_debut::text,
              (SELECT max(l.date_fin_periode)::text FROM comptabilite.ligne_amortissement l
               WHERE l.plan_id = p.id AND l.type_ligne = 'DOTATION' AND l.statut IN ('CALCULEE','COMPTABILISEE')) AS derniere
       FROM comptabilite.plan_amortissement p
       WHERE p.bien_id = $1 AND p.courant AND p.statut = 'ACTIF' AND p.methode = 'UNITES_OEUVRE'
       ORDER BY (p.type_plan = 'COMPTABLE') DESC LIMIT 1`,
      [bienId],
    );
    return p.rows[0] ?? null;
  }

  private async suivi(
    client: Parameters<Parameters<BaseDeDonnees['avecEntites']>[1]>[0],
    entiteId: string,
    bienId: string,
  ): Promise<SuiviUnites> {
    const bien = await client.query(`SELECT 1 FROM patrimoine.bien WHERE id = $1 AND entite_id = $2`, [
      bienId,
      entiteId,
    ]);
    if (!bien.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable.');
    const plan = await client.query<{ code: string; libelle: string; unites_totales: string }>(
      `SELECT v.code, v.libelle, p.unites_totales::text
       FROM comptabilite.plan_amortissement p
       JOIN referentiel.valeur_referentiel v ON v.id = p.unite_oeuvre_id
       WHERE p.bien_id = $1 AND p.courant AND p.methode = 'UNITES_OEUVRE'
       ORDER BY (p.type_plan = 'COMPTABLE') DESC LIMIT 1`,
      [bienId],
    );
    const derniere = (await this.planCourant(client, bienId))?.derniere ?? null;
    const releves = await client.query<{ id: string; date_releve: Date; unites: string }>(
      `SELECT id, date_releve, unites::text FROM comptabilite.releve_unite_oeuvre
       WHERE bien_id = $1 ORDER BY date_releve DESC LIMIT 200`,
      [bienId],
    );
    const total = await client.query<{ s: string }>(
      `SELECT coalesce(sum(unites), 0)::text AS s FROM comptabilite.releve_unite_oeuvre WHERE bien_id = $1`,
      [bienId],
    );
    const p = plan.rows[0];
    return {
      unite: p ? { code: p.code, libelle: p.libelle } : null,
      unitesTotales: p ? String(Number(p.unites_totales)) : null,
      unitesConsommees: String(Number(total.rows[0]?.s ?? 0)),
      releves: releves.rows.map((r) => ({
        id: r.id,
        dateReleve: jour(r.date_releve),
        unites: String(Number(r.unites)),
        modifiable: !derniere || jour(r.date_releve) > derniere,
      })),
    };
  }
}
