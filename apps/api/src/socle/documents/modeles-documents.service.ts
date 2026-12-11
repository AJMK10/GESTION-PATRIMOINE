import { Inject, Injectable } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../audit/journal.service.js';
import { BaseDeDonnees } from '../base-de-donnees.service.js';
import { controlerGabarit, empreinteContenu, envelopper, rendreGabarit } from './gabarits.js';
import {
  CHEMINS_VARIABLES,
  donneesExemple,
  GABARITS_STANDARD,
  LIBELLES_TYPES,
  TYPES_DOCUMENTS,
  type TypeDocument,
  VARIABLES_DOCUMENTS,
} from './types-documents.js';

export interface ModeleDocument {
  id: string;
  code: TypeDocument;
  libelle: string;
  numeroVersion: number;
  statut: 'BROUILLON' | 'VALIDE' | 'REMPLACE';
  gabarit: string;
  initiePar: string;
  initieParNom: string | null;
  validePar: string | null;
  valideParNom: string | null;
  valideLe: string | null;
  creeLe: string;
  version: number;
}

export interface TypeDocumentResume {
  code: TypeDocument;
  libelle: string;
  enVigueur: { id: string; numeroVersion: number; valideLe: string | null } | null;
  brouillon: { id: string; numeroVersion: number; initieParNom: string | null } | null;
}

export interface GabaritEnVigueur {
  gabarit: string;
  /** Libellé de traçabilité : « CODE v3 » ou « CODE standard ». */
  reference: string;
}

interface LigneModele {
  id: string;
  code: string;
  libelle: string;
  numero_version: number;
  statut: ModeleDocument['statut'];
  gabarit: string;
  initie_par: string;
  initie_par_nom: string | null;
  valide_par: string | null;
  valide_par_nom: string | null;
  valide_le: Date | null;
  cree_le: Date;
  version: number;
}

const SELECT_MODELE = `
  SELECT m.id, m.code, m.libelle, m.numero_version, m.statut, m.gabarit, m.initie_par, m.valide_par,
         m.valide_le, m.cree_le, m.version,
         nullif(trim(coalesce(ai.prenoms, '') || ' ' || coalesce(ai.nom, '')), '') AS initie_par_nom,
         nullif(trim(coalesce(av.prenoms, '') || ' ' || coalesce(av.nom, '')), '') AS valide_par_nom
  FROM document.modele_document m
  LEFT JOIN identite.utilisateur ui ON ui.id = m.initie_par
  LEFT JOIN referentiel.agent ai ON ai.id = ui.agent_id
  LEFT JOIN identite.utilisateur uv ON uv.id = m.valide_par
  LEFT JOIN referentiel.agent av ON av.id = uv.agent_id`;

function versModele(r: LigneModele): ModeleDocument {
  return {
    id: r.id,
    code: r.code as TypeDocument,
    libelle: r.libelle,
    numeroVersion: r.numero_version,
    statut: r.statut,
    gabarit: r.gabarit,
    initiePar: r.initie_par,
    initieParNom: r.initie_par_nom,
    validePar: r.valide_par,
    valideParNom: r.valide_par_nom,
    valideLe: r.valide_le ? r.valide_le.toISOString() : null,
    creeLe: r.cree_le.toISOString(),
    version: r.version,
  };
}

export function estTypeDocument(code: string): code is TypeDocument {
  return (TYPES_DOCUMENTS as readonly string[]).includes(code);
}

/**
 * Modèles de documents personnalisables par organisation (WKF-04, F-WKF-03, US-093) :
 * versionnés, proposés par l'administrateur fonctionnel puis validés par un autre utilisateur
 * (Q-109, séparation des tâches) ; le gabarit standard s'applique tant qu'aucun modèle n'est validé.
 */
