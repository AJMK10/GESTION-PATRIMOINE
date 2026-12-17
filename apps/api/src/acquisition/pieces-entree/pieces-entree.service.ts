import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { CreationPieceEntree, LignePieceEntree, PagePieceEntree, PieceEntree } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { MasqueCodeService } from '../../referentiel/parametres/masque-code.service.js';
import { type ContexteTrace, JournalService } from '../../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';
import { aLaPermission, type Acteur } from '../../socle/identite/acteur.js';
import { MoteurEcritures } from '../../socle/comptabilite/moteur-ecritures.service.js';
import { NotificationsService } from '../../socle/notifications/notifications.service.js';
import { NumerotationService } from '../../socle/numerotation/numerotation.service.js';
import {
  doubleValidation,
  evenementComptable,
  inscritALactif,
  prefixeNumero,
  resoudreMode,
  tiersObligatoire,
  valeurEstimee,
} from './modes-entree.js';

/** UUID v5-like déterministe (idempotence notification). */
function uuidEvenement(cle: string): string {
  const h = createHash('sha256').update(cle).digest();
  const b = Buffer.from(h.subarray(0, 16));
  b[6] = (b[6]! & 0x0f) | 0x50;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = b.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Quantité métier affichée en entier quand la valeur est entière (ex. 2 et non 2.000). */
function quantiteEntiere(valeur: string | number): string {
  const n = Number(valeur);
  if (!Number.isFinite(n)) return String(valeur);
  return Number.isInteger(n) ? String(n) : String(n);
}

type StatutPiece = PieceEntree['statut'];

/** Corps de création enrichi (US-022 : champs hors achat). */
export type CreationPieceEntreeComplete = CreationPieceEntree & {
  modeEntree?: string;
  methodeEstimationId?: string;
  dateActe?: string;
  referenceActe?: string;
  tiers?: string;
  /** Bordereau inter-entités du cédant repris par ce transfert entrant (ENT-01, Q-36). */
  pieceMouvementOrigineId?: string;
};

/** Bordereau inter-entités reçu par l'entité, disponible pour un transfert entrant. */
export interface BordereauTransfertRecu {
  id: string;
  numero: string | null;
  entiteCedanteId: string;
  statut: string;
  dateEffet: string;
  dateReception: string | null;
  nombreBiens: number;
}

interface PieceDb {
  id: string;
  entite_id: string;
  type_piece: string;
  mode_entree: string;
  numero: string | null;
  numero_ordre_entree: string | null;
  statut: string;
  commande_id: string | null;
  fournisseur_id: string | null;
  numero_facture: string | null;
  date_facture: string | null;
  date_reception: string | null;
  date_acquisition: string;
  localisation_id: string;
  devise: string;
  taux_change: string;
  reference_acte: string | null;
  date_acte: string | null;
  methode_estimation_id: string | null;
  piece_mouvement_origine_id: string | null;
  entite_cedante_id: string | null;
  initie_par: string;
  soumis_le: Date | null;
  valide_par: string | null;
  valide_le: Date | null;
  motif_rejet: string | null;
  instance_circuit_id: string | null;
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
}

interface LigneDb {
  id: string;
  ligne_commande_id: string | null;
  categorie_id: string;
  libelle: string;
  quantite_recue: string;
  quantite_conforme: string;
  quantite_non_conforme: string;
  motif_non_conformite: string | null;
  prix_unitaire_ht: string;
  tva: string | null;
  frais_accessoires: string;
  valeur_origine: string;
  nature_calculee: string | null;
  mode_gestion: string;
  duree_mois: number | null;
  seuil: string | null;
  tva_recuperable: boolean;
}

/** PV de réception (US-021) et entrées hors achat (US-022). */
@Injectable()
export class PiecesEntreeService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(MasqueCodeService) private readonly masques: MasqueCodeService,
    @Inject(MoteurEcritures) private readonly ecritures: MoteurEcritures,
  ) {}

  async lister(
    entiteId: string,
    filtres: { page: number; taille: number; statut?: string; commandeId?: string; typePiece?: string },
  ): Promise<PagePieceEntree> {
    return this.base.avecEntites([entiteId], async (client) => {
      const clauses = ['entite_id = $1'];
      const valeurs: unknown[] = [entiteId];
      if (filtres.statut) {
        valeurs.push(filtres.statut);
        clauses.push(`statut = $${valeurs.length}`);
      }
      if (filtres.commandeId) {
        valeurs.push(filtres.commandeId);
        clauses.push(`commande_id = $${valeurs.length}`);
      }
      if (filtres.typePiece) {
        valeurs.push(filtres.typePiece);
        clauses.push(`type_piece = $${valeurs.length}`);
      }
      const where = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM acquisition.piece_entree WHERE ${where}`,
        valeurs,
      );
      valeurs.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const ids = await client.query<{ id: string }>(
        `SELECT id FROM acquisition.piece_entree WHERE ${where}
         ORDER BY cree_le DESC LIMIT $${valeurs.length - 1} OFFSET $${valeurs.length}`,
        valeurs,
      );
      const donnees: PieceEntree[] = [];
      for (const row of ids.rows) donnees.push(await this.vue(client, entiteId, row.id));
      return { donnees, page: filtres.page, taille: filtres.taille, total: Number(total.rows[0]?.n ?? 0) };
    });
  }

  /** Bordereaux inter-entités destinés à l'entité et pas encore repris (ENT-01, Q-36). */
  async bordereauxTransfertRecus(entiteId: string): Promise<BordereauTransfertRecu[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const res = await client.query<{
        id: string;
        numero: string | null;
        entite_id: string;
        statut: string;
        date_effet: string;
        date_reception: string | null;
        nombre: number;
      }>(
        `SELECT p.id, p.numero, p.entite_id, p.statut, p.date_effet::text, p.date_reception::text,
                (SELECT count(*)::int FROM mouvement.ligne_mouvement l WHERE l.piece_id = p.id) AS nombre
         FROM mouvement.piece_mouvement p
         WHERE p.entite_destination_id = $1 AND p.type_piece = 'BORDEREAU_TRANSFERT'
           AND p.type_transfert = 'INTER_ENTITES' AND p.statut IN ('VALIDE', 'EXPEDIE', 'RECEPTIONNE')
           AND NOT EXISTS (SELECT 1 FROM acquisition.piece_entree e
                           WHERE e.piece_mouvement_origine_id = p.id AND e.statut NOT IN ('REJETEE', 'ANNULEE'))
         ORDER BY p.date_effet DESC, p.numero`,
        [entiteId],
      );
      return res.rows.map((r) => ({
        id: r.id,
        numero: r.numero,
        entiteCedanteId: r.entite_id,
        statut: r.statut,
        dateEffet: r.date_effet,
        dateReception: r.date_reception,
        nombreBiens: r.nombre,
      }));
    });
  }

  /** Le transfert entrant reprend un bordereau inter-entités destiné à l'entité, une seule fois. */
  private async controlerBordereauOrigine(
    client: PoolClient,
    entiteId: string,
    mode: string,
    bordereauId: string,
  ): Promise<{ id: string; entite_id: string; numero: string | null }> {
    if (mode !== 'TRANSFERT_ENTRANT') {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'Seul un transfert entrant peut reprendre un bordereau de transfert.',
      );
    }
    const res = await client.query<{
      id: string;
      entite_id: string;
      numero: string | null;
      statut: string;
      type_piece: string;
      type_transfert: string | null;
      entite_destination_id: string | null;
    }>(
      `SELECT id, entite_id, numero, statut, type_piece, type_transfert, entite_destination_id
       FROM mouvement.piece_mouvement WHERE id = $1`,
      [bordereauId],
    );
    const b = res.rows[0];
    if (!b || b.entite_destination_id !== entiteId) {
      throw new ErreurMetier(
        'RESSOURCE_INTROUVABLE',
        'Bordereau de transfert introuvable pour cette entité.',
      );
    }
    if (b.type_piece !== 'BORDEREAU_TRANSFERT' || b.type_transfert !== 'INTER_ENTITES') {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Le bordereau doit être un transfert inter-entités.');
    }
    if (!['VALIDE', 'EXPEDIE', 'RECEPTIONNE'].includes(b.statut)) {
      throw new ErreurMetier('TRANSITION_INTERDITE', 'Ce bordereau n’a pas encore été validé par le cédant.');
    }
    const deja = await client.query(
      `SELECT 1 FROM acquisition.piece_entree
       WHERE piece_mouvement_origine_id = $1 AND statut NOT IN ('REJETEE', 'ANNULEE')`,
      [bordereauId],
    );
    if (deja.rowCount) {
      throw new ErreurMetier(
        'BORDEREAU_DEJA_REPRIS',
        'Ce bordereau est déjà repris par une autre pièce d’entrée.',
        { regle: 'ENT-01' },
      );
    }
    return { id: b.id, entite_id: b.entite_id, numero: b.numero };
  }

  async lire(entiteId: string, id: string): Promise<PieceEntree> {
    return this.base.avecEntites([entiteId], async (client) => this.vue(client, entiteId, id));
  }

  async creer(
    entiteId: string,
    utilisateurId: string,
    corps: CreationPieceEntreeComplete,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ piece: PieceEntree; rejouee: boolean }> {
    const mode = resoudreMode(corps.typePiece, corps.modeEntree);
    const empreinte = createHash('sha256').update(JSON.stringify(corps)).digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const rejouee = await this.debutIdempotence(
        client,
        utilisateurId,
        cleIdempotence,
        entiteId,
        'POST /api/v1/pieces-entree',
        empreinte,
      );
      if (rejouee) return { piece: rejouee as PieceEntree, rejouee: true };
      try {
        if (mode === 'CREDIT_BAIL') await this.assurerCreditBail(client, entiteId);
        await this.controlerPeriode(client, entiteId, corps.dateReception);
        const dateAcquisition = corps.dateAcquisition ?? corps.dateReception;
        if (dateAcquisition > corps.dateReception) {
          throw new ErreurMetier(
            'REQUETE_INVALIDE',
            'La date d’acquisition ne peut pas être postérieure à la réception.',
          );
        }
        let fournisseurId = corps.fournisseurId ?? null;
        if (mode === 'ACHAT') {
          if (corps.commandeId) {
            const cmd = await client.query<{ fournisseur_id: string; statut: string }>(
              `SELECT fournisseur_id, statut FROM acquisition.commande WHERE id = $1 AND entite_id = $2`,
              [corps.commandeId, entiteId],
            );
            if (!cmd.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Commande introuvable.');
            if (!['OUVERTE', 'PARTIELLEMENT_RECEPTIONNEE'].includes(cmd.rows[0]!.statut)) {
              throw new ErreurMetier('TRANSITION_INTERDITE', 'La commande n’accepte plus de réception.');
            }
            fournisseurId = cmd.rows[0]!.fournisseur_id;
          } else if (!fournisseurId || !corps.numeroFacture || !corps.dateFacture) {
            throw new ErreurMetier(
              'REQUETE_INVALIDE',
              'Sans commande : fournisseur, n° et date de facture sont obligatoires.',
            );
          }
        }
        const bordereau = corps.pieceMouvementOrigineId
          ? await this.controlerBordereauOrigine(client, entiteId, mode, corps.pieceMouvementOrigineId)
          : null;
        if (
          mode !== 'ACHAT' &&
          !bordereau &&
          tiersObligatoire(mode) &&
          !fournisseurId &&
          !corps.tiers?.trim()
        ) {
          throw new ErreurMetier(
            'REQUETE_INVALIDE',
            'Le tiers (donateur, apporteur, cédant…) est obligatoire.',
          );
        }
        if (corps.methodeEstimationId) {
          await this.assurerMethodeEstimation(client, corps.methodeEstimationId);
        }
        await this.assurerLocal(client, entiteId, corps.localisationReceptionId);
        const devise = corps.devise ?? 'XOF';
        const taux = corps.tauxChange ?? (devise === 'XOF' ? '1' : null);
        if (!taux)
          throw new ErreurMetier('REQUETE_INVALIDE', 'Le taux de change est obligatoire pour cette devise.');

        const piece = await client.query<{ id: string }>(
          `INSERT INTO acquisition.piece_entree
             (entite_id, type_piece, mode_entree, commande_id, fournisseur_id, numero_facture, date_facture,
              date_reception, date_acquisition, localisation_id, devise, taux_change,
              reference_acte, date_acte, methode_estimation_id, initie_par, cree_par,
              piece_mouvement_origine_id, entite_cedante_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7::date,$8::date,$9::date,$10,$11,$12::numeric,$13,$14::date,$15,$16,$16,$17,$18)
           RETURNING id`,
          [
            entiteId,
            corps.typePiece,
            mode,
            corps.commandeId ?? null,
            fournisseurId,
            corps.numeroFacture ?? null,
            corps.dateFacture ?? null,
            corps.dateReception,
            dateAcquisition,
            corps.localisationReceptionId,
            devise,
            taux,
            corps.referenceActe ?? corps.tiers ?? bordereau?.numero ?? null,
            corps.dateActe ?? null,
            corps.methodeEstimationId ?? null,
            utilisateurId,
            bordereau?.id ?? null,
            bordereau?.entite_id ?? null,
          ],
        );
        const pieceId = piece.rows[0]!.id;
        let rang = 1;
        for (const ligne of corps.lignes) {
          await this.insererLigne(
            client,
            entiteId,
            pieceId,
            rang,
            ligne,
            Number(taux),
            utilisateurId,
            mode === 'ACHAT' ? corps.commandeId : null,
          );
          rang += 1;
        }
        const dto = await this.vue(client, entiteId, pieceId);
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'piece_entree',
          pieceId,
          dto,
          contexte,
        );
        await this.terminerIdempotence(client, utilisateurId, cleIdempotence, 201, dto);
        return { piece: dto, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async soumettre(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<PieceEntree> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'BROUILLON') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Seuls les brouillons peuvent être soumis.');
      }
      if (avant.initiateurId !== utilisateurId) {
        throw new ErreurMetier('ACCES_REFUSE', 'Seul l’initiateur peut soumettre ce PV.');
      }
      if (avant.modeEntree === 'ACHAT') await this.controlerPlafonds(client, entiteId, id);
      if (valeurEstimee(avant.modeEntree ?? '')) {
        const detail = await client.query<{
          methode_estimation_id: string | null;
          reference_acte: string | null;
        }>(`SELECT methode_estimation_id, reference_acte FROM acquisition.piece_entree WHERE id = $1`, [id]);
        if (!detail.rows[0]?.methode_estimation_id || !detail.rows[0]?.reference_acte?.trim()) {
          throw new ErreurMetier(
            'REQUETE_INVALIDE',
            'Indiquez la méthode d’estimation et joignez le justificatif (référence d’acte).',
          );
        }
      }
      await client.query(
        `UPDATE acquisition.piece_entree
         SET statut = 'SOUMISE', soumis_le = now(), modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'piece_entree',
        id,
        avant,
        apres,
        contexte,
      );
      const ref = apres.numero ?? apres.identifiantProvisoire ?? id.slice(0, 8);
      await this.notifications.notifierPermission(client, {
        entiteId,
        permissionCode: 'piece-entree:valider',
        exclusIds: [utilisateurId],
        typeEvenement: 'TACHE_A_TRAITER',
        titre: 'Réception à valider',
        message: `La pièce « ${ref} » a été soumise et attend votre validation.`,
        objetType: 'piece_entree',
        objetId: id,
        priorite: 'HAUTE',
        creePar: utilisateurId,
        evenementCle: uuidEvenement(`piece-entree:soumission:${id}`),
      });
      return apres;
    });
  }

  async valider(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
    acteur: Acteur,
  ): Promise<PieceEntree> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'SOUMISE' && avant.statut !== 'EN_VALIDATION') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Ce PV n’est pas en attente de validation.');
      }
      if (avant.initiateurId === utilisateurId) {
        throw new ErreurMetier('SEPARATION_DES_TACHES', 'L’initiateur ne peut pas valider son propre PV.', {
          regle: 'RG-DRT-01',
        });
      }
      const mode = avant.modeEntree ?? 'ACHAT';
      const etapeValeur = avant.statut === 'EN_VALIDATION';
      const permission = etapeValeur ? 'piece-entree:valider-valeur' : 'piece-entree:valider';
      if (!aLaPermission(acteur, permission, entiteId)) {
        throw new ErreurMetier('ACCES_REFUSE', `Permission « ${permission} » absente sur cette entité.`);
      }
      if (avant.statut === 'SOUMISE' && doubleValidation(mode)) {
        await client.query(
          `UPDATE acquisition.piece_entree
           SET statut = 'EN_VALIDATION', valide_par = $2, valide_le = now(),
               modifie_par = $2, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [id, utilisateurId],
        );
        const apres = await this.vue(client, entiteId, id);
        await this.journal.insererModification(
          client,
          entiteId,
          utilisateurId,
          'piece_entree',
          id,
          avant,
          apres,
          contexte,
          'Validation de l’entrée (1re étape)',
        );
        const ref = apres.numero ?? apres.identifiantProvisoire ?? id.slice(0, 8);
        await this.notifications.notifierPermission(client, {
          entiteId,
          permissionCode: 'piece-entree:valider-valeur',
          exclusIds: [utilisateurId, ...(avant.initiateurId ? [avant.initiateurId] : [])],
          typeEvenement: 'TACHE_A_TRAITER',
          titre: 'Valeur d’entrée à valider',
          message: `La pièce « ${ref} » attend la validation de la valeur.`,
          objetType: 'piece_entree',
          objetId: id,
          priorite: 'HAUTE',
          creePar: utilisateurId,
          evenementCle: uuidEvenement(`piece-entree:valeur:${id}`),
        });
        return apres;
      }
      if (etapeValeur) {
        const premier = await client.query<{ valide_par: string | null }>(
          `SELECT valide_par FROM acquisition.piece_entree WHERE id = $1`,
          [id],
        );
        if (premier.rows[0]?.valide_par === utilisateurId) {
          throw new ErreurMetier(
            'SEPARATION_DES_TACHES',
            'Le valideur de l’entrée ne peut pas valider la valeur.',
            {
              regle: 'RG-DRT-01',
            },
          );
        }
      }
      return this.finaliserValidation(client, entiteId, id, avant, utilisateurId, contexte);
    });
  }

  private async finaliserValidation(
    client: PoolClient,
    entiteId: string,
    id: string,
    avant: PieceEntree,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<PieceEntree> {
    await this.controlerPeriode(client, entiteId, avant.dateReception);
    if (avant.modeEntree === 'ACHAT') await this.controlerPlafonds(client, entiteId, id);

    const entite = await client.query<{ code: string }>(`SELECT code FROM referentiel.entite WHERE id = $1`, [
      entiteId,
    ]);
    const codeEntite = entite.rows[0]!.code;
    const annee = avant.dateReception.slice(0, 4);
    const prefixe = prefixeNumero(avant.typePiece);
    const seqPiece = await this.numeros.prochain(
      client,
      entiteId,
      prefixe === 'PVR' ? 'PV_RECEPTION' : 'PIECE_ENTREE',
      annee,
    );
    const seqOen = await this.numeros.prochain(client, entiteId, 'ORDRE_ENTREE', annee);
    const numero = `${prefixe}-${codeEntite}-${annee}-${seqPiece.padStart(6, '0')}`;
    const oen = `OEN-${codeEntite}-${annee}-${seqOen.padStart(6, '0')}`;

    const lignes = await this.chargerLignesEnrichies(client, id);
    for (const ligne of lignes) {
      if (Number(ligne.quantite_conforme) <= 0) continue;
      await this.creerBiens(client, entiteId, id, avant, ligne, annee, utilisateurId, contexte);
      if (ligne.ligne_commande_id) {
        await client.query(
          `UPDATE acquisition.ligne_commande
           SET quantite_acceptee = quantite_acceptee + $2::numeric, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [ligne.ligne_commande_id, ligne.quantite_conforme],
        );
      }
    }
    if (avant.commandeId) await this.recalculerCommande(client, avant.commandeId);

    await client.query(
      `UPDATE acquisition.piece_entree
       SET statut = 'VALIDEE', numero = $2, numero_ordre_entree = $3, valide_par = $4, valide_le = now(),
           modifie_par = $4, modifie_le = now(), version = version + 1
       WHERE id = $1`,
      [id, numero, oen, utilisateurId],
    );
    const apres = await this.vue(client, entiteId, id);
    await this.journal.insererModification(
      client,
      entiteId,
      utilisateurId,
      'piece_entree',
      id,
      avant,
      apres,
      contexte,
      'Validation définitive',
    );
    if (avant.initiateurId && avant.initiateurId !== utilisateurId) {
      const nbBiens = (apres.lignes ?? []).reduce((n, l) => n + (l.biensCreesIds?.length ?? 0), 0);
      await this.notifications.emettreInApp(client, {
        entiteId,
        destinataireId: avant.initiateurId,
        typeEvenement: 'PIECE_VALIDEE',
        titre: 'Réception validée',
        message: `La pièce « ${apres.numero ?? id.slice(0, 8)} » est validée${nbBiens > 0 ? ` — ${nbBiens} bien(s) créé(s)` : ''}.`,
        objetType: 'piece_entree',
        objetId: id,
        priorite: 'NORMALE',
        creePar: utilisateurId,
        evenementId: uuidEvenement(`piece-entree:validee:${id}`),
      });
    }
    return apres;
  }

  async rejeter(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    motifRejet: string,
    contexte: ContexteTrace,
  ): Promise<PieceEntree> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'SOUMISE' && avant.statut !== 'EN_VALIDATION') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Ce PV ne peut pas être rejeté.');
      }
      if (avant.initiateurId === utilisateurId) {
        throw new ErreurMetier('SEPARATION_DES_TACHES', 'L’initiateur ne peut pas rejeter son propre PV.', {
          regle: 'RG-DRT-01',
        });
      }
      await client.query(
        `UPDATE acquisition.piece_entree
         SET statut = 'REJETEE', motif_rejet = $2, valide_par = $3, valide_le = now(),
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, motifRejet, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'piece_entree',
        id,
        avant,
        apres,
        contexte,
        motifRejet,
      );
      if (avant.initiateurId && avant.initiateurId !== utilisateurId) {
        const ref = avant.numero ?? avant.identifiantProvisoire ?? id.slice(0, 8);
        await this.notifications.emettreInApp(client, {
          entiteId,
          destinataireId: avant.initiateurId,
          typeEvenement: 'PIECE_REJETEE',
          titre: 'Réception rejetée',
          message: `La pièce « ${ref} » a été rejetée : ${motifRejet}`,
          objetType: 'piece_entree',
          objetId: id,
          priorite: 'HAUTE',
          creePar: utilisateurId,
          evenementId: uuidEvenement(`piece-entree:rejetee:${id}`),
        });
      }
      return apres;
    });
  }

  async renvoyer(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    motif: string,
    contexte: ContexteTrace,
  ): Promise<PieceEntree> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'SOUMISE' && avant.statut !== 'EN_VALIDATION') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Ce PV ne peut pas être renvoyé.');
      }
      if (avant.initiateurId === utilisateurId) {
        throw new ErreurMetier('SEPARATION_DES_TACHES', 'L’initiateur ne peut pas renvoyer son propre PV.', {
          regle: 'RG-DRT-01',
        });
      }
      await client.query(
        `UPDATE acquisition.piece_entree
         SET statut = 'BROUILLON', motif_rejet = $2, soumis_le = NULL,
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, motif, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'piece_entree',
        id,
        avant,
        apres,
        contexte,
        motif,
      );
      return apres;
    });
  }

  private async insererLigne(
    client: PoolClient,
    entiteId: string,
    pieceId: string,
    rang: number,
    ligne: LignePieceEntree,
    taux: number,
    utilisateurId: string,
    commandeId?: string | null,
  ): Promise<void> {
    const recue = Number(ligne.quantiteRecue);
    const conforme = Number(ligne.quantiteConforme);
    if (conforme > recue) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'La quantité conforme ne peut pas dépasser la quantité reçue.',
      );
    }
    if (conforme < recue && !ligne.motifNonConformite?.trim()) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Le motif de non-conformité est obligatoire.');
    }
    const cat = await client.query<{
      id: string;
      mode_gestion: string;
      seuil: string | null;
      duree: number | null;
      tva_recuperable: boolean;
    }>(
      `SELECT c.id, c.mode_gestion,
              p.seuil_immobilisation::text AS seuil,
              pl.duree_mois AS duree,
              coalesce(p.tva_recuperable, true) AS tva_recuperable
       FROM referentiel.categorie c
       LEFT JOIN LATERAL (
         SELECT seuil_immobilisation, tva_recuperable FROM referentiel.parametre_comptable_categorie
         WHERE categorie_id = c.id AND statut = 'VALIDE' AND date_effet <= current_date
         ORDER BY date_effet DESC LIMIT 1
       ) p ON true
       LEFT JOIN LATERAL (
         -- Un bien non amortissable (terrain) reste une immobilisation : durée illimitée.
         SELECT CASE WHEN ppc.methode = 'NON_AMORTISSABLE' THEN 9999 ELSE ppc.duree_mois END AS duree_mois
         FROM referentiel.parametre_plan_categorie ppc
         JOIN referentiel.parametre_comptable_categorie pc ON pc.id = ppc.parametre_categorie_id
         WHERE pc.categorie_id = c.id AND pc.statut = 'VALIDE' AND ppc.type_plan = 'COMPTABLE'
         ORDER BY pc.date_effet DESC LIMIT 1
       ) pl ON true
       WHERE c.id = $1 AND c.entite_id = $2 AND c.actif`,
      [ligne.categorieId, entiteId],
    );
    if (!cat.rows[0])
      throw new ErreurMetier('CATEGORIE_NON_UTILISABLE', 'Catégorie introuvable ou inactive.');
    if (!cat.rows[0]!.seuil) {
      throw new ErreurMetier('CATEGORIE_NON_UTILISABLE', 'Paramètres comptables non validés.');
    }
    if (cat.rows[0]!.mode_gestion === 'UNITE' && conforme % 1 !== 0) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Quantité conforme entière attendue.');
    }
    if (ligne.ligneCommandeId) {
      const lc = await client.query<{
        commande_id: string;
        quantite_commandee: string;
        quantite_acceptee: string;
        soldee: boolean;
      }>(
        `SELECT commande_id, quantite_commandee::text, quantite_acceptee::text, soldee
         FROM acquisition.ligne_commande WHERE id = $1 AND entite_id = $2`,
        [ligne.ligneCommandeId, entiteId],
      );
      if (!lc.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Ligne de commande introuvable.');
      if (commandeId && lc.rows[0]!.commande_id !== commandeId) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'La ligne n’appartient pas à la commande du PV.');
      }
      if (lc.rows[0]!.soldee) throw new ErreurMetier('TRANSITION_INTERDITE', 'Ligne de commande soldée.');
      if (Number(lc.rows[0]!.quantite_acceptee) + conforme > Number(lc.rows[0]!.quantite_commandee)) {
        throw new ErreurMetier(
          'RECEPTION_SUPERIEURE_A_COMMANDE',
          'La quantité acceptée dépasse le reliquat de la commande.',
          { regle: 'RG-ACQ-02' },
        );
      }
    }
    if (ligne.numerosSerie?.length) {
      for (const sn of ligne.numerosSerie) {
        const doublon = await client.query(
          `SELECT 1 FROM patrimoine.bien WHERE entite_id = $1 AND categorie_id = $2 AND numero_serie = $3 LIMIT 1`,
          [entiteId, ligne.categorieId, sn],
        );
        if (doublon.rows[0]) {
          throw new ErreurMetier('DOUBLON_NUMERO_SERIE', `N° de série déjà connu : ${sn}.`, {
            regle: 'RG-BIEN-07',
          });
        }
      }
    }

    const frais = Number(ligne.fraisAccessoires ?? '0');
    const ht = Number(ligne.prixUnitaireHt) * conforme;
    // RG-CPT-11 : la TVA non récupérable (catégorie non assujettie) est capitalisée dans la valeur d'origine ;
    // la TVA déductible est comptabilisée séparément (compte de TVA de l'entité) lors de la validation.
    const tvaNonRecuperable = cat.rows[0]!.tva_recuperable ? 0 : Number(ligne.montantTva ?? '0');
    const valeurOrigine = ((ht + frais + tvaNonRecuperable) * taux).toFixed(2);
    const seuil = Number(cat.rows[0]!.seuil);
    const duree = ligne.dureeUtiliteMois ?? cat.rows[0]!.duree ?? 0;
    const valeurUnitaire =
      conforme > 0 ? Number(valeurOrigine) / (cat.rows[0]!.mode_gestion === 'LOT' ? 1 : conforme) : 0;
    const baseNature = cat.rows[0]!.mode_gestion === 'LOT' ? Number(valeurOrigine) : valeurUnitaire;
    const nature = baseNature >= seuil && duree > 12 ? 'IMMOBILISATION' : 'FAIBLE_VALEUR';

    const ins = await client.query<{ id: string }>(
      `INSERT INTO acquisition.ligne_piece_entree
         (entite_id, piece_entree_id, rang, ligne_commande_id, categorie_id, libelle,
          quantite_recue, quantite_conforme, motif_non_conformite, prix_unitaire_ht, tva,
          frais_accessoires, valeur_origine, nature_calculee, cree_par)
       VALUES ($1,$2,$3,$4,$5,$6,$7::numeric,$8::numeric,$9,$10::numeric,$11::numeric,$12::numeric,$13::numeric,$14,$15)
       RETURNING id`,
      [
        entiteId,
        pieceId,
        rang,
        ligne.ligneCommandeId ?? null,
        ligne.categorieId,
        ligne.libelle.trim().slice(0, 150),
        ligne.quantiteRecue,
        ligne.quantiteConforme,
        ligne.motifNonConformite ?? null,
        ligne.prixUnitaireHt,
        ligne.montantTva ?? null,
        ligne.fraisAccessoires ?? '0',
        valeurOrigine,
        nature,
        utilisateurId,
      ],
    );
    const ligneId = ins.rows[0]!.id;
    if (ligne.numerosSerie?.length) {
      let u = 1;
      for (const sn of ligne.numerosSerie) {
        await client.query(
          `INSERT INTO acquisition.unite_ligne_entree (entite_id, ligne_id, rang, numero_serie, cree_par)
           VALUES ($1,$2,$3,$4,$5)`,
          [entiteId, ligneId, u, sn, utilisateurId],
        );
        u += 1;
      }
    }
  }

  private async creerBiens(
    client: PoolClient,
    entiteId: string,
    pieceId: string,
    piece: PieceEntree,
    ligne: LigneDb,
    annee: string,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<void> {
    const cat = await client.query<{ code: string; site_id: string | null; site_code: string | null }>(
      `SELECT c.code, l.site_id, coalesce(s.code, l.code) AS site_code
       FROM referentiel.categorie c
       JOIN referentiel.localisation l ON l.id = $2
       LEFT JOIN referentiel.localisation s ON s.id = l.site_id
       WHERE c.id = $1`,
      [ligne.categorie_id, piece.localisationReceptionId],
    );
    const siteId = cat.rows[0]!.site_id;
    const siteCode = cat.rows[0]!.site_code ?? undefined;
    const series = await client.query<{ id: string; numero_serie: string | null }>(
      `SELECT id, numero_serie FROM acquisition.unite_ligne_entree WHERE ligne_id = $1 ORDER BY rang`,
      [ligne.id],
    );

    const lot = ligne.mode_gestion === 'LOT';
    const nb = lot ? 1 : Number(ligne.quantite_conforme);
    const valeurParFiche = lot
      ? ligne.valeur_origine
      : (Number(ligne.valeur_origine) / Number(ligne.quantite_conforme)).toFixed(2);
    // TVA déductible (RG-CPT-11) : non capitalisée (contrairement à la TVA non récupérable, déjà
    // incluse dans valeur_origine), convertie en devise de tenue, répartie comme la valeur d'origine.
    const tauxConversion = piece.devise === 'XOF' ? 1 : Number(piece.tauxChange ?? '1');
    const tvaDeductibleTotale = ligne.tva_recuperable ? Number(ligne.tva ?? '0') * tauxConversion : 0;
    const tvaDeductibleParFiche = lot
      ? tvaDeductibleTotale.toFixed(2)
      : (tvaDeductibleTotale / Number(ligne.quantite_conforme)).toFixed(2);
    const montantTtcParFiche = (Number(valeurParFiche) + Number(tvaDeductibleParFiche)).toFixed(2);

    const mode = piece.modeEntree ?? 'ACHAT';
    const evenement = evenementComptable(mode);
    for (let i = 0; i < nb; i += 1) {
      if (ligne.nature_calculee === 'IMMOBILISATION' && inscritALactif(mode) && evenement) {
        await this.ecritures.assurerRegle(
          client,
          entiteId,
          evenement,
          ligne.categorie_id,
          piece.dateReception,
        );
      }
      const codeBien = await this.masques.genererCodeBien(client, entiteId, {
        categorieId: ligne.categorie_id,
        siteCode,
        annee,
      });
      const sn = series.rows[i]?.numero_serie ?? null;
      const bien = await client.query<{ id: string }>(
        `INSERT INTO patrimoine.bien
           (entite_id, code_bien, libelle, categorie_id, nature, numero_serie, quantite,
            origine_creation, mode_entree, piece_entree_id, statut, date_acquisition,
            fournisseur_id, numero_facture, valeur_acquisition_ht, frais_accessoires, valeur_origine,
            devise_origine, montant_devise_origine, taux_change, localisation_id, site_id, cree_par)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'PIECE_ENTREE',$8,$9,'RECEPTIONNE',$10::date,
                 $11,$12,$13::numeric,$14::numeric,$15::numeric,$16,$17::numeric,$18::numeric,$19,$20,$21)
         RETURNING id`,
        [
          entiteId,
          codeBien,
          ligne.libelle,
          ligne.categorie_id,
          ligne.nature_calculee,
          sn,
          lot ? Number(ligne.quantite_conforme) : 1,
          mode,
          pieceId,
          piece.dateAcquisition,
          piece.fournisseurId,
          piece.numeroFacture ?? null,
          lot
            ? (Number(ligne.prix_unitaire_ht) * Number(ligne.quantite_conforme)).toFixed(2)
            : ligne.prix_unitaire_ht,
          lot
            ? ligne.frais_accessoires
            : (Number(ligne.frais_accessoires) / Number(ligne.quantite_conforme)).toFixed(2),
          valeurParFiche,
          piece.devise === 'XOF' ? null : piece.devise,
          piece.devise === 'XOF' ? null : valeurParFiche,
          piece.devise === 'XOF' ? null : piece.tauxChange,
          piece.localisationReceptionId,
          siteId,
          utilisateurId,
        ],
      );
      if (series.rows[i]) {
        await client.query(`UPDATE acquisition.unite_ligne_entree SET bien_cree_id = $2 WHERE id = $1`, [
          series.rows[i]!.id,
          bien.rows[0]!.id,
        ]);
      }
      await this.journal.insererCreation(
        client,
        entiteId,
        utilisateurId,
        'bien',
        bien.rows[0]!.id,
        { codeBien, statut: 'RECEPTIONNE' },
        contexte,
      );
      if (ligne.nature_calculee === 'IMMOBILISATION' && inscritALactif(mode) && evenement) {
        const bienId = bien.rows[0]!.id;
        // AJ-01 : un bien reçu en don ou legs est financé par une subvention d'investissement (compte 14),
        // reprise au résultat au rythme de l'amortissement.
        let compteSubvention: string | undefined;
        if (mode === 'DON' || mode === 'LEGS') {
          compteSubvention = '1418';
          await client.query(
            `INSERT INTO comptabilite.subvention_investissement
               (entite_id, bien_id, origine, organisme, compte, montant, date_octroi, source_type, source_id, cree_par)
             SELECT $1, $2, $3,
                    left(coalesce(f.raison_sociale, p.reference_acte, 'Donateur non précisé'), 200),
                    $4, $5::numeric, $6::date, 'PIECE_ENTREE', p.id, $7
             FROM acquisition.piece_entree p
             LEFT JOIN referentiel.fournisseur f ON f.id = p.fournisseur_id
             WHERE p.id = $8 AND $5::numeric > 0
             ON CONFLICT DO NOTHING`,
            [
              entiteId,
              bienId,
              mode,
              compteSubvention,
              valeurParFiche,
              piece.dateReception,
              utilisateurId,
              piece.id,
            ],
          );
        }
        await this.ecritures.generer(client, {
          entiteId,
          evenement,
          categorieId: ligne.categorie_id,
          bienId,
          dateComptable: piece.dateReception,
          sourceType: 'PIECE_ENTREE',
          sourceId: piece.id,
          libelle: `${codeBien} ${ligne.libelle}`,
          montants: {
            VALEUR_ORIGINE: valeurParFiche,
            TVA_DEDUCTIBLE: tvaDeductibleParFiche,
            MONTANT_TTC: montantTtcParFiche,
          },
          ...(compteSubvention ? { comptes: { COMPTE_SUBVENTION: compteSubvention } } : {}),
          tiers: { FOURNISSEUR: piece.fournisseurId ?? null },
          utilisateurId,
        });
      }
    }
  }

  private async assurerCreditBail(client: PoolClient, entiteId: string): Promise<void> {
    const p = await client.query<{ traitement_credit_bail: string | null }>(
      `SELECT traitement_credit_bail FROM referentiel.parametre_entite
       WHERE entite_id = $1 AND statut = 'VALIDE' ORDER BY date_effet DESC LIMIT 1`,
      [entiteId],
    );
    if (!p.rows[0]?.traitement_credit_bail) {
      throw new ErreurMetier(
        'PARAMETRES_ENTITE_NON_VALIDES',
        'Le traitement comptable du crédit-bail n’est pas paramétré.',
        { regle: 'Q-50' },
      );
    }
  }

  private async assurerMethodeEstimation(client: PoolClient, id: string): Promise<void> {
    const r = await client.query(
      `SELECT 1 FROM referentiel.valeur_referentiel
       WHERE id = $1 AND type_referentiel = 'METHODE_ESTIMATION' AND actif`,
      [id],
    );
    if (!r.rows[0]) throw new ErreurMetier('REQUETE_INVALIDE', 'Méthode d’estimation introuvable.');
  }

  private async controlerPlafonds(client: PoolClient, entiteId: string, pieceId: string): Promise<void> {
    const lignes = await client.query<{
      ligne_commande_id: string | null;
      quantite_conforme: string;
    }>(
      `SELECT ligne_commande_id, quantite_conforme::text FROM acquisition.ligne_piece_entree WHERE piece_entree_id = $1`,
      [pieceId],
    );
    for (const l of lignes.rows) {
      if (!l.ligne_commande_id) continue;
      const cmd = await client.query<{
        quantite_commandee: string;
        quantite_acceptee: string;
        soldee: boolean;
      }>(
        `SELECT quantite_commandee::text, quantite_acceptee::text, soldee
         FROM acquisition.ligne_commande WHERE id = $1 AND entite_id = $2`,
        [l.ligne_commande_id, entiteId],
      );
      if (!cmd.rows[0] || cmd.rows[0]!.soldee) {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Ligne de commande indisponible.');
      }
      if (
        Number(cmd.rows[0]!.quantite_acceptee) + Number(l.quantite_conforme) >
        Number(cmd.rows[0]!.quantite_commandee)
      ) {
        throw new ErreurMetier(
          'RECEPTION_SUPERIEURE_A_COMMANDE',
          'La quantité acceptée dépasse le reliquat de la commande.',
          { regle: 'RG-ACQ-02' },
        );
      }
    }
  }

  private async controlerPeriode(client: PoolClient, entiteId: string, date: string): Promise<void> {
    const cloturee = await client.query(
      `SELECT 1 FROM comptabilite.periode
       WHERE entite_id = $1 AND statut = 'CLOTUREE' AND $2::date BETWEEN date_debut AND date_fin
       LIMIT 1`,
      [entiteId, date],
    );
    if (cloturee.rows[0]) {
      throw new ErreurMetier('PERIODE_CLOTUREE', 'La période comptable est clôturée pour cette date.', {
        regle: 'RG-T06',
      });
    }
  }

  private async recalculerCommande(client: PoolClient, commandeId: string): Promise<void> {
    const lignes = await client.query<{
      quantite_commandee: string;
      quantite_acceptee: string;
      soldee: boolean;
    }>(
      `SELECT quantite_commandee::text, quantite_acceptee::text, soldee
       FROM acquisition.ligne_commande WHERE commande_id = $1`,
      [commandeId],
    );
    const rows = lignes.rows;
    const toutesCloses = rows.every(
      (l) => l.soldee || Number(l.quantite_acceptee) >= Number(l.quantite_commandee),
    );
    const uneAcceptee = rows.some((l) => Number(l.quantite_acceptee) > 0);
    const uneSoldee = rows.some((l) => l.soldee);
    const toutesRecues = rows.every((l) => Number(l.quantite_acceptee) >= Number(l.quantite_commandee));
    let statut = 'OUVERTE';
    if (toutesCloses && uneSoldee) statut = 'SOLDEE';
    else if (toutesRecues) statut = 'RECEPTIONNEE';
    else if (uneAcceptee) statut = 'PARTIELLEMENT_RECEPTIONNEE';
    await client.query(
      `UPDATE acquisition.commande SET statut = $2, modifie_le = now(), version = version + 1 WHERE id = $1`,
      [commandeId, statut],
    );
  }

  private async assurerLocal(client: PoolClient, entiteId: string, id: string): Promise<void> {
    const r = await client.query<{ niveau: string; statut: string }>(
      `SELECT niveau, statut FROM referentiel.localisation WHERE id = $1 AND entite_id = $2`,
      [id, entiteId],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Localisation introuvable.');
    if (r.rows[0]!.statut !== 'ACTIF')
      throw new ErreurMetier('REQUETE_INVALIDE', 'Le local de réception doit être actif.');
    if (!['LOCAL', 'SITE', 'BATIMENT', 'ETAGE'].includes(r.rows[0]!.niveau)) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'Le local de réception doit être un local ou un site de stockage.',
      );
    }
  }

  private async chargerLignesEnrichies(client: PoolClient, pieceId: string): Promise<LigneDb[]> {
    const r = await client.query<LigneDb>(
      `SELECT l.id, l.ligne_commande_id, l.categorie_id, l.libelle, l.quantite_recue::text, l.quantite_conforme::text,
              l.quantite_non_conforme::text, l.motif_non_conformite, l.prix_unitaire_ht::text, l.tva::text,
              l.frais_accessoires::text, l.valeur_origine::text, l.nature_calculee, c.mode_gestion,
              NULL::integer AS duree_mois, NULL::text AS seuil,
              coalesce(p.tva_recuperable, true) AS tva_recuperable
       FROM acquisition.ligne_piece_entree l
       JOIN referentiel.categorie c ON c.id = l.categorie_id
       LEFT JOIN LATERAL (
         SELECT tva_recuperable FROM referentiel.parametre_comptable_categorie
         WHERE categorie_id = c.id AND statut = 'VALIDE' AND date_effet <= current_date
         ORDER BY date_effet DESC LIMIT 1
       ) p ON true
       WHERE l.piece_entree_id = $1 ORDER BY l.rang`,
      [pieceId],
    );
    return r.rows;
  }

  private async verrouiller(
    client: PoolClient,
    entiteId: string,
    id: string,
    version: number,
  ): Promise<PieceEntree> {
    const r = await client.query<{ version: number }>(
      `SELECT version FROM acquisition.piece_entree WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Pièce d’entrée introuvable.');
    if (r.rows[0]!.version !== version) {
      throw new ErreurMetier('CONFLIT_DE_VERSION', 'Le PV a été modifié entre-temps.');
    }
    return this.vue(client, entiteId, id);
  }

  private async vue(client: PoolClient, entiteId: string, id: string): Promise<PieceEntree> {
    const p = await client.query<PieceDb>(
      `SELECT id, entite_id, type_piece, mode_entree, numero, numero_ordre_entree, statut, commande_id,
              fournisseur_id, numero_facture, date_facture::text, date_reception::text, date_acquisition::text,
              localisation_id, devise, taux_change::text, reference_acte, date_acte::text, methode_estimation_id,
              piece_mouvement_origine_id, entite_cedante_id,
              initie_par, soumis_le, valide_par, valide_le,
              motif_rejet, instance_circuit_id, version, cree_le, cree_par, modifie_le, modifie_par
       FROM acquisition.piece_entree WHERE entite_id = $1 AND id = $2`,
      [entiteId, id],
    );
    if (!p.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Pièce d’entrée introuvable.');
    const lignes = await client.query<{
      id: string;
      ligne_commande_id: string | null;
      categorie_id: string;
      libelle: string;
      quantite_recue: string;
      quantite_conforme: string;
      quantite_non_conforme: string;
      motif_non_conformite: string | null;
      prix_unitaire_ht: string;
      tva: string | null;
      frais_accessoires: string;
      valeur_origine: string;
      nature_calculee: string | null;
    }>(
      `SELECT id, ligne_commande_id, categorie_id, libelle, quantite_recue::text, quantite_conforme::text,
              quantite_non_conforme::text, motif_non_conformite, prix_unitaire_ht::text, tva::text,
              frais_accessoires::text, valeur_origine::text, nature_calculee
       FROM acquisition.ligne_piece_entree WHERE piece_entree_id = $1 ORDER BY rang`,
      [id],
    );
    const biens = await client.query<{ id: string; piece_entree_id: string }>(
      `SELECT id, piece_entree_id FROM patrimoine.bien WHERE piece_entree_id = $1`,
      [id],
    );
    const unites = await client.query<{
      ligne_id: string;
      numero_serie: string | null;
      bien_cree_id: string | null;
    }>(
      `SELECT u.ligne_id, u.numero_serie, u.bien_cree_id
       FROM acquisition.unite_ligne_entree u
       JOIN acquisition.ligne_piece_entree l ON l.id = u.ligne_id
       WHERE l.piece_entree_id = $1 ORDER BY u.rang`,
      [id],
    );
    void biens;
    const row = p.rows[0]!;
    return {
      id: row.id,
      entiteId: row.entite_id,
      numero: row.numero,
      identifiantProvisoire: row.id.slice(0, 8).toUpperCase(),
      statut: row.statut as StatutPiece,
      initiateurId: row.initie_par,
      instanceCircuitId: row.instance_circuit_id,
      etapeCourante: null,
      dateSoumission: row.soumis_le?.toISOString() ?? null,
      dateValidation: row.valide_le?.toISOString() ?? null,
      motifRejet: row.motif_rejet,
      documentId: null,
      typePiece: row.type_piece as PieceEntree['typePiece'],
      modeEntree: row.mode_entree as PieceEntree['modeEntree'],
      commandeId: row.commande_id,
      fournisseurId: row.fournisseur_id,
      ...(row.numero_facture ? { numeroFacture: row.numero_facture } : {}),
      dateFacture: row.date_facture,
      dateReception: row.date_reception!,
      dateAcquisition: row.date_acquisition,
      localisationReceptionId: row.localisation_id,
      devise: row.devise as PieceEntree['devise'],
      tauxChange: row.taux_change,
      ...(row.reference_acte ? { referenceActe: row.reference_acte } : {}),
      ...(row.piece_mouvement_origine_id ? { pieceMouvementOrigineId: row.piece_mouvement_origine_id } : {}),
      ...(row.entite_cedante_id ? { entiteCedanteId: row.entite_cedante_id } : {}),
      ordreEntreeNumero: row.numero_ordre_entree,
      lignes: lignes.rows.map((l) => {
        const sns = unites.rows
          .filter((u) => u.ligne_id === l.id)
          .map((u) => u.numero_serie)
          .filter(Boolean) as string[];
        const crees = unites.rows
          .filter((u) => u.ligne_id === l.id && u.bien_cree_id)
          .map((u) => u.bien_cree_id!);
        return {
          id: l.id,
          ligneCommandeId: l.ligne_commande_id,
          categorieId: l.categorie_id,
          libelle: l.libelle,
          quantiteRecue: quantiteEntiere(l.quantite_recue),
          quantiteConforme: quantiteEntiere(l.quantite_conforme),
          quantiteNonConforme: quantiteEntiere(l.quantite_non_conforme),
          ...(l.motif_non_conformite ? { motifNonConformite: l.motif_non_conformite } : {}),
          prixUnitaireHt: l.prix_unitaire_ht,
          ...(l.tva ? { montantTva: l.tva } : {}),
          fraisAccessoires: l.frais_accessoires,
          valeurOrigine: l.valeur_origine,
          ...(sns.length ? { numerosSerie: sns } : {}),
          natureCalculee: l.nature_calculee as LignePieceEntree['natureCalculee'],
          ...(crees.length ? { biensCreesIds: crees } : {}),
        };
      }),
      version: row.version,
      creeLe: row.cree_le.toISOString(),
      creePar: row.cree_par,
      ...(row.modifie_le ? { modifieLe: row.modifie_le.toISOString() } : {}),
      ...(row.modifie_par ? { modifiePar: row.modifie_par } : {}),
    };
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
    }>(
      `SELECT empreinte_requete, statut, reponse FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`,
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
       VALUES ($1,$2,$3,'POST',$4,$5)`,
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
      `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = $3, reponse = $4::jsonb
       WHERE utilisateur_id = $1 AND cle = $2`,
      [utilisateurId, cle, codeHttp, JSON.stringify(reponse)],
    );
  }
}
