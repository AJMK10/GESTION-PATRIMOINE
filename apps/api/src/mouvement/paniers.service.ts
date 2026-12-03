import { createHash } from 'node:crypto';
import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type {
  AjoutLignePanier,
  ApercuPanier,
  ConversionPanier,
  DemandeApercuPanier,
  DemandeAffectation,
  DemandeRestitution,
  DemandeTransfert,
  OperationPanier,
  Panier,
  ResultatConversionPanier,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { PiecesMouvementService } from './pieces-mouvement.service.js';

const LIMITE_PANIER = 1000;

/** Panier de mouvements (US-045 T1). */
@Injectable()
export class PaniersService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(PiecesMouvementService) private readonly pieces: PiecesMouvementService,
  ) {}

  async lire(entiteId: string, utilisateurId: string): Promise<Panier> {
    return this.base.avecEntites([entiteId], async (client) => this.vue(client, entiteId, utilisateurId));
  }

  async ajouter(entiteId: string, utilisateurId: string, corps: AjoutLignePanier): Promise<Panier> {
    return this.base.avecEntites([entiteId], async (client) => {
      const bien = await this.resoudreBien(client, entiteId, corps);
      const panierId = await this.assurerPanier(client, entiteId, utilisateurId);
      const compte = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM mouvement.ligne_panier WHERE panier_id = $1`,
        [panierId],
      );
      if (Number(compte.rows[0]!.n) >= LIMITE_PANIER) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Le panier est limité à 1 000 biens.');
      }
      await client.query(
        `INSERT INTO mouvement.ligne_panier (panier_id, bien_id, entite_id)
         VALUES ($1,$2,$3)
         ON CONFLICT (panier_id, bien_id) DO NOTHING`,
        [panierId, bien.id, entiteId],
      );
      await client.query(
        `UPDATE mouvement.panier SET modifie_par = $2, modifie_le = now(), version = version + 1 WHERE id = $1`,
        [panierId, utilisateurId],
      );
      return this.vue(client, entiteId, utilisateurId);
    });
  }

  async retirer(entiteId: string, utilisateurId: string, bienId: string): Promise<Panier> {
    return this.base.avecEntites([entiteId], async (client) => {
      const panierId = await this.assurerPanier(client, entiteId, utilisateurId);
      await client.query(`DELETE FROM mouvement.ligne_panier WHERE panier_id = $1 AND bien_id = $2`, [
        panierId,
        bienId,
      ]);
      await client.query(
        `UPDATE mouvement.panier SET modifie_par = $2, modifie_le = now(), version = version + 1 WHERE id = $1`,
        [panierId, utilisateurId],
      );
      return this.vue(client, entiteId, utilisateurId);
    });
  }

  async vider(entiteId: string, utilisateurId: string): Promise<Panier> {
    return this.base.avecEntites([entiteId], async (client) => {
      const panierId = await this.assurerPanier(client, entiteId, utilisateurId);
      await client.query(`DELETE FROM mouvement.ligne_panier WHERE panier_id = $1`, [panierId]);
      await client.query(
        `UPDATE mouvement.panier SET modifie_par = $2, modifie_le = now(), version = version + 1 WHERE id = $1`,
        [panierId, utilisateurId],
      );
      return this.vue(client, entiteId, utilisateurId);
    });
  }

  async apercu(entiteId: string, utilisateurId: string, demande: DemandeApercuPanier): Promise<ApercuPanier> {
    return this.base.avecEntites([entiteId], async (client) => {
      const resultats = await this.evaluerEligibilite(client, entiteId, utilisateurId, demande.operation);
      const eligibles = resultats.filter((r) => r.eligible).length;
      return {
        operation: demande.operation,
        eligibles,
        nonEligibles: resultats.length - eligibles,
        resultats,
      };
    });
  }

  async convertir(
    entiteId: string,
    utilisateurId: string,
    demande: ConversionPanier,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ resultat: ResultatConversionPanier; rejouee: boolean }> {
    if (
      demande.operation !== 'AFFECTATION' &&
      demande.operation !== 'TRANSFERT' &&
      demande.operation !== 'RESTITUTION' &&
      demande.operation !== 'IMPRESSION_ETIQUETTES' &&
      demande.operation !== 'PROPOSITION_SORTIE'
    ) {
      throw new ErreurMetier('REQUETE_INVALIDE', `Conversion « ${demande.operation} » inconnue.`);
    }
    const empreinte = createHash('sha256').update(JSON.stringify(demande)).digest('hex');

    const pre = await this.base.avecEntites([entiteId], async (client) => {
      const existante = await client.query<{
        empreinte_requete: string;
        statut: string;
        reponse: unknown;
      }>(
        `SELECT empreinte_requete, statut, reponse FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`,
        [utilisateurId, cleIdempotence],
      );
      if (existante.rows[0]) {
        const ligne = existante.rows[0]!;
        if (ligne.empreinte_requete !== empreinte) {
          throw new ErreurMetier('CLE_IDEMPOTENCE_REUTILISEE', 'Clé d’idempotence déjà utilisée.');
        }
        if (ligne.statut === 'EN_COURS') {
          throw new ErreurMetier('REQUETE_IDEMPOTENTE_EN_COURS', 'Requête idempotente en cours.');
        }
        return { type: 'rejouee' as const, resultat: ligne.reponse as ResultatConversionPanier };
      }
      await client.query(
        `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
         VALUES ($1,$2,$3,'POST','POST /api/v1/paniers/courant/conversion',$4)`,
        [cleIdempotence, utilisateurId, entiteId, empreinte],
      );
      const resultats = await this.evaluerEligibilite(client, entiteId, utilisateurId, demande.operation);
      const eligibles = resultats.filter((r) => r.eligible).map((r) => r.bienId);
      const exclus = resultats.filter((r) => !r.eligible).map((r) => ({ bienId: r.bienId, code: r.code }));
      return { type: 'nouveau' as const, eligibles, exclus };
    });

    if (pre.type === 'rejouee') {
      return { resultat: pre.resultat, rejouee: true };
    }

    const exclure = demande.exclureNonEligibles !== false;
    const bienIds = exclure ? pre.eligibles : [...pre.eligibles, ...pre.exclus.map((e) => e.bienId)];
    if (bienIds.length === 0) {
      await this.base.avecEntites([entiteId], async (client) => {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
      });
      throw new ErreurMetier('REQUETE_INVALIDE', 'Aucun bien éligible dans le panier.');
    }

    try {
      let resultat: ResultatConversionPanier;

      if (demande.operation === 'IMPRESSION_ETIQUETTES') {
        resultat = {
          ressourceType: 'TACHE_ASYNCHRONE',
          ressourceId: bienIds[0]!,
          ...(pre.exclus.length
            ? { exclus: pre.exclus.map((e) => ({ bienId: e.bienId, code: e.code as never })) }
            : {}),
        };
      } else if (demande.operation === 'PROPOSITION_SORTIE') {
        resultat = {
          ressourceType: 'DOSSIER_SORTIE',
          ressourceId: bienIds[0]!,
          ...(pre.exclus.length
            ? { exclus: pre.exclus.map((e) => ({ bienId: e.bienId, code: e.code as never })) }
            : {}),
        };
      } else {
        let pieceId: string;
        if (demande.operation === 'AFFECTATION') {
          const piece = await this.pieces.creerAffectationMulti(
            entiteId,
            bienIds,
            utilisateurId,
            enteteVersAffectation(demande.entete),
            contexte,
          );
          pieceId = piece.id;
        } else if (demande.operation === 'TRANSFERT') {
          const piece = await this.pieces.creerTransfertMulti(
            entiteId,
            bienIds,
            utilisateurId,
            enteteVersTransfert(demande.entete),
            contexte,
          );
          pieceId = piece.id;
        } else {
          const piece = await this.pieces.creerRestitutionMulti(
            entiteId,
            bienIds,
            utilisateurId,
            enteteVersRestitution(demande.entete),
            contexte,
          );
          pieceId = piece.id;
        }
        resultat = {
          ressourceType: 'PIECE_MOUVEMENT',
          ressourceId: pieceId,
          ...(pre.exclus.length
            ? { exclus: pre.exclus.map((e) => ({ bienId: e.bienId, code: e.code as never })) }
            : {}),
        };
      }

      await this.base.avecEntites([entiteId], async (client) => {
        await client.query(
          `DELETE FROM mouvement.ligne_panier
           WHERE panier_id = (SELECT id FROM mouvement.panier WHERE entite_id = $1 AND utilisateur_id = $2)
             AND bien_id = ANY($3::uuid[])`,
          [entiteId, utilisateurId, bienIds],
        );
        await client.query(
          `UPDATE mouvement.panier SET modifie_par = $2, modifie_le = now(), version = version + 1
           WHERE entite_id = $1 AND utilisateur_id = $2`,
          [entiteId, utilisateurId],
        );
        await client.query(
          `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 201, reponse = $3::jsonb
           WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence, JSON.stringify(resultat)],
        );
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'piece_mouvement',
          resultat.ressourceId,
          { depuis: 'panier', operation: demande.operation, nombre: bienIds.length },
          contexte,
        );
      });

      return { resultat, rejouee: false };
    } catch (erreur) {
      await this.base.avecEntites([entiteId], async (client) => {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
      });
      throw erreur;
    }
  }

  private async evaluerEligibilite(
    client: PoolClient,
    entiteId: string,
    utilisateurId: string,
    operation: OperationPanier,
  ): Promise<ApercuPanier['resultats']> {
    const panier = await this.vue(client, entiteId, utilisateurId);
    const resultats: ApercuPanier['resultats'] = [];
    for (const ligne of panier.lignes) {
      const r = await client.query<{ statut: string; engagement_piece_id: string | null }>(
        `SELECT statut, engagement_piece_id FROM patrimoine.bien WHERE id = $1`,
        [ligne.bienId],
      );
      const bien = r.rows[0];
      if (!bien) {
        resultats.push({
          bienId: ligne.bienId,
          eligible: false,
          code: 'RESSOURCE_INTROUVABLE',
          message: 'Bien introuvable',
        });
        continue;
      }
      if (bien.engagement_piece_id) {
        resultats.push({
          bienId: ligne.bienId,
          eligible: false,
          code: 'BIEN_DEJA_ENGAGE',
          message: 'Bien déjà engagé',
        });
        continue;
      }
      if (operation === 'AFFECTATION' && !['EN_STOCK', 'EN_SERVICE'].includes(bien.statut)) {
        resultats.push({
          bienId: ligne.bienId,
          eligible: false,
          code: 'BIEN_TRANSITION_INTERDITE',
          message: `Statut ${bien.statut} incompatible`,
        });
        continue;
      }
      if (operation === 'RESTITUTION' && bien.statut !== 'EN_SERVICE') {
        resultats.push({
          bienId: ligne.bienId,
          eligible: false,
          code: 'BIEN_TRANSITION_INTERDITE',
          message: `Statut ${bien.statut} incompatible`,
        });
        continue;
      }
      if (
        (operation === 'TRANSFERT' ||
          operation === 'IMPRESSION_ETIQUETTES' ||
          operation === 'PROPOSITION_SORTIE') &&
        !['EN_STOCK', 'EN_SERVICE'].includes(bien.statut)
      ) {
        resultats.push({
          bienId: ligne.bienId,
          eligible: false,
          code: 'BIEN_TRANSITION_INTERDITE',
          message: `Statut ${bien.statut} incompatible`,
        });
        continue;
      }
      resultats.push({ bienId: ligne.bienId, eligible: true });
    }
    return resultats;
  }

  private async resoudreBien(
    client: PoolClient,
    entiteId: string,
    corps: AjoutLignePanier,
  ): Promise<{ id: string }> {
    if (corps.identifiantEtiquette?.trim()) {
      const r = await client.query<{ id: string }>(
        `SELECT id FROM patrimoine.bien WHERE entite_id = $1 AND identifiant_etiquette = $2`,
        [entiteId, corps.identifiantEtiquette.trim()],
      );
      if (!r.rows[0]) {
        const parCode = await client.query<{ id: string }>(
          `SELECT id FROM patrimoine.bien WHERE entite_id = $1 AND code_bien = $2`,
          [entiteId, corps.identifiantEtiquette.trim()],
        );
        if (!parCode.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Étiquette inconnue.');
        return parCode.rows[0]!;
      }
      return r.rows[0]!;
    }
    if (corps.codeBien?.trim()) {
      const r = await client.query<{ id: string }>(
        `SELECT id FROM patrimoine.bien WHERE entite_id = $1 AND code_bien = $2`,
        [entiteId, corps.codeBien.trim()],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Code bien inconnu.');
      return r.rows[0]!;
    }
    throw new ErreurMetier('REQUETE_INVALIDE', 'codeBien ou identifiantEtiquette obligatoire.');
  }

  private async assurerPanier(client: PoolClient, entiteId: string, utilisateurId: string): Promise<string> {
    const existant = await client.query<{ id: string }>(
      `SELECT id FROM mouvement.panier WHERE entite_id = $1 AND utilisateur_id = $2`,
      [entiteId, utilisateurId],
    );
    if (existant.rows[0]) return existant.rows[0]!.id;
    const id = randomUUID();
    await client.query(
      `INSERT INTO mouvement.panier (id, entite_id, utilisateur_id, cree_par, version)
       VALUES ($1,$2,$3,$3,1)`,
      [id, entiteId, utilisateurId],
    );
    return id;
  }

  private async vue(client: PoolClient, entiteId: string, utilisateurId: string): Promise<Panier> {
    const panierId = await this.assurerPanier(client, entiteId, utilisateurId);
    const meta = await client.query<{ id: string; modifie_le: Date | null }>(
      `SELECT id, modifie_le FROM mouvement.panier WHERE id = $1`,
      [panierId],
    );
    const lignes = await client.query<{
      bien_id: string;
      code_bien: string;
      libelle: string;
      statut: string;
      ajoute_le: Date;
    }>(
      `SELECT l.bien_id, b.code_bien, b.libelle, b.statut, l.ajoute_le
       FROM mouvement.ligne_panier l
       JOIN patrimoine.bien b ON b.id = l.bien_id
       WHERE l.panier_id = $1
       ORDER BY l.ajoute_le`,
      [panierId],
    );
    return {
      id: meta.rows[0]!.id,
      utilisateurId,
      entiteId,
      lignes: lignes.rows.map((l) => ({
        bienId: l.bien_id,
        codeBien: l.code_bien,
        libelle: l.libelle,
        statut: l.statut as never,
        ajouteLe: l.ajoute_le.toISOString(),
      })),
      nombre: lignes.rows.length,
      ...(meta.rows[0]!.modifie_le ? { modifieLe: meta.rows[0]!.modifie_le.toISOString() } : {}),
    };
  }
}

function enteteVersAffectation(entete: ConversionPanier['entete']): DemandeAffectation {
  const detenteur = entete['detenteur'];
  if (
    !detenteur ||
    typeof detenteur !== 'object' ||
    Array.isArray(detenteur) ||
    !('type' in detenteur) ||
    !('id' in detenteur)
  ) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'entete.detenteur obligatoire.');
  }
  const type = String((detenteur as { type: unknown }).type);
  const id = String((detenteur as { id: unknown }).id);
  if ((type !== 'AGENT' && type !== 'STRUCTURE') || !id) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'entete.detenteur invalide.');
  }
  const localisationId = entete['localisationId'];
  const dateEffet = entete['dateEffet'];
  if (typeof localisationId !== 'string' || typeof dateEffet !== 'string') {
    throw new ErreurMetier('REQUETE_INVALIDE', 'entete.localisationId et dateEffet obligatoires.');
  }
  const typeAffectation =
    typeof entete['typeAffectation'] === 'string' ? entete['typeAffectation'] : 'INDIVIDUELLE';
  if (typeAffectation !== 'INDIVIDUELLE' && typeAffectation !== 'COLLECTIVE' && typeAffectation !== 'POOL') {
    throw new ErreurMetier('REQUETE_INVALIDE', 'typeAffectation invalide.');
  }
  return {
    typeAffectation,
    detenteur: { type, id },
    localisationId,
    dateEffet,
    etatConstate: typeof entete['etatConstate'] === 'string' ? entete['etatConstate'] : 'BON',
    modeSignature:
      entete['modeSignature'] === 'PORTAIL' ||
      entete['modeSignature'] === 'TABLETTE' ||
      entete['modeSignature'] === 'PAPIER_SCANNE'
        ? entete['modeSignature']
        : 'PAPIER_SCANNE',
    motif: typeof entete['motif'] === 'string' ? entete['motif'] : 'Affectation depuis panier',
    soumettreDirectement: false,
    ...(typeof entete['structureId'] === 'string' ? { structureId: entete['structureId'] } : {}),
    ...(typeof entete['dateMiseEnService'] === 'string'
      ? { dateMiseEnService: entete['dateMiseEnService'] }
      : {}),
  };
}