@Injectable()
export class ModelesDocumentsService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  catalogue(): {
    types: { code: TypeDocument; libelle: string; gabaritStandard: string }[];
    variables: typeof VARIABLES_DOCUMENTS;
  } {
    return {
      types: TYPES_DOCUMENTS.map((code) => ({
        code,
        libelle: LIBELLES_TYPES[code],
        gabaritStandard: GABARITS_STANDARD[code],
      })),
      variables: VARIABLES_DOCUMENTS,
    };
  }

  async types(entiteId: string): Promise<TypeDocumentResume[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<LigneModele>(
        `${SELECT_MODELE} WHERE m.entite_id = $1 AND m.statut IN ('VALIDE', 'BROUILLON')`,
        [entiteId],
      );
      return TYPES_DOCUMENTS.map((code) => {
        const valide = r.rows.find((x) => x.code === code && x.statut === 'VALIDE');
        const brouillon = r.rows.find((x) => x.code === code && x.statut === 'BROUILLON');
        return {
          code,
          libelle: LIBELLES_TYPES[code],
          enVigueur: valide
            ? {
                id: valide.id,
                numeroVersion: valide.numero_version,
                valideLe: valide.valide_le?.toISOString() ?? null,
              }
            : null,
          brouillon: brouillon
            ? {
                id: brouillon.id,
                numeroVersion: brouillon.numero_version,
                initieParNom: brouillon.initie_par_nom,
              }
            : null,
        };
      });
    });
  }

  async versions(entiteId: string, code: string): Promise<ModeleDocument[]> {
    if (!estTypeDocument(code)) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Type de document inconnu.');
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<LigneModele>(
        `${SELECT_MODELE} WHERE m.entite_id = $1 AND m.code = $2 ORDER BY m.numero_version DESC`,
        [entiteId, code],
      );
      return r.rows.map(versModele);
    });
  }

  async lire(entiteId: string, id: string): Promise<ModeleDocument> {
    return this.base.avecEntites([entiteId], (client) => this.lireAvec(client, entiteId, id));
  }

  private async lireAvec(
    client: PoolClient,
    entiteId: string,
    id: string,
    verrou = false,
  ): Promise<ModeleDocument> {
    if (verrou) {
      await client.query(
        `SELECT 1 FROM document.modele_document WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
        [entiteId, id],
      );
    }
    const r = await client.query<LigneModele>(`${SELECT_MODELE} WHERE m.entite_id = $1 AND m.id = $2`, [
      entiteId,
      id,
    ]);
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Modèle de document introuvable.');
    return versModele(r.rows[0]);
  }

  /** Nouvelle version en brouillon, à partir du gabarit fourni (ou du modèle en vigueur, sinon du standard). */
  async creerBrouillon(
    entiteId: string,
    utilisateurId: string,
    demande: { code: string; libelle?: string; gabarit?: string },
    contexte: ContexteTrace,
  ): Promise<ModeleDocument> {
    const code = demande.code;
    if (!estTypeDocument(code)) throw new ErreurMetier('REQUETE_INVALIDE', 'Type de document inconnu.');
    return this.base.avecEntites([entiteId], async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('modele_document:' || $1 || ':' || $2))`, [
        entiteId,
        code,
      ]);
      const existants = await client.query<{ statut: string; numero_version: number; gabarit: string }>(
        `SELECT statut, numero_version, gabarit FROM document.modele_document WHERE entite_id = $1 AND code = $2
         ORDER BY numero_version DESC`,
        [entiteId, code],
      );
      if (existants.rows.some((x) => x.statut === 'BROUILLON')) {
        throw new ErreurMetier('DOUBLON', 'Une version en brouillon existe déjà pour ce type de document.');
      }
      const enVigueur = existants.rows.find((x) => x.statut === 'VALIDE');
      const gabarit = demande.gabarit ?? enVigueur?.gabarit ?? GABARITS_STANDARD[code];
      controlerGabarit(gabarit, CHEMINS_VARIABLES);
      const numero = (existants.rows[0]?.numero_version ?? 0) + 1;
      const r = await client.query<{ id: string }>(
        `INSERT INTO document.modele_document
           (entite_id, code, libelle, numero_version, gabarit, statut, initie_par, cree_par, version)
         VALUES ($1,$2,$3,$4,$5,'BROUILLON',$6,$6,1) RETURNING id`,
        [entiteId, code, demande.libelle?.trim() || LIBELLES_TYPES[code], numero, gabarit, utilisateurId],
      );
      const id = r.rows[0]!.id;
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'modele_document',
        id,
        null,
        { code, numeroVersion: numero, statut: 'BROUILLON' },
        contexte,
        'Nouvelle version de modèle de document',
      );
      return this.lireAvec(client, entiteId, id);
    });
  }

  async modifierBrouillon(
    entiteId: string,
    id: string,
    version: number,
    utilisateurId: string,
    demande: { libelle?: string; gabarit?: string },
    contexte: ContexteTrace,
  ): Promise<ModeleDocument> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.lireAvec(client, entiteId, id, true);
      if (avant.version !== version)
        throw new ErreurMetier('VERSION_PERIMEE', 'Le modèle a été modifié entre-temps.');
      if (avant.statut !== 'BROUILLON') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Seule une version en brouillon peut être modifiée.');
      }
      const gabarit = demande.gabarit ?? avant.gabarit;
      controlerGabarit(gabarit, CHEMINS_VARIABLES);
      await client.query(
        `UPDATE document.modele_document SET libelle = $3, gabarit = $4, modifie_par = $5
         WHERE entite_id = $1 AND id = $2`,
        [entiteId, id, demande.libelle?.trim() || avant.libelle, gabarit, utilisateurId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'modele_document',
        id,
        { libelle: avant.libelle, tailleGabarit: avant.gabarit.length },
        { libelle: demande.libelle ?? avant.libelle, tailleGabarit: gabarit.length },
        contexte,
        'Modification du brouillon de modèle',
      );
      return this.lireAvec(client, entiteId, id);
    });
  }

  async abandonnerBrouillon(
    entiteId: string,
    id: string,
    version: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<void> {
    await this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.lireAvec(client, entiteId, id, true);
      if (avant.version !== version)
        throw new ErreurMetier('VERSION_PERIMEE', 'Le modèle a été modifié entre-temps.');
      if (avant.statut !== 'BROUILLON') {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Seule une version en brouillon peut être abandonnée.',
        );
      }
      const utilise = await client.query(
        `SELECT 1 FROM document.document WHERE modele_document_id = $1 LIMIT 1`,
        [id],
      );
      if (utilise.rows[0])
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Ce modèle a déjà servi à produire un document.');
      await client.query(`DELETE FROM document.modele_document WHERE entite_id = $1 AND id = $2`, [
        entiteId,
        id,
      ]);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'modele_document',
        id,
        { code: avant.code, numeroVersion: avant.numeroVersion, statut: 'BROUILLON' },
        null,
        contexte,
        'Abandon du brouillon de modèle',
      );
    });
  }

  /** Validation par un autre utilisateur que l'auteur : la version devient le modèle en vigueur. */
  async valider(
    entiteId: string,
    id: string,
    version: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<ModeleDocument> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.lireAvec(client, entiteId, id, true);
      if (avant.version !== version)
        throw new ErreurMetier('VERSION_PERIMEE', 'Le modèle a été modifié entre-temps.');
      if (avant.statut !== 'BROUILLON') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Seule une version en brouillon peut être validée.');
      }
      if (avant.initiePar === utilisateurId) {
        throw new ErreurMetier(
          'SEPARATION_DES_TACHES',
          'L’auteur du modèle ne peut pas le valider lui-même.',
        );
      }
      controlerGabarit(avant.gabarit, CHEMINS_VARIABLES);
      await client.query(
        `UPDATE document.modele_document SET statut = 'REMPLACE', modifie_par = $3
         WHERE entite_id = $1 AND code = $2 AND statut = 'VALIDE'`,
        [entiteId, avant.code, utilisateurId],
      );
      await client.query(
        `UPDATE document.modele_document SET statut = 'VALIDE', valide_par = $3, valide_le = now(), modifie_par = $3
         WHERE entite_id = $1 AND id = $2`,
        [entiteId, id, utilisateurId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'modele_document',
        id,
        { statut: 'BROUILLON' },
        { statut: 'VALIDE', code: avant.code, numeroVersion: avant.numeroVersion },
        contexte,
        'Validation du modèle de document',
      );
      return this.lireAvec(client, entiteId, id);
    });
  }

  /** Aperçu d'un gabarit avec des données fictives (contrôle compris). */
  apercu(code: string, gabarit: string): { html: string } {
    if (!estTypeDocument(code)) throw new ErreurMetier('REQUETE_INVALIDE', 'Type de document inconnu.');
    controlerGabarit(gabarit, CHEMINS_VARIABLES);
    const corps = rendreGabarit(gabarit, donneesExemple(code));
    return {
      html: envelopper({
        titre: `Aperçu — ${LIBELLES_TYPES[code]}`,
        corps,
        empreinte: empreinteContenu(corps),
        modele: `${code} (aperçu)`,
        genereLe: new Date(),
      }),
    };
  }

  /** Gabarit applicable à la génération : modèle validé de l'organisation, sinon gabarit standard. */
  async gabaritEnVigueur(
    client: PoolClient,
    entiteId: string,
    code: TypeDocument,
  ): Promise<GabaritEnVigueur> {
    const r = await client.query<{ gabarit: string; numero_version: number }>(
      `SELECT gabarit, numero_version FROM document.modele_document
       WHERE entite_id = $1 AND code = $2 AND statut = 'VALIDE'
       ORDER BY numero_version DESC LIMIT 1`,
      [entiteId, code],
    );
    const m = r.rows[0];
    return m
      ? { gabarit: m.gabarit, reference: `${code} v${m.numero_version}` }
      : { gabarit: GABARITS_STANDARD[code], reference: `${code} standard` };
  }
}
