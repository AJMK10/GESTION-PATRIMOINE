import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { Import, PageImport, RapportImport, TacheAsynchrone, TypeImport } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../audit/journal.service.js';
import { BaseDeDonnees } from '../base-de-donnees.service.js';
import { champ, type LigneCsv } from './csv.js';
import { analyserTableau } from './tableau.js';
import { prochainMatricule } from '../../referentiel/agents/matricule.js';

type ModeApi = 'A_BLANC' | 'DEFINITIF';
type ModeDb = 'SIMULATION' | 'DEFINITIF';
type StatutDb = 'TELEVERSE' | 'CONTROLE' | 'EN_VALIDATION' | 'VALIDE' | 'INTEGRE' | 'REJETE' | 'ANNULE';
type TypeDb =
  | 'REFERENTIEL'
  | 'AGENT'
  | 'LOCALISATION'
  | 'STRUCTURE'
  | 'CATEGORIE'
  | 'FOURNISSEUR'
  | 'BIEN_REPRISE'
  | 'BALANCE'
  | 'RELEVE_UNITE_OEUVRE'
  | 'TAUX_CHANGE';

interface LigneLot {
  id: string;
  entite_id: string;
  type_import: TypeDb;
  nom_fichier: string;
  empreinte_sha256: string;
  nb_lignes: number;
  nb_valides: number;
  nb_rejets: number;
  mode: ModeDb;
  statut: StatutDb;
  totaux_controle: { typeApi?: TypeImport; tacheId?: string; [k: string]: unknown };
  initie_par: string;
  integre_le: Date | null;
  cree_le: Date;
  cree_par: string;
  version: number;
}

interface Rejet {
  numero_ligne: number;
  colonne: string | null;
  code_erreur: string;
  message: string;
  valeur: string | null;
}

const TYPES_SUPPORTES: ReadonlySet<TypeImport> = new Set([
  'AGENTS',
  'STRUCTURES',
  'LOCALISATIONS',
  'FOURNISSEURS',
]);

const VERS_DB: Record<TypeImport, TypeDb> = {
  STRUCTURES: 'STRUCTURE',
  LOCALISATIONS: 'LOCALISATION',
  CATEGORIES: 'CATEGORIE',
  ATTRIBUTS: 'CATEGORIE',
  FOURNISSEURS: 'FOURNISSEUR',
  MARQUES: 'FOURNISSEUR',
  MODELES: 'FOURNISSEUR',
  AGENTS: 'AGENT',
  UTILISATEURS: 'AGENT',
  VALEURS_REFERENTIEL: 'REFERENTIEL',
  TAUX_CHANGE: 'TAUX_CHANGE',
  COMMANDES: 'REFERENTIEL',
};

const NIVEAUX_STRUCTURE = new Set(['ENTITE', 'DIRECTION', 'SERVICE', 'SOUS_SERVICE']);
const NIVEAUX_LOCALISATION = new Set(['PAYS', 'REGION', 'VILLE', 'SITE', 'BATIMENT', 'ETAGE', 'LOCAL']);
const PARENTS_LOC: Record<string, readonly string[]> = {
  REGION: ['PAYS'],
  VILLE: ['REGION', 'PAYS'],
  SITE: ['VILLE', 'REGION', 'PAYS'],
  BATIMENT: ['SITE'],
  ETAGE: ['BATIMENT', 'SITE'],
  LOCAL: ['ETAGE', 'BATIMENT', 'SITE'],
};