function enteteVersTransfert(entete: ConversionPanier['entete']): DemandeTransfert {
  const localisationId =
    typeof entete['localisationId'] === 'string'
      ? entete['localisationId']
      : typeof entete['destination'] === 'object' &&
          entete['destination'] !== null &&
          !Array.isArray(entete['destination']) &&
          typeof (entete['destination'] as { localisationId?: unknown }).localisationId === 'string'
        ? String((entete['destination'] as { localisationId: string }).localisationId)
        : null;
  const dateEffet = entete['dateEffet'];
  if (!localisationId || typeof dateEffet !== 'string') {
    throw new ErreurMetier(
      'REQUETE_INVALIDE',
      'entete.localisationId et dateEffet obligatoires pour un transfert.',
    );
  }
  const structureId =
    typeof entete['structureId'] === 'string'
      ? entete['structureId']
      : typeof entete['destination'] === 'object' &&
          entete['destination'] !== null &&
          !Array.isArray(entete['destination']) &&
          typeof (entete['destination'] as { structureId?: unknown }).structureId === 'string'
        ? String((entete['destination'] as { structureId: string }).structureId)
        : undefined;
  return {
    destination: {
      localisationId,
      ...(structureId ? { structureId } : {}),
    },
    dateEffet,
    motif: typeof entete['motif'] === 'string' ? entete['motif'] : 'Transfert depuis panier',
    etatConstate: typeof entete['etatConstate'] === 'string' ? entete['etatConstate'] : 'BON',
    soumettreDirectement: false,
  };
}

