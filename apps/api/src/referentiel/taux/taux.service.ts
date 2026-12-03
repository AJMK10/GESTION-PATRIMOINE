import { Inject, Injectable } from '@nestjs/common';
import type { CreationTauxChange, PageTauxChange, TauxChange } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';

/** Parité fixe EUR/XOF (Q-24). */
const PARITE_EUR_XOF = '655.957';

interface LigneTaux {
  id: string;
  entite_id: string;
  devise_source: string;
  devise_cible: string;
  date_taux: string;
  taux: string;
  origine: 'SAISIE' | 'IMPORT' | 'PARITE_FIXE';
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
}

/** Taux de change par devise et date (US-016, Q-24). */
@Injectable()
export class TauxService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async lister(
    entiteId: string,
    codeDevise: string,
    filtres: { page: number; taille: number; du?: string; au?: string; aLaDate?: string },
  ): Promise<PageTauxChange> {
    const source = codeDevise.toUpperCase();
    return this.base.avecEntites([entiteId], async (client) => {
      await this.assurerDevise(client, source);
      if (filtres.aLaDate) {
        const ligne = await this.tauxALaDate(client, entiteId, source, filtres.aLaDate);
        return {
          donnees: ligne ? [versTaux(ligne)] : [],
          page: 1,
          taille: 1,
          total: ligne ? 1 : 0,
        };
      }
      const clauses = ['entite_id = $1', 'devise_source = $2'];
      const valeurs: unknown[] = [entiteId, source];
      if (filtres.du) {
        valeurs.push(filtres.du);
        clauses.push(`date_taux >= $${valeurs.length}::date`);
      }
      if (filtres.au) {
        valeurs.push(filtres.au);
        clauses.push(`date_taux <= $${valeurs.length}::date`);
      }
      const where = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM referentiel.taux_change WHERE ${where}`,
        valeurs,
      );
      valeurs.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const lignes = await client.query<LigneTaux>(
        `SELECT id, entite_id, devise_source, devise_cible, date_taux::text, taux::text, origine, version,
                cree_le, cree_par, modifie_le, modifie_par
         FROM referentiel.taux_change
         WHERE ${where}
         ORDER BY date_taux DESC
         LIMIT $${valeurs.length - 1} OFFSET $${valeurs.length}`,
        valeurs,
      );
      return {
        donnees: lignes.rows.map(versTaux),
        page: filtres.page,
        taille: filtres.taille,
        total: Number(total.rows[0]?.n ?? 0),
      };
    });
  }

  async saisir(
    entiteId: string,
    codeDevise: string,
    utilisateurId: string,
    corps: CreationTauxChange,
    contexte: ContexteTrace,
  ): Promise<TauxChange> {
    const source = codeDevise.toUpperCase();
    const cible = corps.deviseCible.toUpperCase();
    return this.base.avecEntites([entiteId], async (client) => {
      await this.assurerDevise(client, source);
      await this.assurerDevise(client, cible);
      if (source === cible)
        throw new ErreurMetier('REQUETE_INVALIDE', 'Les devises source et cible doivent différer.');
      const taux = Number(corps.taux);
      if (!Number.isFinite(taux) || taux <= 0) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Le taux doit être un nombre strictement positif.');
      }
      const origine =
        (source === 'EUR' && cible === 'XOF') || (source === 'XOF' && cible === 'EUR')
          ? 'PARITE_FIXE'
          : 'SAISIE';
      const tauxRetenu =
        origine === 'PARITE_FIXE' && source === 'EUR' && cible === 'XOF'
          ? PARITE_EUR_XOF
          : String(corps.taux);
      let creee: LigneTaux;
      try {
        const r = await client.query<LigneTaux>(
          `INSERT INTO referentiel.taux_change
             (entite_id, devise_source, devise_cible, date_taux, taux, origine, cree_par)
           VALUES ($1, $2, $3, $4::date, $5, $6, $7)
           RETURNING id, entite_id, devise_source, devise_cible, date_taux::text, taux::text, origine, version,
                     cree_le, cree_par, modifie_le, modifie_par`,
          [entiteId, source, cible, corps.date, tauxRetenu, origine, utilisateurId],
        );
        creee = r.rows[0]!;
      } catch (erreur) {
        if (erreur instanceof Error && 'code' in erreur && erreur.code === '23505') {
          throw new ErreurMetier('DOUBLON', 'Un taux existe déjà pour cette devise et cette date.');
        }
        throw erreur;
      }
      const dto = versTaux(creee);
      await this.journal.insererCreation(
        client,
        entiteId,
        utilisateurId,
        'taux_change',
        creee.id,
        dto,
        contexte,
      );
      return dto;
    });
  }

  private async tauxALaDate(
    client: PoolClient,
    entiteId: string,
    source: string,
    date: string,
  ): Promise<LigneTaux | null> {
    const r = await client.query<LigneTaux>(
      `SELECT id, entite_id, devise_source, devise_cible, date_taux::text, taux::text, origine, version,
              cree_le, cree_par, modifie_le, modifie_par
       FROM referentiel.taux_change
       WHERE entite_id = $1 AND devise_source = $2 AND date_taux <= $3::date
       ORDER BY date_taux DESC LIMIT 1`,
      [entiteId, source, date],
    );
    return r.rows[0] ?? null;
  }

  private async assurerDevise(client: PoolClient, code: string): Promise<void> {
    const r = await client.query(`SELECT 1 FROM referentiel.devise WHERE code = $1 AND actif`, [code]);
    if (!r.rowCount) throw new ErreurMetier('RESSOURCE_INTROUVABLE', `Devise ${code} introuvable.`);
  }
}

function versTaux(ligne: LigneTaux): TauxChange {
  return {
    id: ligne.id,
    deviseSource: ligne.devise_source as TauxChange['deviseSource'],
    deviseCible: ligne.devise_cible as TauxChange['deviseCible'],
    date: ligne.date_taux,
    taux: ligne.taux,
    source: ligne.origine,
    version: ligne.version,
    creeLe: ligne.cree_le.toISOString(),
    creePar: ligne.cree_par,
    ...(ligne.modifie_le ? { modifieLe: ligne.modifie_le.toISOString() } : {}),
    ...(ligne.modifie_par ? { modifiePar: ligne.modifie_par } : {}),
  };
}
