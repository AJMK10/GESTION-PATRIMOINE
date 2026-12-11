import { Inject, Injectable } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';

export type Subvention = {
  id: string;
  bienId: string;
  codeBien: string;
  libelleBien: string;
  origine: string;
  organisme: string;
  compte: string;
  montant: string;
  dateOctroi: string;
  reference: string | null;
  cumulRepris: string;
  resteAReprendre: string;
  statut: string;
  version: number;
};

export type DeclarationSubvention = {
  origine: 'SUBVENTION_BAILLEUR' | 'SUBVENTION_ETAT' | 'AUTRE';
  organisme: string;
  compte: string;
  montant: string;
  dateOctroi: string;
  reference: string | null;
};

const SELECTION = `SELECT s.id, s.bien_id, b.code_bien, b.libelle AS libelle_bien, s.origine, s.organisme, s.compte,
         s.montant::text, s.date_octroi::text, s.reference, s.cumul_repris::text,
         (s.montant - s.cumul_repris)::text AS reste, s.statut, s.version
  FROM comptabilite.subvention_investissement s JOIN patrimoine.bien b ON b.id = s.bien_id`;

/**
 * Subventions d'investissement (AJ-01, SYSCOHADA révisé) : dons et legs sont enregistrés
 * automatiquement à l'entrée du bien ; les financements de bailleurs ou de l'État sont déclarés
 * par le comptable. La reprise au résultat suit l'amortissement (traitement de dotation validé).
 */
@Injectable()
export class SubventionsService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async lister(entiteId: string, bienId: string | null): Promise<Subvention[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<Record<string, unknown>>(
        `${SELECTION} WHERE s.entite_id = $1 AND ($2::uuid IS NULL OR s.bien_id = $2::uuid)
         ORDER BY s.date_octroi DESC, b.code_bien`,
        [entiteId, bienId],
      );
      return r.rows.map(mapper);
    });
  }

  async declarer(
    entiteId: string,
    bienId: string,
    d: DeclarationSubvention,
    acteurId: string,
    contexte: ContexteTrace,
  ): Promise<Subvention> {
    return this.base.avecEntites([entiteId], async (client) => {
      const bien = await client.query<{ valeur_origine: string | null; statut: string }>(
        `SELECT valeur_origine::text, statut FROM patrimoine.bien WHERE entite_id = $1 AND id = $2`,
        [entiteId, bienId],
      );
      if (!bien.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable.');
      if (bien.rows[0].statut === 'SORTI') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Le bien est sorti de l’actif.');
      }
      const deja = await client.query<{ total: string }>(
        `SELECT coalesce(sum(montant), 0)::text AS total FROM comptabilite.subvention_investissement
         WHERE bien_id = $1 AND statut <> 'ANNULEE'`,
        [bienId],
      );
      const valeur = Number(bien.rows[0].valeur_origine ?? 0);
      if (valeur > 0 && Number(deja.rows[0]!.total) + Number(d.montant) > valeur) {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          'Les subventions d’un bien ne peuvent pas dépasser sa valeur d’origine.',
        );
      }
      const r = await client.query<{ id: string }>(
        `INSERT INTO comptabilite.subvention_investissement
           (entite_id, bien_id, origine, organisme, compte, montant, date_octroi, reference, cree_par)
         VALUES ($1,$2,$3,$4,$5,$6::numeric,$7::date,$8,$9) RETURNING id`,
        [entiteId, bienId, d.origine, d.organisme, d.compte, d.montant, d.dateOctroi, d.reference, acteurId],
      );
      const id = r.rows[0]!.id;
      await this.journal.insererCreation(
        client,
        entiteId,
        acteurId,
        'subvention_investissement',
        id,
        d,
        contexte,
      );
      return mapper(
        (await client.query<Record<string, unknown>>(`${SELECTION} WHERE s.id = $1`, [id])).rows[0]!,
      );
    });
  }

  async annuler(
    entiteId: string,
    id: string,
    versionAttendue: number,
    motif: string,
    acteurId: string,
    contexte: ContexteTrace,
  ): Promise<Subvention> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{ statut: string; version: number; cumul_repris: string }>(
        `SELECT statut, version, cumul_repris::text FROM comptabilite.subvention_investissement
         WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
      const s = r.rows[0];
      if (!s) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Subvention introuvable.');
      if (s.version !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (s.statut !== 'ACTIVE' || Number(s.cumul_repris) > 0) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Seule une subvention active et encore jamais reprise au résultat peut être annulée.',
        );
      }
      await client.query(
        `UPDATE comptabilite.subvention_investissement
         SET statut = 'ANNULEE', modifie_par = $2, modifie_le = now(), version = version + 1 WHERE id = $1`,
        [id, acteurId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        acteurId,
        'subvention_investissement',
        id,
        { statut: 'ACTIVE' },
        { statut: 'ANNULEE' },
        contexte,
        motif,
      );
      return mapper(
        (await client.query<Record<string, unknown>>(`${SELECTION} WHERE s.id = $1`, [id])).rows[0]!,
      );
    });
  }
}

function mapper(r: Record<string, unknown>): Subvention {
  return {
    id: String(r['id']),
    bienId: String(r['bien_id']),
    codeBien: String(r['code_bien']),
    libelleBien: String(r['libelle_bien']),
    origine: String(r['origine']),
    organisme: String(r['organisme']),
    compte: String(r['compte']),
    montant: String(r['montant']),
    dateOctroi: String(r['date_octroi']),
    reference: r['reference'] != null ? String(r['reference']) : null,
    cumulRepris: String(r['cumul_repris']),
    resteAReprendre: String(r['reste']),
    statut: String(r['statut']),
    version: Number(r['version']),
  };
}