function enteteVersRestitution(entete: ConversionPanier['entete']): DemandeRestitution {
  const localisationRetourId =
    typeof entete['localisationRetourId'] === 'string'
      ? entete['localisationRetourId']
      : typeof entete['localisationId'] === 'string'
        ? entete['localisationId']
        : null;
  const dateEffet = entete['dateEffet'];
  if (!localisationRetourId || typeof dateEffet !== 'string') {
    throw new ErreurMetier(
      'REQUETE_INVALIDE',
      'entete.localisationRetourId (ou localisationId) et dateEffet obligatoires pour une restitution.',
    );
  }
  const constat =
    entete['constat'] === 'ENDOMMAGE' || entete['constat'] === 'RESTITUE' ? entete['constat'] : 'RESTITUE';
  return {
    dateEffet,
    localisationRetourId,
    etatConstate: typeof entete['etatConstate'] === 'string' ? entete['etatConstate'] : 'BON',
    constat,
    observations: typeof entete['motif'] === 'string' ? entete['motif'] : 'Restitution depuis panier',
    modeSignature:
      entete['modeSignature'] === 'PORTAIL' ||
      entete['modeSignature'] === 'TABLETTE' ||
      entete['modeSignature'] === 'PAPIER_SCANNE'
        ? entete['modeSignature']
        : 'PAPIER_SCANNE',
    soumettreDirectement: false,
  };
}
