import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { jour } from '../socle/jour.js';
import type { ConventionProrata, ModeArrondi } from './lineaire.js';

export const CONVENTIONS: readonly ConventionProrata[] = ['JOURS_REELS', 'TRENTE_360', 'MOIS_ENTIERS'];
export const MODES_ARRONDI: readonly ModeArrondi[] = [
  'DEMI_SUPERIEUR',
  'DEMI_PAIR',
  'INFERIEUR',
  'SUPERIEUR',
];

const DATE_EFFET = '2000-01-01';

export interface ReglesAmortissement {
  conventionProrata: ConventionProrata;
  conventionProrataFiscal: ConventionProrata | null;
  modeArrondi: ModeArrondi;
  dateEffet: string | null;
}

export interface EtatReglesAmortissement {
  /** Règles appliquées aux nouveaux plans ; `choisi` = false tant que l'organisation n'a rien validé. */
  courant: ReglesAmortissement & { choisi: boolean };
  /** Proposition en attente de validation par une autre personne. */
  enAttente: (ReglesAmortissement & { id: string; version: number; proposePar: string }) | null;
}

type Ligne = {
  id: string;
  convention_prorata: ConventionProrata | null;
  convention_prorata_fiscal: ConventionProrata | null;
  mode_arrondi: ModeArrondi | null;
  date_effet: Date;
  version: number;
  initie_par: string;
};

/**
 * Règles d'amortissement de l'organisation (convention de prorata, arrondi) : proposées par une
 * personne, validées par une autre (RG-DRT-01), et appliquées aux plans créés ensuite.
 */
@Injectable()
export class ReglagesAmortissementService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async lire(entiteId: string): Promise<EtatReglesAmortissement> {
    return this.base.avecEntites([entiteId], async (client) => {
      const valide = await client.query<Ligne>(
        `SELECT id, convention_prorata, convention_prorata_fiscal, mode_arrondi, date_effet, version, initie_par
         FROM referentiel.parametre_entite
         WHERE entite_id = $1 AND statut = 'VALIDE' AND date_effet <= current_date
         ORDER BY date_effet DESC LIMIT 1`,
        [entiteId],
      );
      const attente = await client.query<Ligne>(
        `SELECT id, convention_prorata, convention_prorata_fiscal, mode_arrondi, date_effet, version, initie_par
         FROM referentiel.parametre_entite
         WHERE entite_id = $1 AND statut = 'SOUMIS'
         ORDER BY cree_le DESC LIMIT 1`,
        [entiteId],
      );
      const v = valide.rows[0];
      const a = attente.rows[0];
      return {
        courant: {
          conventionProrata: v?.convention_prorata ?? 'MOIS_ENTIERS',
          conventionProrataFiscal: v?.convention_prorata_fiscal ?? null,
          modeArrondi: v?.mode_arrondi ?? 'DEMI_SUPERIEUR',
          dateEffet: v ? jour(v.date_effet) : null,
          choisi: !!v?.convention_prorata,
        },
        enAttente: a
          ? {
              id: a.id,
              version: a.version,
              proposePar: a.initie_par,
              conventionProrata: a.convention_prorata ?? 'MOIS_ENTIERS',
              conventionProrataFiscal: a.convention_prorata_fiscal,
              modeArrondi: a.mode_arrondi ?? 'DEMI_SUPERIEUR',
              dateEffet: jour(a.date_effet),
            }
          : null,
      };
    });
  }

  async proposer(
    entiteId: string,
    utilisateurId: string,
    regles: ReglesAmortissement,
    contexte: ContexteTrace,
  ): Promise<EtatReglesAmortissement> {
    await this.base.avecEntites([entiteId], async (client) => {
      // La dernière règle validée vaut pour tous les plans créés ensuite, quelle que soit la date de
      // mise en service du bien ; les plans existants gardent la leur (permanence des méthodes).
      const dateEffet = DATE_EFFET;
      // Une seule proposition à la fois : la précédente est écartée.
      await client.query(
        `UPDATE referentiel.parametre_entite
         SET statut = 'REJETE', motif = 'Remplacée par une nouvelle proposition',
             modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE entite_id = $1 AND statut = 'SOUMIS'`,
        [entiteId, utilisateurId],
      );
      const id = randomUUID();
      const modifs = {
        id,
        statut: 'SOUMIS',
        date_effet: dateEffet,
        convention_prorata: regles.conventionProrata,
        convention_prorata_fiscal: regles.conventionProrataFiscal,
        mode_arrondi: regles.modeArrondi,
        initie_par: utilisateurId,
        cree_par: utilisateurId,
        cree_le: new Date().toISOString(),
        valide_par: null,
        valide_le: null,
        motif: null,
        modifie_par: null,
        modifie_le: null,
        version: 1,
      };
      // Les autres réglages (TVA, comptes, plans actifs…) sont repris du réglage en vigueur.
      const copie = await client.query(
        `INSERT INTO referentiel.parametre_entite
         SELECT (jsonb_populate_record(NULL::referentiel.parametre_entite, to_jsonb(p) || $2::jsonb)).*
         FROM referentiel.parametre_entite p
         WHERE p.entite_id = $1 AND p.statut = 'VALIDE'
         ORDER BY p.date_effet DESC LIMIT 1`,
        [entiteId, JSON.stringify(modifs)],
      );
      if (copie.rowCount === 0) {
        await client.query(
          `INSERT INTO referentiel.parametre_entite
             (id, entite_id, date_effet, convention_prorata, convention_prorata_fiscal, mode_arrondi,
              statut, initie_par, cree_par, version)
           VALUES ($1,$2,$3::date,$4,$5,$6,'SOUMIS',$7,$7,1)`,
          [
            id,
            entiteId,
            dateEffet,
            regles.conventionProrata,
            regles.conventionProrataFiscal,
            regles.modeArrondi,
            utilisateurId,
          ],
        );
      }
      await this.journal.insererCreation(
        client,
        entiteId,
        utilisateurId,
        'parametre_entite',
        id,
        regles,
        contexte,
      );
    });
    return this.lire(entiteId);
  }

  async valider(
    entiteId: string,
    id: string,
    version: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<EtatReglesAmortissement> {
    await this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<Ligne & { statut: string; date_effet: Date }>(
        `SELECT id, statut, initie_par, version, date_effet, convention_prorata, convention_prorata_fiscal, mode_arrondi
         FROM referentiel.parametre_entite WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
      const p = r.rows[0];
      if (!p) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Proposition introuvable.');
      if (p.version !== version) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (p.statut !== 'SOUMIS') {
        throw new ErreurMetier('TRANSITION_INTERDITE', `Statut « ${p.statut} » non validable.`);
      }
      if (p.initie_par === utilisateurId) {
        throw new ErreurMetier(
          'SEPARATION_DES_TACHES',
          'Une autre personne que l’auteur de la proposition doit la valider (RG-DRT-01).',
          { regle: 'RG-DRT-01' },
        );
      }
      await client.query(
        `UPDATE referentiel.parametre_entite
         SET statut = 'REMPLACE', modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE entite_id = $1 AND statut = 'VALIDE'`,
        [entiteId, utilisateurId],
      );
      await client.query(
        `UPDATE referentiel.parametre_entite
         SET statut = 'VALIDE', valide_par = $2, valide_le = now(),
             modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, utilisateurId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'parametre_entite',
        id,
        { statut: 'SOUMIS' },
        { statut: 'VALIDE' },
        contexte,
        'Validation des règles d’amortissement',
      );
    });
    return this.lire(entiteId);
  }
}
