import { Inject, Injectable } from '@nestjs/common';
import type { CreationValeurReferentiel, PageValeurReferentiel, ValeurReferentiel } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';

const TYPES = new Set([
  'MODE_ENTREE',
  'MODE_SORTIE',
  'TYPE_PIECE',
  'ETAT_PHYSIQUE',
  'MOTIF_MOUVEMENT',
  'MOTIF_TRANSFERT',
  'MOTIF_RESTITUTION',
  'MOTIF_REFORME',
  'MOTIF_ECART',
  'SOURCE_FINANCEMENT',
  'BAILLEUR',
  'UNITE',
  'UNITE_OEUVRE',
  'TYPE_LOCALISATION',
  'TYPE_DOCUMENT',
  'TYPE_ENGAGEMENT',
  'METHODE_ESTIMATION',
  'TYPE_PANNE',
]);

/** Alias OpenAPI → codes stockés (US-016). */
const ALIAS: Record<string, string> = {
  MODE_ACQUISITION: 'MODE_ENTREE',
  TYPE_SITE: 'TYPE_LOCALISATION',
};

interface LigneValeur {
  id: string;
  entite_id: string | null;
  type_referentiel: string;
  code: string;
  libelle: string;
  systeme: boolean;
  ordre: number;
  actif: boolean;
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
}