/** Imports de référentiels (US-019, EF-REF-07, RG-T09). */
@Injectable()
export class ImportsService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}

  async lister(
    entiteId: string,
    filtres: { page: number; taille: number; type?: TypeImport },
  ): Promise<PageImport> {
    return this.base.avecEntites([entiteId], async (client) => {
      const clauses = ['entite_id = $1'];
      const valeurs: unknown[] = [entiteId];
      if (filtres.type) {
        valeurs.push(VERS_DB[filtres.type]);
        clauses.push(`type_import = $${valeurs.length}`);
        valeurs.push(filtres.type);
        clauses.push(`totaux_controle->>'typeApi' = $${valeurs.length}`);
      }
      const where = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM socle.import_lot WHERE ${where}`,
        valeurs,
      );
      valeurs.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const lignes = await client.query<LigneLot>(
        `SELECT id, entite_id, type_import, nom_fichier, empreinte_sha256, nb_lignes, nb_valides, nb_rejets,
                mode, statut, totaux_controle, initie_par, integre_le, cree_le, cree_par, version
         FROM socle.import_lot WHERE ${where}
         ORDER BY cree_le DESC
         LIMIT $${valeurs.length - 1} OFFSET $${valeurs.length}`,
        valeurs,
      );
      return {
        donnees: lignes.rows.map(versImport),
        page: filtres.page,
        taille: filtres.taille,
        total: Number(total.rows[0]?.n ?? 0),
      };
    });
  }

  async lire(entiteId: string, id: string): Promise<Import> {
    return this.base.avecEntites([entiteId], async (client) =>
      versImport(await this.chargerLot(client, entiteId, id)),
    );
  }

  async rapport(entiteId: string, id: string): Promise<RapportImport> {
    return this.base.avecEntites([entiteId], async (client) => {
      const lot = await this.chargerLot(client, entiteId, id);
      const rejets = await client.query<Rejet>(
        `SELECT numero_ligne, colonne, code_erreur, message, valeur
         FROM socle.import_rejet WHERE lot_id = $1 ORDER BY numero_ligne, colonne`,
        [lot.id],
      );
      return {
        importId: lot.id,
        nombreLignes: lot.nb_lignes,
        lignesValides: lot.nb_valides,
        rejets: rejets.rows.map((r) => ({
          ligne: r.numero_ligne,
          ...(r.colonne ? { colonne: r.colonne } : {}),
          ...(r.valeur ? { valeur: r.valeur } : {}),
          code: r.code_erreur as RapportImport['rejets'][number]['code'],
          message: r.message,
        })),
      };
    });
  }

  async lancer(
    entiteId: string,
    utilisateurId: string,
    depot: { fichier: Buffer; nomFichier: string; type: TypeImport; mode: ModeApi },
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<TacheAsynchrone> {
    if (!TYPES_SUPPORTES.has(depot.type)) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        `Le type d’import « ${depot.type} » n’est pas pris en charge pour l’instant.`,
      );
    }
    const nom = depot.nomFichier.toLowerCase();
    if (!nom.endsWith('.csv') && !nom.endsWith('.xlsx') && !nom.endsWith('.xls') && !nom.endsWith('.xml')) {
      throw new ErreurMetier('FICHIER_REFUSE', 'Formats acceptés : CSV, XLS, XLSX.');
    }
    const empreinte = createHash('sha256').update(depot.fichier).digest('hex');
    const empreinteRequete = createHash('sha256')
      .update(`${depot.type}|${depot.mode}|${empreinte}`)
      .digest('hex');

    return this.base.avecEntites([entiteId], async (client) => {
      const rejouee = await this.debutIdempotence(
        client,
        utilisateurId,
        cleIdempotence,
        entiteId,
        'POST /api/v1/imports',
        empreinteRequete,
      );
      if (rejouee) return rejouee as TacheAsynchrone;

      try {
        const { lignes } = analyserTableau(depot.fichier, depot.nomFichier);
        if (lignes.length === 0) {
          throw new ErreurMetier('FICHIER_REFUSE', 'Le fichier ne contient aucune ligne de données.');
        }
        if (lignes.length > 50_000) {
          throw new ErreurMetier(
            'IMPORT_TROP_VOLUMINEUX',
            'La limite est de 50 000 lignes par fichier (Q-44).',
            {
              regle: 'Q-44',
            },
          );
        }

        const typeDb = VERS_DB[depot.type];
        let lot: LigneLot;
        if (depot.mode === 'A_BLANC') {
          lot = await this.preparerSimulation(
            client,
            entiteId,
            utilisateurId,
            typeDb,
            depot,
            empreinte,
            lignes,
          );
        } else {
          lot = await this.preparerDefinitif(
            client,
            entiteId,
            utilisateurId,
            typeDb,
            depot,
            empreinte,
            lignes,
          );
        }

        const tache = await this.creerTache(client, entiteId, utilisateurId, lot.id);
        lot = await this.mettreTache(client, lot, tache.id);

        await this.executer(client, entiteId, utilisateurId, lot, lignes, contexte);
        const tacheFinale = await this.lireTacheInterne(client, entiteId, tache.id);
        await this.terminerIdempotence(client, utilisateurId, cleIdempotence, 202, tacheFinale);
        return tacheFinale;
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async lireTache(entiteId: string, id: string): Promise<TacheAsynchrone> {
    return this.base.avecEntites([entiteId], async (client) => this.lireTacheInterne(client, entiteId, id));
  }

  async listerTaches(
    entiteId: string,
    filtres: { page: number; taille: number },
  ): Promise<{ donnees: TacheAsynchrone[]; page: number; taille: number; total: number }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const count = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM socle.tache_asynchrone WHERE entite_id = $1`,
        [entiteId],
      );
      const lignes = await client.query<{
        id: string;
        entite_id: string;
        type_tache: string;
        statut: string;
        progression: number;
        resultat: { message?: string; importId?: string } | null;
        demande_par: string;
        demande_le: Date;
        demarre_le: Date | null;
        termine_le: Date | null;
      }>(
        `SELECT id, entite_id, type_tache, statut, progression, resultat, demande_par, demande_le, demarre_le, termine_le
         FROM socle.tache_asynchrone WHERE entite_id = $1
         ORDER BY demande_le DESC LIMIT $2 OFFSET $3`,
        [entiteId, filtres.taille, (filtres.page - 1) * filtres.taille],
      );
      return {
        donnees: lignes.rows.map(versTache),
        page: filtres.page,
        taille: filtres.taille,
        total: Number(count.rows[0]?.n ?? 0),
      };
    });
  }

  private async preparerSimulation(
    client: PoolClient,
    entiteId: string,
    utilisateurId: string,
    typeDb: TypeDb,
    depot: { fichier: Buffer; nomFichier: string; type: TypeImport; mode: ModeApi },
    empreinte: string,
    lignes: LigneCsv[],
  ): Promise<LigneLot> {
    const existant = await client.query<LigneLot>(
      `SELECT id, entite_id, type_import, nom_fichier, empreinte_sha256, nb_lignes, nb_valides, nb_rejets,
              mode, statut, totaux_controle, initie_par, integre_le, cree_le, cree_par, version
       FROM socle.import_lot
       WHERE entite_id = $1 AND type_import = $2 AND empreinte_sha256 = $3
         AND statut NOT IN ('REJETE', 'ANNULE')
       FOR UPDATE`,
      [entiteId, typeDb, empreinte],
    );
    if (existant.rows[0]) {
      const lot = existant.rows[0]!;
      if (lot.statut === 'INTEGRE') {
        throw new ErreurMetier('LOT_DEJA_INTEGRE', 'Ce fichier a déjà été intégré.');
      }
      await client.query(`DELETE FROM socle.import_rejet WHERE lot_id = $1`, [lot.id]);
      await client.query(`DELETE FROM socle.import_ligne WHERE lot_id = $1`, [lot.id]);
      await this.insererLignes(client, entiteId, lot.id, lignes);
      const maj = await client.query<LigneLot>(
        `UPDATE socle.import_lot
         SET nom_fichier = $2, nb_lignes = $3, nb_valides = 0, nb_rejets = 0, mode = 'SIMULATION',
             statut = 'TELEVERSE', totaux_controle = jsonb_build_object('typeApi', $4::text),
             modifie_par = $5, modifie_le = now(), version = version + 1
         WHERE id = $1
         RETURNING id, entite_id, type_import, nom_fichier, empreinte_sha256, nb_lignes, nb_valides, nb_rejets,
                   mode, statut, totaux_controle, initie_par, integre_le, cree_le, cree_par, version`,
        [lot.id, depot.nomFichier.slice(0, 255), lignes.length, depot.type, utilisateurId],
      );
      return maj.rows[0]!;
    }

    const cree = await client.query<LigneLot>(
      `INSERT INTO socle.import_lot
         (entite_id, type_import, nom_fichier, empreinte_sha256, nb_lignes, mode, statut, totaux_controle, initie_par, cree_par)
       VALUES ($1, $2, $3, $4, $5, 'SIMULATION', 'TELEVERSE', jsonb_build_object('typeApi', $6::text), $7, $7)
       RETURNING id, entite_id, type_import, nom_fichier, empreinte_sha256, nb_lignes, nb_valides, nb_rejets,
                 mode, statut, totaux_controle, initie_par, integre_le, cree_le, cree_par, version`,
      [entiteId, typeDb, depot.nomFichier.slice(0, 255), empreinte, lignes.length, depot.type, utilisateurId],
    );
    const lot = cree.rows[0]!;
    await this.insererLignes(client, entiteId, lot.id, lignes);
    return lot;
  }

  private async preparerDefinitif(
    client: PoolClient,
    entiteId: string,
    utilisateurId: string,
    typeDb: TypeDb,
    depot: { fichier: Buffer; nomFichier: string; type: TypeImport; mode: ModeApi },
    empreinte: string,
    lignes: LigneCsv[],
  ): Promise<LigneLot> {
    const existant = await client.query<LigneLot>(
      `SELECT id, entite_id, type_import, nom_fichier, empreinte_sha256, nb_lignes, nb_valides, nb_rejets,
              mode, statut, totaux_controle, initie_par, integre_le, cree_le, cree_par, version
       FROM socle.import_lot
       WHERE entite_id = $1 AND type_import = $2 AND empreinte_sha256 = $3
         AND statut NOT IN ('REJETE', 'ANNULE')
       FOR UPDATE`,
      [entiteId, typeDb, empreinte],
    );
    const lot = existant.rows[0];
    if (!lot || lot.statut !== 'CONTROLE') {
      const autre = await client.query<{ empreinte_sha256: string; statut: string }>(
        `SELECT empreinte_sha256, statut FROM socle.import_lot
         WHERE entite_id = $1 AND type_import = $2 AND statut = 'CONTROLE'
         ORDER BY cree_le DESC LIMIT 1`,
        [entiteId, typeDb],
      );
      if (autre.rows[0] && autre.rows[0]!.empreinte_sha256 !== empreinte) {
        throw new ErreurMetier(
          'FICHIER_REFUSE',
          'Le fichier a changé depuis le contrôle : relancez le contrôle.',
          { regle: 'RG-T09' },
        );
      }
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'Le chargement n’est possible qu’après un contrôle à blanc du même fichier.',
        { regle: 'RG-T09' },
      );
    }
    if (lot.nb_rejets > 0) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'Des rejets subsistent : corrigez le fichier ou relancez le contrôle. L’option « lignes valides seulement » n’est pas encore exposée dans l’API (À CONFIRMER).',
        { regle: 'RG-T09' },
      );
    }
    void utilisateurId;
    void lignes;
    void depot;
    const maj = await client.query<LigneLot>(
      `UPDATE socle.import_lot
       SET mode = 'DEFINITIF', statut = 'TELEVERSE', modifie_le = now(), version = version + 1
       WHERE id = $1
       RETURNING id, entite_id, type_import, nom_fichier, empreinte_sha256, nb_lignes, nb_valides, nb_rejets,
                 mode, statut, totaux_controle, initie_par, integre_le, cree_le, cree_par, version`,
      [lot.id],
    );
    return maj.rows[0]!;
  }

  private async executer(
    client: PoolClient,
    entiteId: string,
    utilisateurId: string,
    lot: LigneLot,
    lignes: LigneCsv[],
    contexte: ContexteTrace,
  ): Promise<void> {
    const typeApi = (lot.totaux_controle.typeApi ?? 'AGENTS') as TypeImport;
    await client.query(
      `UPDATE socle.tache_asynchrone SET statut = 'EN_COURS', demarre_le = now(), progression = 10 WHERE id = $1`,
      [lot.totaux_controle.tacheId],
    );

    if (lot.mode === 'SIMULATION' || lot.statut === 'TELEVERSE') {
      await client.query(`DELETE FROM socle.import_rejet WHERE lot_id = $1`, [lot.id]);
      const rejets = await this.controler(client, entiteId, typeApi, lignes);
      for (const r of rejets) {
        await client.query(
          `INSERT INTO socle.import_rejet (entite_id, lot_id, numero_ligne, colonne, code_erreur, message, valeur)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [entiteId, lot.id, r.numero_ligne, r.colonne, r.code_erreur, r.message, r.valeur],
        );
      }
      const rejetees = new Set(rejets.map((r) => r.numero_ligne));
      for (const ligne of lignes) {
        const statut = rejetees.has(ligne.numero) ? 'REJETE' : 'VALIDE';
        await client.query(
          `UPDATE socle.import_ligne SET statut = $2 WHERE lot_id = $1 AND numero_ligne = $3`,
          [lot.id, statut, ligne.numero],
        );
      }
      const nbRejets = rejetees.size;
      const nbValides = lignes.length - nbRejets;
      await client.query(
        `UPDATE socle.import_lot
         SET nb_valides = $2, nb_rejets = $3, statut = 'CONTROLE', modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [lot.id, nbValides, nbRejets],
      );

      if (lot.mode === 'DEFINITIF') {
        if (nbRejets > 0) {
          await client.query(
            `UPDATE socle.import_lot SET statut = 'REJETE', modifie_le = now(), version = version + 1 WHERE id = $1`,
            [lot.id],
          );
          await this.cloreTache(client, lot.totaux_controle.tacheId!, 'EN_ECHEC', 100, {
            message: 'Import refusé : rejets bloquants.',
            importId: lot.id,
          });
          return;
        }
        await this.integrer(client, entiteId, utilisateurId, typeApi, lot.id, lignes, contexte);
        await client.query(
          `UPDATE socle.import_lot
           SET statut = 'INTEGRE', integre_le = now(), nb_valides = $2, nb_rejets = 0,
               modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [lot.id, lignes.length],
        );
        await client.query(`UPDATE socle.import_ligne SET statut = 'INTEGRE' WHERE lot_id = $1`, [lot.id]);
        await this.journal.insererModification(
          client,
          entiteId,
          utilisateurId,
          'import_lot',
          lot.id,
          { statut: 'CONTROLE' },
          { statut: 'INTEGRE', nbLignes: lignes.length },
          contexte,
          'Chargement définitif',
        );
      }
    }

    const lotFinal = await this.chargerLot(client, entiteId, lot.id);
    await this.cloreTache(client, lot.totaux_controle.tacheId!, 'TERMINEE', 100, {
      message:
        lotFinal.nb_rejets > 0
          ? `Contrôle terminé : ${lotFinal.nb_valides} valides, ${lotFinal.nb_rejets} rejets.`
          : lotFinal.statut === 'INTEGRE'
            ? `Chargement terminé : ${lotFinal.nb_valides} lignes.`
            : `Contrôle terminé : ${lotFinal.nb_valides} lignes valides.`,
      importId: lot.id,
    });
  }

  private async controler(
    client: PoolClient,
    entiteId: string,
    type: TypeImport,
    lignes: LigneCsv[],
  ): Promise<Rejet[]> {
    switch (type) {
      case 'AGENTS':
        return this.controlerAgents(client, entiteId, lignes);
      case 'STRUCTURES':
        return this.controlerStructures(client, entiteId, lignes);
      case 'LOCALISATIONS':
        return this.controlerLocalisations(client, entiteId, lignes);
      case 'FOURNISSEURS':
        return this.controlerFournisseurs(client, entiteId, lignes);
      default:
        return lignes.map((l) => ({
          numero_ligne: l.numero,
          colonne: null,
          code_erreur: 'REQUETE_INVALIDE',
          message: `Type ${type} non supporté.`,
          valeur: null,
        }));
    }
  }

  private async integrer(
    client: PoolClient,
    entiteId: string,
    utilisateurId: string,
    type: TypeImport,
    lotId: string,
    lignes: LigneCsv[],
    contexte: ContexteTrace,
  ): Promise<void> {
    switch (type) {
      case 'AGENTS':
        await this.integrerAgents(client, entiteId, utilisateurId, lignes, contexte);
        break;
      case 'STRUCTURES':
        await this.integrerStructures(client, entiteId, utilisateurId, lignes, contexte);
        break;
      case 'LOCALISATIONS':
        await this.integrerLocalisations(client, entiteId, utilisateurId, lignes, contexte);
        break;
      case 'FOURNISSEURS':
        await this.integrerFournisseurs(client, entiteId, utilisateurId, lignes, contexte);
        break;
      default:
        throw new ErreurMetier('REQUETE_INVALIDE', `Type ${type} non supporté.`);
    }
    void lotId;
  }

  private async controlerAgents(client: PoolClient, entiteId: string, lignes: LigneCsv[]): Promise<Rejet[]> {
    const rejets: Rejet[] = [];
    const vus = new Set<string>();
    const structures = await client.query<{ id: string; code: string }>(
      `SELECT id, code FROM referentiel.structure WHERE entite_id = $1 AND statut = 'ACTIF'`,
      [entiteId],
    );
    const parCode = new Map(structures.rows.map((s) => [s.code.toUpperCase(), s.id]));
    const existants = await client.query<{ matricule: string }>(
      `SELECT matricule FROM referentiel.agent WHERE entite_id = $1`,
      [entiteId],
    );
    const matricules = new Set(existants.rows.map((a) => a.matricule.toUpperCase()));

    for (const ligne of lignes) {
      const matricule = champ(ligne.valeurs, 'matricule');
      const nom = champ(ligne.valeurs, 'nom');
      const prenoms = champ(ligne.valeurs, 'prenoms', 'prenom');
      const codeStructure = champ(ligne.valeurs, 'codestructure', 'structure', 'code_structure');
      // Matricule vide : il sera attribué au chargement.
      if (matricule && vus.has(matricule.toUpperCase())) {
        rejets.push(
          rejet(ligne.numero, 'matricule', 'DOUBLON', 'Matricule en double dans le fichier.', matricule),
        );
        continue;
      }
      vus.add(matricule.toUpperCase());
      if (matricules.has(matricule.toUpperCase())) {
        rejets.push(rejet(ligne.numero, 'matricule', 'DOUBLON', 'Ce matricule existe déjà.', matricule));
        continue;
      }
      if (!nom || !prenoms) {
        rejets.push(rejet(ligne.numero, 'nom', 'REQUETE_INVALIDE', 'Nom et prénoms obligatoires.', null));
        continue;
      }
      if (!codeStructure || !parCode.has(codeStructure.toUpperCase())) {
        rejets.push(
          rejet(
            ligne.numero,
            'codeStructure',
            'RESSOURCE_INTROUVABLE',
            'Structure inconnue.',
            codeStructure || null,
          ),
        );
      }
    }
    return rejets;
  }

  private async integrerAgents(
    client: PoolClient,
    entiteId: string,
    utilisateurId: string,
    lignes: LigneCsv[],
    contexte: ContexteTrace,
  ): Promise<void> {
    const structures = await client.query<{ id: string; code: string }>(
      `SELECT id, code FROM referentiel.structure WHERE entite_id = $1 AND statut = 'ACTIF'`,
      [entiteId],
    );
    const parCode = new Map(structures.rows.map((s) => [s.code.toUpperCase(), s.id]));
    // Les matricules fournis d'abord : un numéro attribué ne peut pas prendre celui d'une ligne suivante.
    const ordonnees = [...lignes].sort(
      (a, b) => Number(!champ(a.valeurs, 'matricule')) - Number(!champ(b.valeurs, 'matricule')),
    );
    for (const ligne of ordonnees) {
      const matricule = champ(ligne.valeurs, 'matricule') || (await prochainMatricule(client, entiteId));
      const nom = champ(ligne.valeurs, 'nom');
      const prenoms = champ(ligne.valeurs, 'prenoms', 'prenom');
      const codeStructure = champ(ligne.valeurs, 'codestructure', 'structure', 'code_structure');
      const fonction = champ(ligne.valeurs, 'fonction') || null;
      const email = champ(ligne.valeurs, 'emailprofessionnel', 'email') || null;
      const structureId = parCode.get(codeStructure.toUpperCase())!;
      const r = await client.query<{ id: string }>(
        `INSERT INTO referentiel.agent
           (entite_id, matricule, nom, prenoms, structure_id, fonction, email_professionnel, cree_par)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [
          entiteId,
          matricule.slice(0, 30),
          nom.slice(0, 100),
          prenoms.slice(0, 150),
          structureId,
          fonction,
          email,
          utilisateurId,
        ],
      );
      await this.journal.insererCreation(
        client,
        entiteId,
        utilisateurId,
        'agent',
        r.rows[0]!.id,
        { matricule, nom, prenoms },
        contexte,
      );
    }
  }

  private async controlerStructures(
    client: PoolClient,
    entiteId: string,
    lignes: LigneCsv[],
  ): Promise<Rejet[]> {
    const rejets: Rejet[] = [];
    const vus = new Set<string>();
    const existants = await client.query<{ code: string; niveau: string }>(
      `SELECT code, niveau FROM referentiel.structure WHERE entite_id = $1`,
      [entiteId],
    );
    const codesDb = new Map(existants.rows.map((s) => [s.code.toUpperCase(), s.niveau]));
    const codesFichier = new Map<string, { niveau: string; codeParent: string }>();

    for (const ligne of lignes) {
      const code = champ(ligne.valeurs, 'code');
      const libelle = champ(ligne.valeurs, 'libelle', 'nom');
      const niveau = champ(ligne.valeurs, 'niveau').toUpperCase();
      const codeParent = champ(ligne.valeurs, 'codeparent', 'parent');
      if (!code || !libelle || !niveau) {
        rejets.push(
          rejet(
            ligne.numero,
            'code',
            'REQUETE_INVALIDE',
            'code, libelle et niveau obligatoires.',
            code || null,
          ),
        );
        continue;
      }
      if (!NIVEAUX_STRUCTURE.has(niveau)) {
        rejets.push(
          rejet(ligne.numero, 'niveau', 'REQUETE_INVALIDE', 'Niveau de structure inconnu.', niveau),
        );
        continue;
      }
      if (vus.has(code.toUpperCase()) || codesDb.has(code.toUpperCase())) {
        rejets.push(rejet(ligne.numero, 'code', 'DOUBLON', 'Code de structure déjà présent.', code));
        continue;
      }
      vus.add(code.toUpperCase());
      codesFichier.set(code.toUpperCase(), { niveau, codeParent });
    }

    for (const ligne of lignes) {
      const code = champ(ligne.valeurs, 'code');
      if (!code || !codesFichier.has(code.toUpperCase())) continue;
      const { niveau, codeParent } = codesFichier.get(code.toUpperCase())!;
      if (niveau === 'ENTITE') continue;
      const parentNiveau = codeParent
        ? (codesFichier.get(codeParent.toUpperCase())?.niveau ?? codesDb.get(codeParent.toUpperCase()))
        : undefined;
      if (!codeParent || !parentNiveau) {
        rejets.push(
          rejet(ligne.numero, 'codeParent', 'RESSOURCE_INTROUVABLE', 'Parent inconnu.', codeParent || null),
        );
      }
    }
    return dedupeRejets(rejets);
  }

  private async integrerStructures(
    client: PoolClient,
    entiteId: string,
    utilisateurId: string,
    lignes: LigneCsv[],
    contexte: ContexteTrace,
  ): Promise<void> {
    const existants = await client.query<{ id: string; code: string; niveau: string }>(
      `SELECT id, code, niveau FROM referentiel.structure WHERE entite_id = $1`,
      [entiteId],
    );
    const parCode = new Map(existants.rows.map((s) => [s.code.toUpperCase(), s]));
    const restantes = [...lignes];
    let garde = restantes.length + 1;
    while (restantes.length > 0 && garde > 0) {
      garde -= 1;
      const avant = restantes.length;
      for (let i = restantes.length - 1; i >= 0; i -= 1) {
        const ligne = restantes[i]!;
        const code = champ(ligne.valeurs, 'code');
        const libelle = champ(ligne.valeurs, 'libelle', 'nom');
        const niveau = champ(ligne.valeurs, 'niveau').toUpperCase();
        const codeParent = champ(ligne.valeurs, 'codeparent', 'parent');
        const parent = codeParent ? parCode.get(codeParent.toUpperCase()) : undefined;
        if (niveau !== 'ENTITE' && !parent) continue;
        const r = await client.query<{ id: string }>(
          `INSERT INTO referentiel.structure
             (entite_id, parent_id, code, libelle, niveau, cree_par)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [entiteId, parent?.id ?? null, code.slice(0, 30), libelle.slice(0, 150), niveau, utilisateurId],
        );
        parCode.set(code.toUpperCase(), { id: r.rows[0]!.id, code, niveau });
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'structure',
          r.rows[0]!.id,
          { code, libelle, niveau },
          contexte,
        );
        restantes.splice(i, 1);
      }
      if (restantes.length === avant) break;
    }
    if (restantes.length > 0) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'Impossible d’intégrer toutes les structures (parents manquants).',
      );
    }
  }

  private async controlerLocalisations(
    client: PoolClient,
    entiteId: string,
    lignes: LigneCsv[],
  ): Promise<Rejet[]> {
    const rejets: Rejet[] = [];
    const vus = new Set<string>();
    const existants = await client.query<{ code: string; niveau: string }>(
      `SELECT code, niveau FROM referentiel.localisation WHERE entite_id = $1`,
      [entiteId],
    );
    const codesDb = new Map(existants.rows.map((l) => [l.code.toUpperCase(), l.niveau]));
    const codesFichier = new Map<string, { niveau: string; codeParent: string }>();

    for (const ligne of lignes) {
      const code = champ(ligne.valeurs, 'code');
      const libelle = champ(ligne.valeurs, 'libelle', 'nom');
      const niveau = champ(ligne.valeurs, 'niveau').toUpperCase();
      const codeParent = champ(ligne.valeurs, 'codeparent', 'parent');
      if (!code || !libelle || !niveau) {
        rejets.push(
          rejet(
            ligne.numero,
            'code',
            'REQUETE_INVALIDE',
            'code, libelle et niveau obligatoires.',
            code || null,
          ),
        );
        continue;
      }
      if (!NIVEAUX_LOCALISATION.has(niveau)) {
        rejets.push(
          rejet(ligne.numero, 'niveau', 'REQUETE_INVALIDE', 'Niveau de localisation inconnu.', niveau),
        );
        continue;
      }
      if (vus.has(code.toUpperCase()) || codesDb.has(code.toUpperCase())) {
        rejets.push(rejet(ligne.numero, 'code', 'DOUBLON', 'Code de localisation déjà présent.', code));
        continue;
      }
      vus.add(code.toUpperCase());
      codesFichier.set(code.toUpperCase(), { niveau, codeParent });
      if (niveau === 'SITE' && !champ(ligne.valeurs, 'typesite', 'type')) {
        rejets.push(
          rejet(ligne.numero, 'typeSite', 'REQUETE_INVALIDE', 'typeSite obligatoire pour un SITE.', null),
        );
      }
    }

    for (const ligne of lignes) {
      const code = champ(ligne.valeurs, 'code');
      if (!code || !codesFichier.has(code.toUpperCase())) continue;
      const { niveau, codeParent } = codesFichier.get(code.toUpperCase())!;
      if (niveau === 'PAYS') continue;
      const parentNiveau = codeParent
        ? (codesFichier.get(codeParent.toUpperCase())?.niveau ?? codesDb.get(codeParent.toUpperCase()))
        : undefined;
      if (!codeParent || !parentNiveau) {
        rejets.push(
          rejet(ligne.numero, 'codeParent', 'RESSOURCE_INTROUVABLE', 'Parent inconnu.', codeParent || null),
        );
      } else if (!PARENTS_LOC[niveau]?.includes(parentNiveau)) {
        rejets.push(
          rejet(
            ligne.numero,
            'codeParent',
            'REQUETE_INVALIDE',
            `Parent incompatible avec ${niveau}.`,
            codeParent,
          ),
        );
      }
    }
    return dedupeRejets(rejets);
  }

  private async integrerLocalisations(
    client: PoolClient,
    entiteId: string,
    utilisateurId: string,
    lignes: LigneCsv[],
    contexte: ContexteTrace,
  ): Promise<void> {
    const existants = await client.query<{
      id: string;
      code: string;
      niveau: string;
      site_id: string | null;
    }>(`SELECT id, code, niveau, site_id FROM referentiel.localisation WHERE entite_id = $1`, [entiteId]);
    const parCode = new Map(existants.rows.map((l) => [l.code.toUpperCase(), l]));
    const types = await client.query<{ id: string; code: string }>(
      `SELECT id, code FROM referentiel.valeur_referentiel
       WHERE type_referentiel = 'TYPE_LOCALISATION' AND (entite_id IS NULL OR entite_id = $1)`,
      [entiteId],
    );
    const typeParCode = new Map(types.rows.map((t) => [t.code.toUpperCase(), t.id]));
    const restantes = [...lignes];
    let garde = restantes.length + 1;
    while (restantes.length > 0 && garde > 0) {
      garde -= 1;
      const avant = restantes.length;
      for (let i = restantes.length - 1; i >= 0; i -= 1) {
        const ligne = restantes[i]!;
        const code = champ(ligne.valeurs, 'code');
        const libelle = champ(ligne.valeurs, 'libelle', 'nom');
        const niveau = champ(ligne.valeurs, 'niveau').toUpperCase();
        const codeParent = champ(ligne.valeurs, 'codeparent', 'parent');
        const parent = codeParent ? parCode.get(codeParent.toUpperCase()) : undefined;
        if (niveau !== 'PAYS' && !parent) continue;
        const typeSite = champ(ligne.valeurs, 'typesite', 'type');
        const typeId = niveau === 'SITE' ? (typeParCode.get(typeSite.toUpperCase()) ?? null) : null;
        const siteId =
          niveau === 'SITE'
            ? null
            : niveau === 'PAYS' || niveau === 'REGION' || niveau === 'VILLE'
              ? null
              : (parent?.site_id ?? (parent?.niveau === 'SITE' ? parent.id : null));
        const qr =
          niveau === 'LOCAL' ? `LOC-${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}` : null;
        const r = await client.query<{ id: string }>(
          `INSERT INTO referentiel.localisation
             (entite_id, parent_id, site_id, code, libelle, niveau, type_localisation_id, identifiant_qr, cree_par)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
          [
            entiteId,
            parent?.id ?? null,
            niveau === 'SITE' ? null : siteId,
            code.slice(0, 30),
            libelle.slice(0, 150),
            niveau,
            typeId,
            qr,
            utilisateurId,
          ],
        );
        const id = r.rows[0]!.id;
        if (niveau === 'SITE') {
          await client.query(`UPDATE referentiel.localisation SET site_id = $1 WHERE id = $1`, [id]);
          parCode.set(code.toUpperCase(), { id, code, niveau, site_id: id });
        } else {
          parCode.set(code.toUpperCase(), { id, code, niveau, site_id: siteId });
        }
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'localisation',
          id,
          { code, libelle, niveau },
          contexte,
        );
        restantes.splice(i, 1);
      }
      if (restantes.length === avant) break;
    }
    if (restantes.length > 0) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'Impossible d’intégrer toutes les localisations (parents manquants).',
      );
    }
  }

  private async controlerFournisseurs(
    client: PoolClient,
    _entiteId: string,
    lignes: LigneCsv[],
  ): Promise<Rejet[]> {
    const rejets: Rejet[] = [];
    const vus = new Set<string>();
    const existants = await client.query<{ code: string }>(`SELECT code FROM referentiel.fournisseur`);
    const codes = new Set(existants.rows.map((f) => f.code.toUpperCase()));
    for (const ligne of lignes) {
      const code = champ(ligne.valeurs, 'code');
      const raison = champ(ligne.valeurs, 'raisonsociale', 'libelle', 'nom');
      if (!code || !raison) {
        rejets.push(
          rejet(
            ligne.numero,
            'code',
            'REQUETE_INVALIDE',
            'code et raisonSociale obligatoires.',
            code || null,
          ),
        );
        continue;
      }
      if (vus.has(code.toUpperCase()) || codes.has(code.toUpperCase())) {
        rejets.push(rejet(ligne.numero, 'code', 'DOUBLON', 'Code fournisseur déjà présent.', code));
        continue;
      }
      vus.add(code.toUpperCase());
    }
    return rejets;
  }

  private async integrerFournisseurs(
    client: PoolClient,
    entiteId: string,
    utilisateurId: string,
    lignes: LigneCsv[],
    contexte: ContexteTrace,
  ): Promise<void> {
    const groupe = await client.query<{ groupe_id: string }>(
      `SELECT groupe_id FROM referentiel.entite WHERE id = $1`,
      [entiteId],
    );
    const groupeId = groupe.rows[0]!.groupe_id;
    for (const ligne of lignes) {
      const code = champ(ligne.valeurs, 'code');
      const raison = champ(ligne.valeurs, 'raisonsociale', 'libelle', 'nom');
      const nif = champ(ligne.valeurs, 'identifiantfiscal', 'nif') || null;
      const r = await client.query<{ id: string }>(
        `INSERT INTO referentiel.fournisseur (groupe_id, code, raison_sociale, identifiant_fiscal, cree_par)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [groupeId, code.slice(0, 30), raison.slice(0, 200), nif, utilisateurId],
      );
      await this.journal.insererCreation(
        client,
        entiteId,
        utilisateurId,
        'fournisseur',
        r.rows[0]!.id,
        { code, raisonSociale: raison },
        contexte,
      );
    }
  }

  private async insererLignes(
    client: PoolClient,
    entiteId: string,
    lotId: string,
    lignes: LigneCsv[],
  ): Promise<void> {
    for (const ligne of lignes) {
      await client.query(
        `INSERT INTO socle.import_ligne (entite_id, lot_id, numero_ligne, donnees)
         VALUES ($1, $2, $3, $4::jsonb)`,
        [entiteId, lotId, ligne.numero, JSON.stringify(ligne.valeurs)],
      );
    }
  }

  private async chargerLot(client: PoolClient, entiteId: string, id: string): Promise<LigneLot> {
    const r = await client.query<LigneLot>(
      `SELECT id, entite_id, type_import, nom_fichier, empreinte_sha256, nb_lignes, nb_valides, nb_rejets,
              mode, statut, totaux_controle, initie_par, integre_le, cree_le, cree_par, version
       FROM socle.import_lot WHERE entite_id = $1 AND id = $2`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Import introuvable.');
    return r.rows[0];
  }

  private async creerTache(client: PoolClient, entiteId: string, utilisateurId: string, importId: string) {
    const r = await client.query<{ id: string }>(
      `INSERT INTO socle.tache_asynchrone (entite_id, type_tache, parametres, demande_par)
       VALUES ($1, 'IMPORT', $2::jsonb, $3) RETURNING id`,
      [entiteId, JSON.stringify({ importId }), utilisateurId],
    );
    return { id: r.rows[0]!.id };
  }

  private async mettreTache(client: PoolClient, lot: LigneLot, tacheId: string): Promise<LigneLot> {
    const totaux = { ...lot.totaux_controle, tacheId };
    const r = await client.query<LigneLot>(
      `UPDATE socle.import_lot SET totaux_controle = $2::jsonb WHERE id = $1
       RETURNING id, entite_id, type_import, nom_fichier, empreinte_sha256, nb_lignes, nb_valides, nb_rejets,
                 mode, statut, totaux_controle, initie_par, integre_le, cree_le, cree_par, version`,
      [lot.id, JSON.stringify(totaux)],
    );
    return r.rows[0]!;
  }

  private async cloreTache(
    client: PoolClient,
    tacheId: string,
    statut: 'TERMINEE' | 'EN_ECHEC',
    progression: number,
    resultat: Record<string, unknown>,
  ): Promise<void> {
    await client.query(
      `UPDATE socle.tache_asynchrone
       SET statut = $2, progression = $3, resultat = $4::jsonb, termine_le = now()
       WHERE id = $1`,
      [tacheId, statut, progression, JSON.stringify(resultat)],
    );
  }

  private async lireTacheInterne(client: PoolClient, entiteId: string, id: string): Promise<TacheAsynchrone> {
    const r = await client.query<{
      id: string;
      entite_id: string;
      type_tache: string;
      statut: string;
      progression: number;
      resultat: { message?: string; importId?: string } | null;
      demande_par: string;
      demande_le: Date;
      demarre_le: Date | null;
      termine_le: Date | null;
    }>(
      `SELECT id, entite_id, type_tache, statut, progression, resultat, demande_par, demande_le, demarre_le, termine_le
       FROM socle.tache_asynchrone WHERE entite_id = $1 AND id = $2`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Tâche asynchrone introuvable.');
    return versTache(r.rows[0]);
  }

  private async debutIdempotence(
    client: PoolClient,
    utilisateurId: string,
    cle: string,
    entiteId: string,
    route: string,
    empreinte: string,
  ): Promise<unknown | null> {
    const existante = await client.query<{
      empreinte_requete: string;
      statut: string;
      reponse: unknown;
      code_http: number | null;
    }>(
      `SELECT empreinte_requete, statut, reponse, code_http FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`,
      [utilisateurId, cle],
    );
    if (existante.rows[0]) {
      const ligne = existante.rows[0]!;
      if (ligne.empreinte_requete !== empreinte) {
        throw new ErreurMetier(
          'CLE_IDEMPOTENCE_REUTILISEE',
          'Cette clé d’idempotence a déjà servi pour une autre requête.',
        );
      }
      if (ligne.statut === 'EN_COURS') {
        throw new ErreurMetier('REQUETE_IDEMPOTENTE_EN_COURS', 'La requête idempotente est encore en cours.');
      }
      return ligne.reponse;
    }
    await client.query(
      `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
       VALUES ($1, $2, $3, 'POST', $4, $5)`,
      [cle, utilisateurId, entiteId, route, empreinte],
    );
    return null;
  }

  private async terminerIdempotence(
    client: PoolClient,
    utilisateurId: string,
    cle: string,
    codeHttp: number,
    reponse: unknown,
  ): Promise<void> {
    await client.query(
      `UPDATE socle.cle_idempotence
       SET statut = 'TERMINE', code_http = $3, reponse = $4::jsonb
       WHERE utilisateur_id = $1 AND cle = $2`,
      [utilisateurId, cle, codeHttp, JSON.stringify(reponse)],
    );
  }
}

function rejet(
  numero: number,
  colonne: string | null,
  code: string,
  message: string,
  valeur: string | null,
): Rejet {
  return { numero_ligne: numero, colonne, code_erreur: code, message, valeur };
}

function dedupeRejets(rejets: Rejet[]): Rejet[] {
  const vus = new Set<string>();
  return rejets.filter((r) => {
    const cle = `${r.numero_ligne}|${r.colonne}|${r.code_erreur}`;
    if (vus.has(cle)) return false;
    vus.add(cle);
    return true;
  });
}

function versImport(lot: LigneLot): Import {
  const typeApi = (lot.totaux_controle.typeApi ?? 'AGENTS') as TypeImport;
  let statut: Import['statut'] = 'EN_ATTENTE';
  if (lot.statut === 'TELEVERSE' || lot.statut === 'EN_VALIDATION') statut = 'EN_COURS';
  else if (lot.statut === 'REJETE' || lot.statut === 'ANNULE') statut = 'ECHOUE';
  else if (lot.statut === 'CONTROLE' || lot.statut === 'INTEGRE' || lot.statut === 'VALIDE') {
    statut = lot.nb_rejets > 0 ? 'TERMINE_AVEC_REJETS' : 'TERMINE';
  }
  return {
    id: lot.id,
    entiteId: lot.entite_id,
    type: typeApi,
    mode: lot.mode === 'SIMULATION' ? 'A_BLANC' : 'DEFINITIF',
    nomFichier: lot.nom_fichier,
    empreinteFichier: lot.empreinte_sha256,
    statut,
    nombreLignes: lot.nb_lignes,
    lignesValides: lot.nb_valides,
    lignesRejetees: lot.nb_rejets,
    tacheAsynchroneId: lot.totaux_controle.tacheId,
    rapportDocumentId: null,
    lanceParId: lot.initie_par,
    lanceLe: lot.cree_le.toISOString(),
    termineLe:
      lot.integre_le?.toISOString() ?? (lot.statut === 'CONTROLE' ? lot.cree_le.toISOString() : null),
  };
}

function versTache(ligne: {
  id: string;
  entite_id: string;
  type_tache: string;
  statut: string;
  progression: number;
  resultat: { message?: string; importId?: string } | null;
  demande_par: string;
  demande_le: Date;
  demarre_le: Date | null;
  termine_le: Date | null;
}): TacheAsynchrone {
  const statutMap: Record<string, TacheAsynchrone['statut']> = {
    EN_ATTENTE: 'EN_ATTENTE',
    EN_COURS: 'EN_COURS',
    TERMINEE: 'TERMINEE',
    EN_ECHEC: 'ECHOUEE',
    ANNULEE: 'ANNULEE',
  };
  return {
    id: ligne.id,
    type: 'IMPORT',
    statut: statutMap[ligne.statut] ?? 'EN_ATTENTE',
    progression: ligne.progression,
    ...(ligne.resultat?.message ? { message: ligne.resultat.message } : {}),
    entiteId: ligne.entite_id,
    demandeurId: ligne.demande_par,
    creeLe: ligne.demande_le.toISOString(),
    debuteLe: ligne.demarre_le?.toISOString() ?? null,
    termineLe: ligne.termine_le?.toISOString() ?? null,
  };
}
