import { Inject, Injectable } from '@nestjs/common';
import type { ApercuMasqueCode, MasqueCode, ModificationMasqueCode } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';
import { NumerotationService } from '../../socle/numerotation/numerotation.service.js';

export type ContexteCodeBien = {
  categorieId: string;
  siteCode?: string;
  annee?: string;
};

export type EntreeHistoriqueMasque = {
  id: string;
  gabarit: string;
  dateEffet: string;
  statut: string;
  creeLe: string;
};

interface LigneMasque {
  id: string;
  entite_id: string;
  masque: string;
  date_effet: string;
  statut: 'BROUILLON' | 'SOUMIS' | 'VALIDE' | 'REJETE' | 'REMPLACE';
  initie_par: string;
  valide_par: string | null;
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
}

interface SegmentsCodes {
  entite: string;
  categorie: string;
  famille: string;
  site: string;
  annee: string;
}

const SELECT = `SELECT id, entite_id, masque, date_effet::text, statut, initie_par, valide_par,
       version, cree_le, cree_par, modifie_le, modifie_par
FROM referentiel.masque_code`;

const GABARIT_DEFAUT = '{ENTITE}-{CATEGORIE}-{ANNEE}-{SEQ:6}';

/** Code fourni par le client : espaces superflus retirés, 60 caractères au plus. */
export function normaliserCodeClient(code: string | null | undefined): string | null {
  const propre = String(code ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return propre || null;
}
const SEGMENTS = /\{(ENTITE|FAMILLE|CATEGORIE|SITE|ANNEE|SEQ:[1-9]\d?)\}/g;

/** Masque de codification des biens (US-018, RG-ADM-04). */
@Injectable()
export class MasqueCodeService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
  ) {}

  async lire(entiteId: string): Promise<MasqueCode> {
    return this.base.avecEntites([entiteId], async (client) => this.vue(client, entiteId));
  }

  async historique(entiteId: string): Promise<EntreeHistoriqueMasque[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<LigneMasque>(
        `${SELECT} WHERE entite_id = $1 AND statut IN ('VALIDE', 'REMPLACE', 'SOUMIS')
         ORDER BY cree_le DESC LIMIT 20`,
        [entiteId],
      );
      return r.rows.map((row) => ({
        id: row.id,
        gabarit: row.masque,
        dateEffet: row.date_effet,
        statut: row.statut,
        creeLe: row.cree_le.toISOString(),
      }));
    });
  }

  async proposer(
    entiteId: string,
    versionAttendue: number,
    utilisateurId: string,
    corps: ModificationMasqueCode,
    contexte: ContexteTrace,
  ): Promise<MasqueCode> {
    return this.base.avecEntites([entiteId], async (client) => {
      this.controlerGabarit(corps.gabarit);
      const avant = await this.vue(client, entiteId);
      if (avant.version !== versionAttendue) {
        throw new ErreurMetier('VERSION_PERIMEE', 'Le masque a été modifié entre-temps. Rechargez-le.');
      }
      const soumis = await this.chargerStatut(client, entiteId, 'SOUMIS');
      if (soumis) {
        await client.query(
          `UPDATE referentiel.masque_code SET
             masque = $2, date_effet = $3::date, initie_par = $4,
             modifie_le = clock_timestamp(), modifie_par = $4, version = version + 1
           WHERE id = $1`,
          [soumis.id, corps.gabarit.trim().slice(0, 100), corps.dateEffet, utilisateurId],
        );
      } else {
        await client.query(
          `INSERT INTO referentiel.masque_code
             (entite_id, masque, date_effet, statut, initie_par, cree_par)
           VALUES ($1, $2, $3::date, 'SOUMIS', $4, $4)`,
          [entiteId, corps.gabarit.trim().slice(0, 100), corps.dateEffet, utilisateurId],
        );
      }
      const apres = await this.vue(client, entiteId);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'masque_code',
        entiteId,
        avant,
        apres,
        contexte,
        corps.motif,
      );
      return apres;
    });
  }

  async valider(
    entiteId: string,
    versionAttendue: number,
    utilisateurId: string,
    commentaire: string | undefined,
    contexte: ContexteTrace,
  ): Promise<MasqueCode> {
    return this.base.avecEntites([entiteId], async (client) => {
      const soumis = await this.chargerStatut(client, entiteId, 'SOUMIS', true);
      if (!soumis) throw new ErreurMetier('TRANSITION_INTERDITE', 'Aucun masque en attente de validation.');
      if (soumis.version !== versionAttendue) {
        throw new ErreurMetier('VERSION_PERIMEE', 'Le masque a été modifié entre-temps. Rechargez-le.');
      }
      if (soumis.initie_par === utilisateurId) {
        throw new ErreurMetier('SEPARATION_DES_TACHES', 'L’auteur du masque ne peut pas le valider.', {
          regle: 'RG-DRT-01',
        });
      }
      await client.query(
        `UPDATE referentiel.masque_code
         SET statut = 'REMPLACE', modifie_le = clock_timestamp(), modifie_par = $2, version = version + 1
         WHERE entite_id = $1 AND statut = 'VALIDE'`,
        [entiteId, utilisateurId],
      );
      await client.query(
        `UPDATE referentiel.masque_code
         SET statut = 'VALIDE', valide_par = $2, valide_le = clock_timestamp(),
             modifie_le = clock_timestamp(), modifie_par = $2, version = version + 1
         WHERE id = $1`,
        [soumis.id, utilisateurId],
      );
      const apres = await this.vue(client, entiteId);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'masque_code',
        soumis.id,
        { statut: 'SOUMIS' },
        apres,
        contexte,
        commentaire ?? 'Validation du masque',
      );
      return apres;
    });
  }

  async apercu(entiteId: string, gabarit: string, categorieId?: string): Promise<ApercuMasqueCode> {
    return this.base.avecEntites([entiteId], async (client) => {
      this.controlerGabarit(gabarit);
      const segments = await this.resoudreSegments(client, entiteId, {
        categorieId: categorieId ?? '',
        siteCode: 'SIEGE',
      });
      const cle = this.cleSequence(segments);
      const largeur = this.largeurSeq(gabarit);
      const seq = await client.query<{ n: string }>(
        `SELECT coalesce(dernier_numero, 0)::text AS n FROM socle.sequence_numerotation
         WHERE entite_id = $1 AND type_numero = 'CODE_BIEN' AND cle_periode = $2`,
        [entiteId, cle],
      );
      const prochain = String(Number(seq.rows[0]?.n ?? 0) + 1).padStart(largeur, '0');
      return { gabarit, exemple: this.rendreGabarit(gabarit, segments, prochain) };
    });
  }

  /**
   * Génère un code_bien selon le masque VALIDE en vigueur (US-018 / RG-ADM-04).
   * À appeler dans la même transaction que l’INSERT du bien.
   */
  async genererCodeBien(client: PoolClient, entiteId: string, ctx: ContexteCodeBien): Promise<string> {
    if (!ctx.categorieId) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Catégorie obligatoire pour générer le code bien.');
    }
    const gabarit = await this.gabaritEnVigueur(client, entiteId);
    this.controlerGabarit(gabarit);
    const segments = await this.resoudreSegments(client, entiteId, ctx);
    const cle = this.cleSequence(segments);
    const largeur = this.largeurSeq(gabarit);

    // Après migration de clé de séquence, les premiers numéros peuvent déjà exister :
    // on avance jusqu’à trouver un code libre (borne haute de sécurité).
    for (let essai = 0; essai < 50; essai++) {
      const seq = await this.numeros.prochain(client, entiteId, 'CODE_BIEN', cle);
      const codeBien = this.rendreGabarit(gabarit, segments, seq.padStart(largeur, '0'));
      const collision = await client.query(
        `SELECT 1 FROM patrimoine.bien WHERE entite_id = $1 AND code_bien = $2 LIMIT 1`,
        [entiteId, codeBien],
      );
      if (!collision.rows[0]) return codeBien;
    }
    throw new ErreurMetier(
      'CONFLIT',
      'Impossible d’attribuer un code bien unique après plusieurs tentatives.',
      { regle: 'RG-ADM-04' },
    );
  }

  /**
   * Code propre au client (étiquettes déjà posées, ancien logiciel) : repris tel quel comme code du
   * bien s'il n'est pas déjà utilisé dans l'entité (comparaison sans tenir compte des majuscules).
   * Renvoie le code nettoyé, ou null s'il est vide ou déjà pris.
   */
  async codeClientLibre(
    client: PoolClient,
    entiteId: string,
    code: string | null | undefined,
  ): Promise<string | null> {
    const propre = normaliserCodeClient(code);
    if (!propre) return null;
    const pris = await client.query(
      `SELECT 1 FROM patrimoine.bien WHERE entite_id = $1 AND upper(code_bien) = upper($2) LIMIT 1`,
      [entiteId, propre],
    );
    return pris.rows[0] ? null : propre;
  }

  private async gabaritEnVigueur(client: PoolClient, entiteId: string): Promise<string> {
    const r = await client.query<{ masque: string }>(
      `SELECT masque FROM referentiel.masque_code
       WHERE entite_id = $1 AND statut = 'VALIDE' AND date_effet <= current_date
       ORDER BY date_effet DESC, cree_le DESC
       LIMIT 1`,
      [entiteId],
    );
    return r.rows[0]?.masque ?? GABARIT_DEFAUT;
  }

  private cleSequence(segments: SegmentsCodes): string {
    return `${segments.entite}|${segments.categorie}|${segments.annee}`;
  }

  private largeurSeq(gabarit: string): number {
    const seqMatch = gabarit.match(/\{SEQ:([1-9]\d?)\}/);
    return Number(seqMatch?.[1] ?? 6);
  }

  private rendreGabarit(gabarit: string, segments: SegmentsCodes, seqPadded: string): string {
    return gabarit
      .replaceAll('{ENTITE}', segments.entite)
      .replaceAll('{FAMILLE}', segments.famille)
      .replaceAll('{CATEGORIE}', segments.categorie)
      .replaceAll('{SITE}', segments.site)
      .replaceAll('{ANNEE}', segments.annee)
      .replace(/\{SEQ:[1-9]\d?\}/, seqPadded);
  }

  private async resoudreSegments(
    client: PoolClient,
    entiteId: string,
    ctx: ContexteCodeBien,
  ): Promise<SegmentsCodes> {
    const entite = await client.query<{ code: string }>(`SELECT code FROM referentiel.entite WHERE id = $1`, [
      entiteId,
    ]);
    if (!entite.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Entité introuvable.');

    let categorie = 'CAT';
    let famille = 'FAM';
    if (ctx.categorieId) {
      const cat = await client.query<{ code: string; parent_id: string | null }>(
        `SELECT code, parent_id FROM referentiel.categorie WHERE id = $1 AND entite_id = $2`,
        [ctx.categorieId, entiteId],
      );
      if (!cat.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Catégorie introuvable.');
      categorie = cat.rows[0].code;
      if (cat.rows[0].parent_id) {
        const parent = await client.query<{ code: string; parent_id: string | null }>(
          `SELECT code, parent_id FROM referentiel.categorie WHERE id = $1`,
          [cat.rows[0].parent_id],
        );
        if (parent.rows[0]?.parent_id) {
          const fam = await client.query<{ code: string }>(
            `SELECT code FROM referentiel.categorie WHERE id = $1`,
            [parent.rows[0].parent_id],
          );
          famille = fam.rows[0]?.code ?? parent.rows[0].code;
        } else {
          famille = parent.rows[0]?.code ?? famille;
        }
      }
    }

    return {
      entite: entite.rows[0].code,
      categorie,
      famille,
      site: (ctx.siteCode ?? 'SIEGE').trim() || 'SIEGE',
      annee: ctx.annee ?? String(new Date().getFullYear()),
    };
  }

  private controlerGabarit(gabarit: string): void {
    const t = gabarit.trim();
    if (!t) throw new ErreurMetier('REQUETE_INVALIDE', 'Le gabarit est obligatoire.');
    if (t.length > 100) throw new ErreurMetier('REQUETE_INVALIDE', 'Gabarit trop long (100 caractères max).');
    const seq = [...t.matchAll(/\{SEQ:([1-9]\d?)\}/g)];
    if (seq.length === 0) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Le masque doit contenir un segment {SEQ:n}.');
    }
    if (seq.length > 1) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Le masque ne doit contenir qu’un seul segment {SEQ:n}.');
    }
    const n = Number(seq[0]![1]);
    if (n < 4 || n > 8) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'La longueur de séquence doit être entre 4 et 8.');
    }
    const sansSeq = t.replace(/\{SEQ:[1-9]\d?\}/g, '');
    const invalides = sansSeq
      .match(/\{[^}]+\}/g)
      ?.filter((s) => !['{ENTITE}', '{FAMILLE}', '{CATEGORIE}', '{SITE}', '{ANNEE}'].includes(s));
    if (invalides?.length) {
      throw new ErreurMetier('REQUETE_INVALIDE', `Segment inconnu : ${invalides[0]}.`);
    }
    void SEGMENTS;
  }

  private async vue(client: PoolClient, entiteId: string): Promise<MasqueCode> {
    const valide = await this.chargerStatut(client, entiteId, 'VALIDE');
    const soumis = await this.chargerStatut(client, entiteId, 'SOUMIS');
    if (!valide && !soumis) {
      // Aucun enregistrement : gabarit de secours (même que la génération).
      return {
        entiteId,
        gabarit: GABARIT_DEFAUT,
        dateEffet: new Date().toISOString().slice(0, 10),
        statutValidation: 'EN_VIGUEUR',
        gabaritPropose: null,
        version: 0,
        creeLe: new Date(0).toISOString(),
        creePar: 'systeme',
      };
    }
    const reference = soumis ?? valide!;
    return {
      entiteId,
      gabarit: (valide ?? soumis)!.masque,
      dateEffet: (valide ?? soumis)!.date_effet,
      statutValidation: soumis ? 'EN_ATTENTE_VALIDATION' : 'EN_VIGUEUR',
      gabaritPropose: soumis && valide ? soumis.masque : soumis && !valide ? soumis.masque : null,
      version: reference.version,
      creeLe: reference.cree_le.toISOString(),
      creePar: reference.cree_par,
      ...(reference.modifie_le ? { modifieLe: reference.modifie_le.toISOString() } : {}),
      ...(reference.modifie_par ? { modifiePar: reference.modifie_par } : {}),
    };
  }

  private async chargerStatut(
    client: PoolClient,
    entiteId: string,
    statut: 'VALIDE' | 'SOUMIS',
    pourMiseAJour = false,
  ): Promise<LigneMasque | null> {
    const r = await client.query<LigneMasque>(
      `${SELECT} WHERE entite_id = $1 AND statut = $2
       ORDER BY date_effet DESC, cree_le DESC LIMIT 1
       ${pourMiseAJour ? 'FOR UPDATE' : ''}`,
      [entiteId, statut],
    );
    return r.rows[0] ?? null;
  }
}