/** Listes de valeurs paramétrables (US-016, RG-T10). */
@Injectable()
export class ListesService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async lister(
    entiteId: string,
    typeBrut: string,
    filtres: { page: number; taille: number; q?: string; statut?: string },
  ): Promise<PageValeurReferentiel> {
    const type = this.normaliserType(typeBrut);
    return this.base.avecEntites([entiteId], async (client) => {
      const clauses = ['type_referentiel = $1', '(entite_id IS NULL OR entite_id = $2)'];
      const valeurs: unknown[] = [type, entiteId];
      if (filtres.statut === 'ACTIF') clauses.push('actif');
      if (filtres.statut === 'INACTIF') clauses.push('NOT actif');
      if (filtres.q) {
        valeurs.push(`%${filtres.q}%`);
        clauses.push(`(code ILIKE $${valeurs.length} OR libelle ILIKE $${valeurs.length})`);
      }
      const where = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM referentiel.valeur_referentiel WHERE ${where}`,
        valeurs,
      );
      valeurs.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const lignes = await client.query<LigneValeur>(
        `SELECT id, entite_id, type_referentiel, code, libelle, systeme, ordre, actif, version,
                cree_le, cree_par, modifie_le, modifie_par
         FROM referentiel.valeur_referentiel
         WHERE ${where}
         ORDER BY ordre, code
         LIMIT $${valeurs.length - 1} OFFSET $${valeurs.length}`,
        valeurs,
      );
      return {
        donnees: lignes.rows.map(versValeur),
        page: filtres.page,
        taille: filtres.taille,
        total: Number(total.rows[0]?.n ?? 0),
      };
    });
  }

  async creer(
    entiteId: string,
    typeBrut: string,
    utilisateurId: string,
    corps: CreationValeurReferentiel,
    contexte: ContexteTrace,
  ): Promise<ValeurReferentiel> {
    const type = this.normaliserType(typeBrut);
    return this.base.avecEntites([entiteId], async (client) => {
      const code = corps.code.trim().toUpperCase().slice(0, 30);
      if (!/^[A-Z0-9_]{1,60}$/.test(code)) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Code invalide (A-Z, 0-9, underscore).');
      }
      const systeme = await client.query(
        `SELECT 1 FROM referentiel.valeur_referentiel WHERE type_referentiel = $1 AND code = $2 AND systeme`,
        [type, code],
      );
      if (systeme.rowCount) {
        throw new ErreurMetier('DOUBLON', 'Ce code est réservé à une valeur système.');
      }
      let creee: LigneValeur;
      try {
        const r = await client.query<LigneValeur>(
          `INSERT INTO referentiel.valeur_referentiel
             (entite_id, type_referentiel, code, libelle, systeme, ordre, cree_par)
           VALUES ($1, $2, $3, $4, false, $5, $6) RETURNING *`,
          [entiteId, type, code, corps.libelle.trim().slice(0, 150), corps.ordre ?? 0, utilisateurId],
        );
        creee = r.rows[0]!;
      } catch (erreur) {
        if (erreur instanceof Error && 'code' in erreur && erreur.code === '23505') {
          throw new ErreurMetier('DOUBLON', 'Cette valeur existe déjà pour ce type.');
        }
        throw erreur;
      }
      const dto = versValeur(creee);
      await this.journal.insererCreation(
        client,
        entiteId,
        utilisateurId,
        'valeur_referentiel',
        creee.id,
        dto,
        contexte,
      );
      return dto;
    });
  }

  /** Modifie le libellé (code inchangé ; valeurs système autorisées — US-016). */
  async modifier(
    entiteId: string,
    typeBrut: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    libelle: string,
    contexte: ContexteTrace,
  ): Promise<ValeurReferentiel> {
    const type = this.normaliserType(typeBrut);
    const lib = libelle.trim().slice(0, 150);
    if (!lib) throw new ErreurMetier('REQUETE_INVALIDE', 'Le libellé est obligatoire.');
    return this.base.avecEntites([entiteId], async (client) => {
      // Pas de FOR UPDATE : les valeurs système (entite_id NULL) ne sont pas verrouillables (RLS).
      const ligne = await this.charger(client, entiteId, type, id, false);
      if (ligne.version !== versionAttendue) {
        throw new ErreurMetier('VERSION_PERIMEE', 'Cet élément a été modifié entre-temps. Rechargez-le.');
      }
      if (!ligne.actif) {
        throw new ErreurMetier('STATUT_NON_MODIFIABLE', 'Une valeur inactive ne peut plus être modifiée.');
      }
      const r = await client.query<LigneValeur>(
        `UPDATE referentiel.valeur_referentiel SET
           libelle = $2, modifie_le = clock_timestamp(), modifie_par = $3, version = version + 1
         WHERE id = $1 AND type_referentiel = $4 AND (entite_id IS NULL OR entite_id = $5)
         RETURNING *`,
        [id, lib, utilisateurId, type, entiteId],
      );
      if (!r.rows[0]) {
        throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Valeur introuvable ou non modifiable.');
      }
      const apres = r.rows[0];
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'valeur_referentiel',
        id,
        versValeur(ligne),
        versValeur(apres),
        contexte,
        'Modification du libellé',
      );
      return versValeur(apres);
    });
  }

  /** Refuse la désactivation d'une valeur système (scénario US-016 ; RLS Q-80). */
  async desactiver(
    entiteId: string,
    typeBrut: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<ValeurReferentiel> {
    const type = this.normaliserType(typeBrut);
    return this.base.avecEntites([entiteId], async (client) => {
      // Lecture sans verrou : les valeurs système (entite_id NULL) ne sont pas verrouillables (RLS).
      const ligne = await this.charger(client, entiteId, type, id, false);
      if (ligne.systeme) {
        throw new ErreurMetier(
          'STATUT_NON_MODIFIABLE',
          'Cette valeur est utilisée par le système et ne peut être désactivée.',
        );
      }
      if (ligne.version !== versionAttendue) {
        throw new ErreurMetier('VERSION_PERIMEE', 'Cet élément a été modifié entre-temps. Rechargez-le.');
      }
      await client.query(
        `UPDATE referentiel.valeur_referentiel SET
           actif = false, modifie_le = clock_timestamp(), modifie_par = $2, version = version + 1
         WHERE id = $1 AND entite_id = $3`,
        [id, utilisateurId, entiteId],
      );
      const apres = await this.charger(client, entiteId, type, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'valeur_referentiel',
        id,
        versValeur(ligne),
        versValeur(apres),
        contexte,
        'Désactivation',
      );
      return versValeur(apres);
    });
  }

  private normaliserType(typeBrut: string): string {
    const t = (ALIAS[typeBrut] ?? typeBrut).toUpperCase();
    if (!TYPES.has(t))
      throw new ErreurMetier('REQUETE_INVALIDE', `Type de référentiel inconnu : ${typeBrut}.`);
    return t;
  }

  private async charger(
    client: PoolClient,
    entiteId: string,
    type: string,
    id: string,
    pourMiseAJour = false,
  ): Promise<LigneValeur> {
    const r = await client.query<LigneValeur>(
      `SELECT id, entite_id, type_referentiel, code, libelle, systeme, ordre, actif, version,
              cree_le, cree_par, modifie_le, modifie_par
       FROM referentiel.valeur_referentiel
       WHERE id = $1 AND type_referentiel = $2 AND (entite_id IS NULL OR entite_id = $3)
       ${pourMiseAJour ? 'FOR UPDATE' : ''}`,
      [id, type, entiteId],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Valeur introuvable.');
    return r.rows[0];
  }
}

function versValeur(ligne: LigneValeur): ValeurReferentiel {
  return {
    id: ligne.id,
    typeReferentiel: ligne.type_referentiel,
    code: ligne.code,
    libelle: ligne.libelle,
    ordre: ligne.ordre,
    systeme: ligne.systeme,
    statut: ligne.actif ? 'ACTIF' : 'INACTIF',
    version: ligne.version,
    creeLe: ligne.cree_le.toISOString(),
    creePar: ligne.cree_par,
    ...(ligne.modifie_le ? { modifieLe: ligne.modifie_le.toISOString() } : {}),
    ...(ligne.modifie_par ? { modifiePar: ligne.modifie_par } : {}),
  };
}
