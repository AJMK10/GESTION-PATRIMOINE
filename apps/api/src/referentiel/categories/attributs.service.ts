import { Inject, Injectable } from '@nestjs/common';
import type { CreationDefinitionAttribut, DefinitionAttribut } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';

type TypeAttribut = 'TEXTE' | 'NOMBRE' | 'DATE' | 'BOOLEEN' | 'LISTE' | 'MONTANT' | 'FICHIER';

interface LigneAttribut {
  id: string;
  categorie_id: string;
  libelle: string;
  nom_technique: string;
  type_attribut: TypeAttribut;
  valeurs_possibles: unknown;
  obligatoire: boolean;
  valeur_defaut: unknown;
  format_regex: string | null;
  ordre: number;
  filtrable: boolean;
  actif: boolean;
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
}

/** Attributs dynamiques par catégorie, avec héritage de la branche (US-013, RG-T10). */
@Injectable()
export class AttributsService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async lister(entiteId: string, categorieId: string): Promise<DefinitionAttribut[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.assurerCategorie(client, entiteId, categorieId);
      const branche = await this.idsBranche(client, categorieId);
      const lignes = await client.query<LigneAttribut & { profondeur: number }>(
        `SELECT d.id, d.categorie_id, d.libelle, d.nom_technique, d.type_attribut, d.valeurs_possibles,
                d.obligatoire, d.valeur_defaut, d.format_regex, d.ordre, d.filtrable, d.actif, d.version,
                d.cree_le, d.cree_par, d.modifie_le, d.modifie_par,
                array_position($1::uuid[], d.categorie_id) AS profondeur
         FROM referentiel.definition_attribut d
         WHERE d.categorie_id = ANY($1::uuid[]) AND d.actif`,
        [branche],
      );
      // Un attribut défini plus près du nœud demandé masque celui du parent (même code).
      const parCode = new Map<string, DefinitionAttribut>();
      const tries = [...lignes.rows].sort((a, b) => a.profondeur - b.profondeur);
      for (const ligne of tries) {
        if (parCode.has(ligne.nom_technique)) continue;
        parCode.set(ligne.nom_technique, this.versDefinition(ligne, ligne.categorie_id !== categorieId));
      }
      return [...parCode.values()].sort(
        (a, b) => (a.ordre ?? 0) - (b.ordre ?? 0) || a.code.localeCompare(b.code),
      );
    });
  }

  async creer(
    entiteId: string,
    categorieId: string,
    utilisateurId: string,
    corps: CreationDefinitionAttribut,
    contexte: ContexteTrace,
  ): Promise<DefinitionAttribut> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.assurerCategorie(client, entiteId, categorieId);
      const code = this.normaliserCode(corps.code);
      if (corps.type === 'LISTE' && (!corps.valeursListe || corps.valeursListe.length === 0)) {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          'Les valeurs de liste sont obligatoires pour un attribut de type LISTE.',
        );
      }
      const branche = await this.idsBranche(client, categorieId);
      const conflit = await client.query(
        `SELECT 1 FROM referentiel.definition_attribut
         WHERE categorie_id = ANY($1::uuid[]) AND nom_technique = $2 AND actif`,
        [branche, code],
      );
      if (conflit.rowCount) {
        throw new ErreurMetier('DOUBLON', 'Ce nom technique existe déjà dans la branche de la catégorie.');
      }
      let creee: LigneAttribut;
      try {
        const resultat = await client.query<LigneAttribut>(
          `INSERT INTO referentiel.definition_attribut
             (entite_id, categorie_id, libelle, nom_technique, type_attribut, valeurs_possibles, obligatoire,
              valeur_defaut, format_regex, ordre, filtrable, cree_par)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8::jsonb,$9,$10,$11,$12)
           RETURNING *`,
          [
            entiteId,
            categorieId,
            corps.libelle.trim().slice(0, 80),
            code,
            corps.type,
            corps.valeursListe ? JSON.stringify(corps.valeursListe) : null,
            corps.obligatoire ?? false,
            corps.valeurParDefaut !== undefined ? JSON.stringify(corps.valeurParDefaut) : null,
            corps.format ?? null,
            corps.ordre ?? 0,
            corps.filtrable ?? true,
            utilisateurId,
          ],
        );
        creee = resultat.rows[0]!;
      } catch (erreur) {
        if (erreur instanceof Error && 'code' in erreur && erreur.code === '23505') {
          throw new ErreurMetier('DOUBLON', 'Ce nom technique existe déjà sur cette catégorie.');
        }
        throw erreur;
      }
      await this.rafraichirSchema(client, categorieId);
      const dto = this.versDefinition(creee, false);
      await this.journal.insererCreation(
        client,
        entiteId,
        utilisateurId,
        'definition_attribut',
        creee.id,
        dto,
        contexte,
      );
      return dto;
    });
  }

  async desactiver(
    entiteId: string,
    categorieId: string,
    attributId: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<DefinitionAttribut> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.assurerCategorie(client, entiteId, categorieId);
      const avant = await client.query<LigneAttribut>(
        `SELECT * FROM referentiel.definition_attribut
         WHERE id = $1 AND categorie_id = $2 AND entite_id = $3
         FOR UPDATE`,
        [attributId, categorieId, entiteId],
      );
      const ligne = avant.rows[0];
      if (!ligne) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Attribut introuvable.');
      if (!ligne.actif) throw new ErreurMetier('TRANSITION_INTERDITE', 'Cet attribut est déjà inactif.');
      if (ligne.version !== versionAttendue) {
        throw new ErreurMetier('VERSION_PERIMEE', 'Cet élément a été modifié entre-temps. Rechargez-le.');
      }
      await client.query(
        `UPDATE referentiel.definition_attribut
         SET actif = false, modifie_le = clock_timestamp(), modifie_par = $2, version = version + 1
         WHERE id = $1`,
        [attributId, utilisateurId],
      );
      await this.rafraichirSchema(client, categorieId);
      const apres = await client.query<LigneAttribut>(
        `SELECT * FROM referentiel.definition_attribut WHERE id = $1`,
        [attributId],
      );
      const dto = this.versDefinition(apres.rows[0]!, false);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'definition_attribut',
        attributId,
        this.versDefinition(ligne, false),
        dto,
        contexte,
        'Désactivation depuis l’interface',
      );
      return dto;
    });
  }

  private normaliserCode(code: string): string {
    const t = code.trim();
    if (!/^[a-z][a-zA-Z0-9]{0,62}$/.test(t)) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'Le code technique doit être en camelCase (lettre minuscule puis alphanumériques).',
      );
    }
    return t;
  }

  private async assurerCategorie(client: PoolClient, entiteId: string, categorieId: string): Promise<void> {
    const existe = await client.query(
      `SELECT 1 FROM referentiel.categorie WHERE id = $1 AND entite_id = $2`,
      [categorieId, entiteId],
    );
    if (!existe.rowCount) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Catégorie introuvable.');
  }

  /** Du nœud courant vers la racine : [categorie, parent, …, famille]. */
  private async idsBranche(client: PoolClient, categorieId: string): Promise<string[]> {
    const resultat = await client.query<{ id: string }>(
      `WITH RECURSIVE ascendants AS (
         SELECT id, parent_id, 0 AS rang FROM referentiel.categorie WHERE id = $1
         UNION ALL
         SELECT c.id, c.parent_id, a.rang + 1
         FROM referentiel.categorie c JOIN ascendants a ON c.id = a.parent_id
       )
       SELECT id FROM ascendants ORDER BY rang`,
      [categorieId],
    );
    return resultat.rows.map((r) => r.id);
  }

  private async rafraichirSchema(client: PoolClient, categorieId: string): Promise<void> {
    const attributs = await client.query<{
      nom_technique: string;
      type_attribut: string;
      obligatoire: boolean;
    }>(
      `SELECT nom_technique, type_attribut, obligatoire
       FROM referentiel.definition_attribut WHERE categorie_id = $1 AND actif`,
      [categorieId],
    );
    const properties: Record<string, unknown> = {};
    const required: string[] = [];
    for (const a of attributs.rows) {
      properties[a.nom_technique] = { type: typeJson(a.type_attribut) };
      if (a.obligatoire) required.push(a.nom_technique);
    }
    await client.query(
      `UPDATE referentiel.categorie SET schema_attributs = $2::jsonb, modifie_le = clock_timestamp() WHERE id = $1`,
      [categorieId, JSON.stringify({ type: 'object', properties, ...(required.length ? { required } : {}) })],
    );
  }

  private versDefinition(ligne: LigneAttribut, heritee: boolean): DefinitionAttribut {
    const valeursListe = Array.isArray(ligne.valeurs_possibles)
      ? (ligne.valeurs_possibles as string[])
      : undefined;
    const valeurParDefaut =
      ligne.valeur_defaut === null || ligne.valeur_defaut === undefined
        ? undefined
        : typeof ligne.valeur_defaut === 'string'
          ? ligne.valeur_defaut
          : JSON.stringify(ligne.valeur_defaut).replace(/^"|"$/g, '');
    return {
      id: ligne.id,
      categorieId: ligne.categorie_id,
      code: ligne.nom_technique,
      libelle: ligne.libelle,
      type: ligne.type_attribut === 'FICHIER' ? 'TEXTE' : (ligne.type_attribut as DefinitionAttribut['type']),
      obligatoire: ligne.obligatoire,
      ...(valeurParDefaut !== undefined ? { valeurParDefaut } : {}),
      ...(ligne.format_regex ? { format: ligne.format_regex } : {}),
      ...(valeursListe ? { valeursListe } : {}),
      filtrable: ligne.filtrable,
      ordre: ligne.ordre,
      heritee,
      statut: ligne.actif ? 'ACTIF' : 'INACTIF',
      version: ligne.version,
      creeLe: ligne.cree_le.toISOString(),
      creePar: ligne.cree_par,
      ...(ligne.modifie_le ? { modifieLe: ligne.modifie_le.toISOString() } : {}),
      ...(ligne.modifie_par ? { modifiePar: ligne.modifie_par } : {}),
    };
  }
}

function typeJson(type: string): string {
  switch (type) {
    case 'NOMBRE':
    case 'MONTANT':
      return 'number';
    case 'BOOLEEN':
      return 'boolean';
    default:
      return 'string';
  }
}
