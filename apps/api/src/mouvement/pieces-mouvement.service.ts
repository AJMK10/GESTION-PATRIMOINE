import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type {
  Affectation,
  DemandeAffectation,
  DemandeRestitution,
  DemandeSignature,
  DemandeTransfert,
  PageAffectation,
  PieceMouvement,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { PlansAmortissementService } from '../comptabilite/plans-amortissement.service.js';
import { TraitementsDotationService } from '../comptabilite/traitements-dotation.service.js';
import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { MoteurEcritures } from '../socle/comptabilite/moteur-ecritures.service.js';
import { NotificationsService } from '../socle/notifications/notifications.service.js';
import { NumerotationService } from '../socle/numerotation/numerotation.service.js';
import { estEnValidationSimple } from '../socle/validation-simple.js';
import { DocumentsMouvementService } from './documents-mouvement.service.js';

/** UUID déterministe pour l’idempotence des notifications. */
function uuidEvenement(cle: string): string {
  const h = createHash('sha256').update(cle).digest();
  const b = Buffer.from(h.subarray(0, 16));
  b[6] = (b[6]! & 0x0f) | 0x50;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = b.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function libelleTypePiece(type: string): string {
  if (type === 'BORDEREAU_TRANSFERT') return 'bordereau de transfert';
  if (type === 'PV_DECHARGE') return 'PV de décharge';
  if (type === 'PIECE_ANNULATION') return 'contre-pièce';
  return 'PV de prise en charge';
}

/** Remise en main propre signée à l'écran : signature dessinée (PNG en data URL) et photos du bien. */
export interface RemiseSurPlace {
  signaturePng: string;
  photosDocumentIds: string[];
}

interface PieceDb {
  id: string;
  entite_id: string;
  type_piece: string;
  type_transfert: string | null;
  numero: string | null;
  statut: string;
  type_affectation: string | null;
  date_effet: string;
  motif: string | null;
  localisation_destination_id: string | null;
  structure_destination_id: string | null;
  detenteur_agent_id: string | null;
  detenteur_structure_id: string | null;
  projet_id: string | null;
  mode_signature: string | null;
  signataire_agent_id: string | null;
  signe_le: Date | null;
  motif_refus_signature: string | null;
  piece_annulee_id: string | null;
  instance_circuit_id: string | null;
  initie_par: string;
  soumis_le: Date | null;
  valide_par: string | null;
  valide_le: Date | null;
  motif_rejet: string | null;
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
}

interface LigneDb {
  id: string;
  bien_id: string;
  code_bien: string;
  libelle: string;
  statut_bien_avant: string | null;
  statut_bien_apres: string | null;
  origine_localisation_id: string | null;
  origine_structure_id: string | null;
  origine_detenteur_agent_id: string | null;
  destination_localisation_id: string | null;
  destination_structure_id: string | null;
  destination_detenteur_agent_id: string | null;
  destination_detenteur_structure_id: string | null;
  etat_code: string | null;
  date_mise_en_service: string | null;
}

interface BienDb {
  id: string;
  code_bien: string;
  libelle: string;
  statut: string;
  statut_etiquetage: string;
  localisation_id: string | null;
  site_id: string | null;
  structure_id: string | null;
  detenteur_agent_id: string | null;
  detenteur_structure_id: string | null;
  type_affectation: string | null;
  date_mise_en_service: string | null;
  date_acquisition: string;
  engagement_piece_id: string | null;
  quantite: number;
  version: number;
  verrou_comptable: boolean;
}

const STATUTS_ELIGIBLES = new Set(['EN_STOCK', 'EN_SERVICE']);

function statutApi(statutDb: string): PieceMouvement['statut'] {
  switch (statutDb) {
    case 'SOUMIS':
      return 'SOUMISE';
    case 'VALIDE':
      return 'VALIDEE';
    case 'EXPEDIE':
      return 'EXPEDIEE';
    case 'RECEPTIONNE':
      return 'RECEPTIONNEE';
    case 'CLOTURE':
      return 'CLOTUREE';
    case 'REJETE':
      return 'REJETEE';
    case 'ANNULE':
      return 'ANNULEE';
    case 'EN_VALIDATION':
      return 'EN_VALIDATION';
    default:
      return 'BROUILLON';
  }
}

function veille(dateIso: string): string {
  const d = new Date(`${dateIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Clôture les périodes ouvertes avant une nouvelle pièce.
 * - date_debut < dateEffet : fin = veille (RG-BIEN-03)
 * - date_debut >= dateEffet (même jour) : suppression pour éviter
 *   le chevauchement inclusif `ex_affectation_chevauchement` / historique
 */
async function cloturerPeriodesOuvertes(
  client: PoolClient,
  bienId: string,
  dateEffet: string,
  pieceFinType: string,
  pieceFinId: string,
  utilisateurId: string,
): Promise<void> {
  const dateFinPrec = veille(dateEffet);
  // Périodes ouvertes antérieures → clôturées la veille.
  await client.query(
    `UPDATE mouvement.affectation
     SET date_fin = $2::date, piece_fin_type = $3, piece_fin_id = $4,
         modifie_par = $5, modifie_le = now(), version = version + 1
     WHERE bien_id = $1 AND date_fin IS NULL AND date_debut < $6::date`,
    [bienId, dateFinPrec, pieceFinType, pieceFinId, utilisateurId, dateEffet],
  );
  // Périodes déjà clôturées qui chevauchent encore [dateEffet, ∞) → raccourcies.
  await client.query(
    `UPDATE mouvement.affectation
     SET date_fin = $2::date, piece_fin_type = coalesce(piece_fin_type, $3),
         piece_fin_id = coalesce(piece_fin_id, $4::uuid),
         modifie_par = $5, modifie_le = now(), version = version + 1
     WHERE bien_id = $1 AND date_fin IS NOT NULL AND date_fin >= $6::date AND date_debut < $6::date`,
    [bienId, dateFinPrec, pieceFinType, pieceFinId, utilisateurId, dateEffet],
  );
  // Toute période (ouverte ou non) démarrant à/après dateEffet → supprimée.
  await client.query(`DELETE FROM mouvement.affectation WHERE bien_id = $1 AND date_debut >= $2::date`, [
    bienId,
    dateEffet,
  ]);
  await client.query(
    `UPDATE mouvement.historique_localisation
     SET date_fin = $2::date, modifie_par = $3, modifie_le = now(), version = version + 1
     WHERE bien_id = $1 AND date_fin IS NULL AND date_debut < $4::date`,
    [bienId, dateFinPrec, utilisateurId, dateEffet],
  );
  await client.query(
    `UPDATE mouvement.historique_localisation
     SET date_fin = $2::date, modifie_par = $3, modifie_le = now(), version = version + 1
     WHERE bien_id = $1 AND date_fin IS NOT NULL AND date_fin >= $4::date AND date_debut < $4::date`,
    [bienId, dateFinPrec, utilisateurId, dateEffet],
  );
  await client.query(
    `DELETE FROM mouvement.historique_localisation WHERE bien_id = $1 AND date_debut >= $2::date`,
    [bienId, dateEffet],
  );
}

/** Pièces de mouvement — PV de prise en charge (US-040 T1). */
@Injectable()
export class PiecesMouvementService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
    @Inject(PlansAmortissementService) private readonly plans: PlansAmortissementService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(MoteurEcritures) private readonly ecritures: MoteurEcritures,
    @Inject(DocumentsMouvementService) private readonly documents: DocumentsMouvementService,
    @Inject(TraitementsDotationService) private readonly dotations: TraitementsDotationService,
  ) {}

  /** Pièce non terminée qui engage le bien (PV / bordereau / décharge). */
  async lirePieceEngagement(entiteId: string, bienId: string): Promise<PieceMouvement | null> {
    return this.base.avecEntites([entiteId], async (client) => {
      const bien = await client.query<{ engagement_piece_id: string | null }>(
        `SELECT engagement_piece_id FROM patrimoine.bien WHERE entite_id = $1 AND id = $2`,
        [entiteId, bienId],
      );
      if (!bien.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable.');
      const pieceId = bien.rows[0]!.engagement_piece_id;
      if (!pieceId) return null;
      return this.vue(client, entiteId, pieceId);
    });
  }

  async listerAffectationsBien(
    entiteId: string,
    bienId: string,
    page: number,
    taille: number,
  ): Promise<PageAffectation> {
    return this.base.avecEntites([entiteId], async (client) => {
      const existe = await client.query(`SELECT 1 FROM patrimoine.bien WHERE entite_id = $1 AND id = $2`, [
        entiteId,
        bienId,
      ]);
      if (!existe.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable.');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM mouvement.affectation WHERE entite_id = $1 AND bien_id = $2`,
        [entiteId, bienId],
      );
      const rows = await client.query<{
        id: string;
        bien_id: string;
        type_affectation: string;
        detenteur_agent_id: string | null;
        detenteur_structure_id: string | null;
        agent_libelle: string | null;
        structure_libelle: string | null;
        structure_id: string;
        localisation_id: string;
        localisation_libelle: string | null;
        projet_id: string | null;
        date_debut: string;
        date_fin: string | null;
        piece_id: string;
        numero: string | null;
      }>(
        `SELECT a.id, a.bien_id, a.type_affectation, a.detenteur_agent_id, a.detenteur_structure_id,
                CASE WHEN ag.id IS NOT NULL THEN trim(coalesce(ag.prenoms, '') || ' ' || coalesce(ag.nom, '')) ELSE NULL END AS agent_libelle,
                st.libelle AS structure_libelle, a.structure_id, a.localisation_id,
                loc.libelle AS localisation_libelle, a.projet_id,
                a.date_debut::text, a.date_fin::text, a.piece_id, p.numero
         FROM mouvement.affectation a
         LEFT JOIN referentiel.agent ag ON ag.id = a.detenteur_agent_id
         LEFT JOIN referentiel.structure st ON st.id = a.detenteur_structure_id
         LEFT JOIN referentiel.localisation loc ON loc.id = a.localisation_id
         LEFT JOIN mouvement.piece_mouvement p ON p.id = a.piece_id
         WHERE a.entite_id = $1 AND a.bien_id = $2
         ORDER BY a.date_debut DESC
         LIMIT $3 OFFSET $4`,
        [entiteId, bienId, taille, (page - 1) * taille],
      );
      const donnees: Affectation[] = rows.rows.map((r) => ({
        id: r.id,
        bienId: r.bien_id,
        typeAffectation: r.type_affectation as Affectation['typeAffectation'],
        detenteur: r.detenteur_agent_id
          ? {
              type: 'AGENT',
              id: r.detenteur_agent_id,
              ...(r.agent_libelle ? { libelle: r.agent_libelle } : {}),
            }
          : {
              type: 'STRUCTURE',
              id: r.detenteur_structure_id!,
              ...(r.structure_libelle ? { libelle: r.structure_libelle } : {}),
            },
        structureId: r.structure_id,
        localisationId: r.localisation_id,
        ...(r.projet_id ? { projetId: r.projet_id } : {}),
        dateDebut: r.date_debut,
        dateFin: r.date_fin,
        active: r.date_fin === null,
        pieceMouvementId: r.piece_id,
        ...(r.numero ? { numeroPiece: r.numero } : {}),
      }));
      return {
        page,
        taille,
        total: Number(total.rows[0]?.n ?? 0),
        donnees,
      };
    });
  }

  async lire(entiteId: string, id: string): Promise<PieceMouvement> {
    return this.base.avecEntites([entiteId], async (client) => this.vue(client, entiteId, id));
  }

  async affecterBien(
    entiteId: string,
    bienId: string,
    utilisateurId: string,
    demande: DemandeAffectation,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ piece: PieceMouvement; rejouee: boolean }> {
    const empreinte = createHash('sha256')
      .update(JSON.stringify({ bienId, ...demande }))
      .digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const rejouee = await this.debutIdempotence(
        client,
        utilisateurId,
        cleIdempotence,
        entiteId,
        `POST /api/v1/biens/${bienId}/affectations`,
        empreinte,
      );
      if (rejouee) return { piece: rejouee as PieceMouvement, rejouee: true };
      try {
        const piece = await this.creerPv(client, entiteId, [bienId], utilisateurId, demande, contexte);
        if (demande.soumettreDirectement) {
          await this.passerSoumis(client, entiteId, piece.id, piece.version, utilisateurId, contexte);
        }
        const vue = await this.vue(client, entiteId, piece.id);
        await this.terminerIdempotence(client, utilisateurId, cleIdempotence, 201, vue);
        return { piece: vue, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  /** Création multi-biens d'un PV (conversion panier US-045) — idempotence gérée par l'appelant. */
  async creerAffectationMulti(
    entiteId: string,
    bienIds: string[],
    utilisateurId: string,
    demande: DemandeAffectation,
    contexte: ContexteTrace,
  ): Promise<PieceMouvement> {
    if (bienIds.length === 0) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Au moins un bien est requis.');
    }
    return this.base.avecEntites([entiteId], async (client) => {
      const piece = await this.creerPv(client, entiteId, bienIds, utilisateurId, demande, contexte);
      return this.vue(client, entiteId, piece.id);
    });
  }

  async creerTransfertMulti(
    entiteId: string,
    bienIds: string[],
    utilisateurId: string,
    demande: DemandeTransfert,
    contexte: ContexteTrace,
  ): Promise<PieceMouvement> {
    if (bienIds.length === 0) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Au moins un bien est requis.');
    }
    return this.base.avecEntites([entiteId], async (client) => {
      const piece = await this.creerBordereauMulti(
        client,
        entiteId,
        bienIds,
        utilisateurId,
        demande,
        contexte,
      );
      return this.vue(client, entiteId, piece.id);
    });
  }

  async creerRestitutionMulti(
    entiteId: string,
    bienIds: string[],
    utilisateurId: string,
    demande: DemandeRestitution,
    contexte: ContexteTrace,
  ): Promise<PieceMouvement> {
    if (bienIds.length === 0) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Au moins un bien est requis.');
    }
    return this.base.avecEntites([entiteId], async (client) => {
      const piece = await this.creerDechargeMulti(
        client,
        entiteId,
        bienIds,
        utilisateurId,
        demande,
        contexte,
      );
      return this.vue(client, entiteId, piece.id);
    });
  }

  async soumettre(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<PieceMouvement> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.passerSoumis(client, entiteId, id, versionAttendue, utilisateurId, contexte);
      return this.vue(client, entiteId, id);
    });
  }

  async restituerBien(
    entiteId: string,
    bienId: string,
    utilisateurId: string,
    demande: DemandeRestitution,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ piece: PieceMouvement; rejouee: boolean }> {
    const empreinte = createHash('sha256')
      .update(JSON.stringify({ bienId, ...demande }))
      .digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const rejouee = await this.debutIdempotence(
        client,
        utilisateurId,
        cleIdempotence,
        entiteId,
        `POST /api/v1/biens/${bienId}/restitutions`,
        empreinte,
      );
      if (rejouee) return { piece: rejouee as PieceMouvement, rejouee: true };
      try {
        const piece = await this.creerDecharge(client, entiteId, bienId, utilisateurId, demande, contexte);
        if (demande.soumettreDirectement) {
          await this.passerSoumis(client, entiteId, piece.id, piece.version, utilisateurId, contexte);
        }
        const vue = await this.vue(client, entiteId, piece.id);
        await this.terminerIdempotence(client, utilisateurId, cleIdempotence, 201, vue);
        return { piece: vue, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async transfererBien(
    entiteId: string,
    bienId: string,
    utilisateurId: string,
    demande: DemandeTransfert,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ piece: PieceMouvement; rejouee: boolean }> {
    const empreinte = createHash('sha256')
      .update(JSON.stringify({ bienId, ...demande }))
      .digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const rejouee = await this.debutIdempotence(
        client,
        utilisateurId,
        cleIdempotence,
        entiteId,
        `POST /api/v1/biens/${bienId}/transferts`,
        empreinte,
      );
      if (rejouee) return { piece: rejouee as PieceMouvement, rejouee: true };
      try {
        const piece = await this.creerBordereau(client, entiteId, bienId, utilisateurId, demande, contexte);
        if (demande.soumettreDirectement) {
          await this.passerSoumis(client, entiteId, piece.id, piece.version, utilisateurId, contexte);
        }
        const vue = await this.vue(client, entiteId, piece.id);
        await this.terminerIdempotence(client, utilisateurId, cleIdempotence, 201, vue);
        return { piece: vue, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async valider(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<PieceMouvement> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'SOUMIS' && avant.statut !== 'EN_VALIDATION') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Cette pièce n’est pas en attente de validation.');
      }
      const simple =
        avant.type_transfert !== 'INTER_ENTITES' && (await estEnValidationSimple(client, entiteId));
      if (avant.initie_par === utilisateurId && !simple) {
        throw new ErreurMetier('SEPARATION_DES_TACHES', 'L’initiateur ne peut pas valider sa propre pièce.', {
          regle: 'RG-DRT-01',
        });
      }
      return this.appliquerValidation(client, entiteId, avant, utilisateurId, simple, contexte);
    });
  }

  /**
   * Numérote la pièce et applique ses effets. En validation simple (V066), elle est close aussitôt :
   * ni signature, ni acheminement à réceptionner.
   */
  private async appliquerValidation(
    client: PoolClient,
    entiteId: string,
    avant: PieceDb,
    utilisateurId: string,
    simple: boolean,
    contexte: ContexteTrace,
  ): Promise<PieceMouvement> {
    const entite = await client.query<{ code: string }>(`SELECT code FROM referentiel.entite WHERE id = $1`, [
      entiteId,
    ]);
    const id = avant.id;
    const sansControle = avant.initie_par === utilisateurId;
    const annee = avant.date_effet.slice(0, 4);
    const prefixe =
      avant.type_piece === 'BORDEREAU_TRANSFERT'
        ? 'BTR'
        : avant.type_piece === 'PV_DECHARGE'
          ? 'PVD'
          : avant.type_piece === 'PIECE_ANNULATION'
            ? 'ANN'
            : 'PPC';
    const seq = await this.numeros.prochain(client, entiteId, prefixe, annee);
    const numero = `${prefixe}-${entite.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`;

    if (avant.type_piece !== 'PIECE_ANNULATION') {
      const lignesAvant = await this.lignes(client, id);
      await this.assurerHorsCampagneBloquante(
        client,
        entiteId,
        lignesAvant.flatMap((l) => [l.origine_localisation_id, l.destination_localisation_id]),
      );
    }

    if (avant.type_piece === 'PIECE_ANNULATION') {
      await client.query(
        `UPDATE mouvement.piece_mouvement
         SET statut = 'VALIDE', numero = $2, valide_par = $3, valide_le = now(), sans_controle = $4,
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, numero, utilisateurId, sansControle],
      );
      const pieceValidee = await this.verrouillerLibre(client, entiteId, id);
      await this.appliquerEffetsAnnulation(client, entiteId, pieceValidee, utilisateurId, contexte);
      await client.query(
        `UPDATE mouvement.piece_mouvement
         SET statut = 'CLOTURE', modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, utilisateurId],
      );
    } else if (avant.type_piece === 'BORDEREAU_TRANSFERT') {
      await client.query(
        `UPDATE mouvement.piece_mouvement
         SET statut = 'VALIDE', numero = $2, valide_par = $3, valide_le = now(), sans_controle = $4,
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, numero, utilisateurId, sansControle],
      );
      const pieceValidee = await this.verrouillerLibre(client, entiteId, id);
      const enTransit =
        !simple && (avant.type_transfert === 'INTER_SITES' || avant.type_transfert === 'INTER_ENTITES');
      await this.appliquerEffetsTransfert(client, entiteId, pieceValidee, enTransit, utilisateurId, contexte);
      await client.query(
        `UPDATE mouvement.piece_mouvement
         SET statut = $3, modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        // Expédié : la réception (MVT-02) reste à faire.
        [id, utilisateurId, enTransit ? 'EXPEDIE' : 'CLOTURE'],
      );
    } else {
      await client.query(
        `UPDATE mouvement.piece_mouvement
         SET statut = 'VALIDE', numero = $2, valide_par = $3, valide_le = now(), sans_controle = $4,
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, numero, utilisateurId, sansControle],
      );
      // Remise signée à l'écran : même en validation simple, la pièce attend la signature du détenteur.
      if (simple && avant.mode_signature !== 'TABLETTE') {
        await this.cloreSansSignature(client, entiteId, avant, utilisateurId, contexte);
      }
    }
    const apres = await this.vue(client, entiteId, id);
    await this.journal.insererModification(
      client,
      entiteId,
      utilisateurId,
      'piece_mouvement',
      id,
      { statut: avant.statut },
      { statut: apres.statut, numero },
      contexte,
      avant.type_piece === 'PIECE_ANNULATION'
        ? 'Validation contre-pièce'
        : avant.type_piece === 'BORDEREAU_TRANSFERT'
          ? 'Validation bordereau transfert'
          : 'Validation PV prise en charge',
    );
    const libelle = libelleTypePiece(avant.type_piece);
    const initiateurId = avant.initie_par;
    if (initiateurId !== utilisateurId) {
      await this.notifications.emettreInApp(client, {
        entiteId,
        destinataireId: initiateurId,
        typeEvenement: 'TRAITEMENT_TERMINE',
        titre:
          avant.type_piece === 'BORDEREAU_TRANSFERT'
            ? 'Bordereau de transfert validé'
            : `${libelle.charAt(0).toUpperCase()}${libelle.slice(1)} validé`,
        message:
          avant.type_piece === 'BORDEREAU_TRANSFERT'
            ? apres.statut === 'EXPEDIEE'
              ? `Le bordereau « ${numero} » est validé. Le bien est en route : il reste à le réceptionner.`
              : `Le bordereau « ${numero} » est validé et clôturé. Le bien a changé de local.`
            : simple
              ? `Le ${libelle} « ${numero} » est validé et enregistré.`
              : `Le ${libelle} « ${numero} » est validé. Signature / clôture à finaliser.`,
        objetType: 'piece_mouvement',
        objetId: id,
        priorite: 'HAUTE',
        creePar: utilisateurId,
        evenementId: uuidEvenement(`piece-mouvement:valider:${id}:${initiateurId}`),
      });
    }
    if (avant.type_piece === 'BORDEREAU_TRANSFERT') {
      await this.notifications.notifierPermission(client, {
        entiteId,
        permissionCode: 'piece-mouvement:lire',
        exclusIds: [utilisateurId, initiateurId],
        typeEvenement: 'TRAITEMENT_TERMINE',
        titre: 'Transfert de bien enregistré',
        message: `Le bordereau « ${numero} » a été validé. Consultez la fiche bien (onglet Localisation).`,
        objetType: 'piece_mouvement',
        objetId: id,
        priorite: 'NORMALE',
        creePar: utilisateurId,
        evenementCle: uuidEvenement(`piece-mouvement:valider:${id}`),
      });
    } else if (avant.type_piece !== 'PIECE_ANNULATION' && !simple) {
      await this.notifications.notifierPermission(client, {
        entiteId,
        permissionCode: 'piece-mouvement:signer',
        exclusIds: [utilisateurId],
        typeEvenement: 'TACHE_A_TRAITER',
        titre: 'Pièce à signer / clôturer',
        message: `Le ${libelle} « ${numero} » est validé et attend une signature.`,
        objetType: 'piece_mouvement',
        objetId: id,
        priorite: 'HAUTE',
        creePar: utilisateurId,
        evenementCle: uuidEvenement(`piece-mouvement:signer:${id}`),
      });
    }
    return apres;
  }

  /** Validation simple : effets appliqués sans attendre de signature ; le détenteur est prévenu. */
  private async cloreSansSignature(
    client: PoolClient,
    entiteId: string,
    piece: PieceDb,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<void> {
    if (piece.type_piece === 'PV_DECHARGE') {
      await this.appliquerEffetsDecharge(client, entiteId, piece, utilisateurId, contexte);
    } else {
      await this.appliquerEffets(client, entiteId, piece, utilisateurId, contexte);
    }
    await client.query(
      `UPDATE mouvement.piece_mouvement
       SET statut = 'CLOTURE', modifie_par = $2, modifie_le = now(), version = version + 1
       WHERE id = $1`,
      [piece.id, utilisateurId],
    );
    if (piece.type_piece !== 'PV_PRISE_EN_CHARGE') return;
    const r = await client.query<{ utilisateur_id: string; biens: string }>(
      `SELECT u.id AS utilisateur_id,
              (SELECT string_agg(b.libelle, ', ' ORDER BY l.rang)
               FROM mouvement.ligne_mouvement l JOIN patrimoine.bien b ON b.id = l.bien_id
               WHERE l.piece_id = p.id) AS biens
       FROM mouvement.piece_mouvement p
       JOIN identite.utilisateur u ON u.agent_id = p.detenteur_agent_id AND u.statut = 'ACTIF'
       WHERE p.id = $1 AND u.id <> $2`,
      [piece.id, utilisateurId],
    );
    for (const { utilisateur_id, biens } of r.rows) {
      await this.notifications.emettreInApp(client, {
        entiteId,
        destinataireId: utilisateur_id,
        typeEvenement: 'TRAITEMENT_TERMINE',
        titre: 'Un bien vous est confié',
        message: `Vous êtes maintenant responsable de : ${biens}.`,
        objetType: 'piece_mouvement',
        objetId: piece.id,
        priorite: 'NORMALE',
        creePar: utilisateurId,
        evenementId: uuidEvenement(`piece-mouvement:confie:${piece.id}`),
      });
    }
  }

  async rejeter(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    motifRejet: string,
    contexte: ContexteTrace,
  ): Promise<PieceMouvement> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'SOUMIS' && avant.statut !== 'EN_VALIDATION') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Cette pièce ne peut pas être rejetée.');
      }
      if (avant.initie_par === utilisateurId) {
        throw new ErreurMetier('SEPARATION_DES_TACHES', 'L’initiateur ne peut pas rejeter sa propre pièce.', {
          regle: 'RG-DRT-01',
        });
      }
      await client.query(
        `UPDATE mouvement.piece_mouvement
         SET statut = 'REJETE', motif_rejet = $2,
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, motifRejet, utilisateurId],
      );
      await client.query(
        `UPDATE patrimoine.bien
         SET engagement_piece_type = NULL, engagement_piece_id = NULL,
             modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE engagement_piece_id = $1`,
        [id, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'piece_mouvement',
        id,
        { statut: avant.statut },
        { statut: apres.statut, motifRejet },
        contexte,
        motifRejet,
      );
      return apres;
    });
  }

  /** US-046 : retrait (non validée) ou création de contre-pièce (validée / clôturée). */
  async annuler(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    motifAnnulation: string,
    ligneIds: string[] | undefined,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ piece: PieceMouvement; creee: boolean; rejouee: boolean }> {
    const empreinte = createHash('sha256')
      .update(JSON.stringify({ id, motifAnnulation, ligneIds: ligneIds ?? null }))
      .digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const rejouee = await this.debutIdempotence(
        client,
        utilisateurId,
        cleIdempotence,
        entiteId,
        `POST /api/v1/pieces-mouvement/${id}/annulation`,
        empreinte,
      );
      if (rejouee) {
        const cache = rejouee as { piece: PieceMouvement; creee: boolean };
        return { piece: cache.piece, creee: cache.creee, rejouee: true };
      }
      try {
        const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
        if (avant.type_piece === 'PIECE_ANNULATION') {
          throw new ErreurMetier('TRANSITION_INTERDITE', 'Une contre-pièce ne peut pas être annulée ainsi.');
        }
        if (['BROUILLON', 'SOUMIS', 'EN_VALIDATION', 'REJETE'].includes(avant.statut)) {
          if (avant.initie_par !== utilisateurId) {
            throw new ErreurMetier('ACCES_REFUSE', 'Seul l’initiateur peut retirer une pièce non validée.');
          }
          await client.query(
            `UPDATE mouvement.piece_mouvement
             SET statut = 'ANNULE', motif_annulation = $2,
                 modifie_par = $3, modifie_le = now(), version = version + 1
             WHERE id = $1`,
            [id, motifAnnulation, utilisateurId],
          );
          await client.query(
            `UPDATE patrimoine.bien
             SET engagement_piece_type = NULL, engagement_piece_id = NULL,
                 modifie_par = $2, modifie_le = now(), version = version + 1
             WHERE engagement_piece_id = $1`,
            [id, utilisateurId],
          );
          const piece = await this.vue(client, entiteId, id);
          await this.journal.insererModification(
            client,
            entiteId,
            utilisateurId,
            'piece_mouvement',
            id,
            { statut: avant.statut },
            { statut: 'ANNULEE' },
            contexte,
            motifAnnulation,
          );
          await this.terminerIdempotence(client, utilisateurId, cleIdempotence, 200, { piece, creee: false });
          return { piece, creee: false, rejouee: false };
        }

        if (!['VALIDE', 'CLOTURE', 'EXPEDIE', 'RECEPTIONNE'].includes(avant.statut)) {
          throw new ErreurMetier('TRANSITION_INTERDITE', 'Cette pièce ne peut pas être annulée.');
        }

        const existante = await client.query(
          `SELECT 1 FROM mouvement.piece_mouvement
           WHERE piece_annulee_id = $1 AND statut NOT IN ('ANNULE', 'REJETE') LIMIT 1`,
          [id],
        );
        if (existante.rows[0]) {
          throw new ErreurMetier('TRANSITION_INTERDITE', 'Une contre-pièce existe déjà pour cette pièce.');
        }

        const toutes = await this.lignes(client, id);
        const selection =
          ligneIds && ligneIds.length > 0 ? toutes.filter((l) => ligneIds.includes(l.id)) : toutes;
        if (selection.length === 0) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'Aucune ligne à annuler.');
        }

        const dateEffet = new Date().toISOString().slice(0, 10);
        await this.assurerPeriodeOuverte(client, entiteId, dateEffet);

        for (const ligne of selection) {
          const bien = await this.chargerBien(client, entiteId, ligne.bien_id);
          if (bien.engagement_piece_id) {
            throw new ErreurMetier('BIEN_DEJA_ENGAGE', `Le bien ${bien.code_bien} est engagé.`);
          }
          if (avant.type_piece === 'PV_PRISE_EN_CHARGE' && bien.verrou_comptable) {
            throw new ErreurMetier(
              'CHAMP_COMPTABLE_VERROUILLE',
              'Après la première dotation, utiliser une restitution / révision (US-054).',
              { regle: 'RG-BIEN-04' },
            );
          }
          const dernier = await client.query<{ piece_id: string; numero: string | null }>(
            `SELECT p.id AS piece_id, p.numero
             FROM mouvement.ligne_mouvement l
             JOIN mouvement.piece_mouvement p ON p.id = l.piece_id
             WHERE l.bien_id = $1 AND p.entite_id = $2
               AND p.statut IN ('VALIDE', 'CLOTURE', 'EXPEDIE', 'RECEPTIONNE')
               AND p.type_piece <> 'PIECE_ANNULATION'
             ORDER BY coalesce(p.valide_le, p.modifie_le, p.cree_le) DESC
             LIMIT 1`,
            [ligne.bien_id, entiteId],
          );
          if (dernier.rows[0] && dernier.rows[0]!.piece_id !== id) {
            throw new ErreurMetier(
              'ANNULATION_IMPOSSIBLE_MOUVEMENT_POSTERIEUR',
              `Mouvement postérieur ${dernier.rows[0]!.numero ?? dernier.rows[0]!.piece_id}.`,
              { regle: 'RG-T04' },
            );
          }
        }

        const contreId = randomUUID();
        await client.query(
          `INSERT INTO mouvement.piece_mouvement
             (id, entite_id, type_piece, type_affectation, date_effet, motif,
              localisation_destination_id, structure_destination_id,
              detenteur_agent_id, detenteur_structure_id, projet_id,
              piece_annulee_id, motif_annulation, statut, initie_par, cree_par, version)
           VALUES ($1,$2,'PIECE_ANNULATION',$3,$4::date,$5,$6,$7,$8,$9,$10,$11,$12,'BROUILLON',$13,$13,1)`,
          [
            contreId,
            entiteId,
            avant.type_affectation,
            dateEffet,
            motifAnnulation,
            avant.localisation_destination_id,
            avant.structure_destination_id,
            avant.detenteur_agent_id,
            avant.detenteur_structure_id,
            avant.projet_id,
            id,
            motifAnnulation,
            utilisateurId,
          ],
        );

        let rang = 1;
        for (const ligne of selection) {
          await client.query(
            `INSERT INTO mouvement.ligne_mouvement
               (entite_id, piece_id, rang, bien_id, date_effet, statut_bien_avant,
                origine_localisation_id, origine_structure_id, origine_detenteur_agent_id, origine_detenteur_structure_id,
                destination_localisation_id, destination_structure_id,
                destination_detenteur_agent_id, destination_detenteur_structure_id,
                date_mise_en_service, cree_par)
             VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::date,$16)`,
            [
              entiteId,
              contreId,
              rang,
              ligne.bien_id,
              dateEffet,
              ligne.statut_bien_apres ?? null,
              ligne.destination_localisation_id,
              ligne.destination_structure_id,
              ligne.destination_detenteur_agent_id,
              ligne.destination_detenteur_structure_id,
              ligne.origine_localisation_id,
              ligne.origine_structure_id,
              ligne.origine_detenteur_agent_id,
              null,
              null,
              utilisateurId,
            ],
          );
          await client.query(
            `UPDATE patrimoine.bien
             SET engagement_piece_type = 'PIECE_ANNULATION', engagement_piece_id = $2,
                 modifie_par = $3, modifie_le = now(), version = version + 1
             WHERE id = $1`,
            [ligne.bien_id, contreId, utilisateurId],
          );
          rang += 1;
        }

        const piece = await this.vue(client, entiteId, contreId);
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'piece_mouvement',
          contreId,
          { typePiece: 'CONTRE_PIECE_ANNULATION', pieceAnnuleeId: id },
          contexte,
        );
        await this.terminerIdempotence(client, utilisateurId, cleIdempotence, 201, { piece, creee: true });
        return { piece, creee: true, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  /**
   * Signature simple d'un PV (WKF-03, MVT-01) : l'empreinte présentée doit être celle du document
   * affiché (sauf signature papier numérisée), le signataire en ligne doit être la personne désignée
   * sur la pièce ; la signature et le contenu signé sont tracés dans document.signature.
   */
  private async enregistrerSignature(
    client: PoolClient,
    entiteId: string,
    pieceId: string,
    typePiece: string,
    utilisateurId: string,
    demande: DemandeSignature,
    contexte: ContexteTrace,
    remise?: RemiseSurPlace,
  ): Promise<string | null> {
    const contenu = await this.documents.contenuASigner(client, entiteId, pieceId);
    if (demande.mode !== 'PAPIER_SCANNE' && demande.empreinteDocument.toLowerCase() !== contenu.empreinte) {
      throw new ErreurMetier(
        'DOCUMENT_MODIFIE',
        'Le document a changé depuis son affichage : rouvrez-le et relisez-le avant de signer.',
        { complements: { empreinteAttendue: contenu.empreinte } },
      );
    }
    if (demande.mode !== 'PAPIER_SCANNE' && demande.attestationVerification !== true) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Confirmez avoir lu le document avant de le signer.');
    }
    const parties = await client.query<{
      detenteur_agent_id: string | null;
      restituant_agent_id: string | null;
      agent_id: string | null;
    }>(
      `SELECT p.detenteur_agent_id, p.restituant_agent_id,
              (SELECT u.agent_id FROM identite.utilisateur u WHERE u.id = $2) AS agent_id
       FROM mouvement.piece_mouvement p WHERE p.id = $1`,
      [pieceId, utilisateurId],
    );
    const r = parties.rows[0]!;
    const attendu = typePiece === 'PV_DECHARGE' ? r.restituant_agent_id : r.detenteur_agent_id;
    if (demande.mode === 'PORTAIL' && attendu && r.agent_id !== attendu) {
      throw new ErreurMetier(
        'SIGNATAIRE_NON_AUTORISE',
        'Seule la personne désignée sur la pièce peut la signer depuis son portail.',
      );
    }
    const signataireAgentId = attendu ?? r.agent_id;
    const signePersonnellement = demande.mode === 'PORTAIL' || !attendu || r.agent_id === attendu;
    await client.query(
      `INSERT INTO document.signature
         (entite_id, objet_type, objet_id, signataire_utilisateur_id, signataire_agent_id, qualite,
          mode_signature, empreinte_signee, preuve, cree_par)
       VALUES ($1, 'piece_mouvement', $2, $3, $4, $5, $6, $7, $8::jsonb, $9)`,
      [
        entiteId,
        pieceId,
        signePersonnellement ? utilisateurId : null,
        signataireAgentId,
        typePiece === 'PV_DECHARGE'
          ? 'RESTITUANT'
          : typePiece === 'BORDEREAU_TRANSFERT'
            ? 'RECEPTIONNAIRE'
            : 'DETENTEUR',
        demande.mode === 'PORTAIL' ? 'SIMPLE_PORTAIL' : demande.mode,
        contenu.empreinte,
        JSON.stringify({
          recueilliPar: utilisateurId,
          adresseIp: contexte.adresseIp,
          agentUtilisateur: contexte.agentUtilisateur,
          empreintePresentee: demande.empreinteDocument.toLowerCase(),
          attestationLecture: demande.attestationVerification === true,
          documentSignatureManuscriteId: demande.documentSignatureManuscriteId ?? null,
          ...(remise
            ? { signatureManuscrite: remise.signaturePng, photosRemise: remise.photosDocumentIds }
            : {}),
          contenu: { gabarit: contenu.gabarit, modele: contenu.modele, donnees: contenu.donnees },
        }),
        utilisateurId,
      ],
    );
    return signataireAgentId;
  }

  async signer(
    entiteId: string,
    id: string,
    utilisateurId: string,
    demande: DemandeSignature,
    cleIdempotence: string,
    contexte: ContexteTrace,
    remise?: RemiseSurPlace,
  ): Promise<{ piece: PieceMouvement; rejouee: boolean }> {
    const empreinte = createHash('sha256')
      .update(JSON.stringify({ id, ...demande, remise: remise?.photosDocumentIds ?? null }))
      .digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const rejouee = await this.debutIdempotence(
        client,
        utilisateurId,
        cleIdempotence,
        entiteId,
        `POST /api/v1/pieces-mouvement/${id}/signatures`,
        empreinte,
      );
      if (rejouee) return { piece: rejouee as PieceMouvement, rejouee: true };
      try {
        const avant = await this.verrouillerLibre(client, entiteId, id);
        if (avant.statut !== 'VALIDE') {
          throw new ErreurMetier('TRANSITION_INTERDITE', 'Seule une pièce validée peut être signée.');
        }
        const signataireAgentId =
          demande.decision === 'SIGNER'
            ? await this.enregistrerSignature(
                client,
                entiteId,
                id,
                avant.type_piece,
                utilisateurId,
                demande,
                contexte,
                remise,
              )
            : null;
        if (demande.decision === 'REFUSER') {
          if (!demande.motif || demande.motif.trim().length < 3) {
            throw new ErreurMetier('REQUETE_INVALIDE', 'Motif obligatoire en cas de refus.');
          }
          await client.query(
            `UPDATE mouvement.piece_mouvement
             SET statut = 'REJETE', motif_rejet = $2, motif_refus_signature = $2,
                 modifie_par = $3, modifie_le = now(), version = version + 1
             WHERE id = $1`,
            [id, demande.motif.trim(), utilisateurId],
          );
          await client.query(
            `UPDATE patrimoine.bien
             SET engagement_piece_type = NULL, engagement_piece_id = NULL,
                 modifie_par = $2, modifie_le = now(), version = version + 1
             WHERE engagement_piece_id = $1`,
            [id, utilisateurId],
          );
        } else if (avant.type_piece === 'PV_DECHARGE') {
          await this.appliquerEffetsDecharge(client, entiteId, avant, utilisateurId, contexte);
          await client.query(
            `UPDATE mouvement.piece_mouvement
             SET statut = 'CLOTURE', signe_le = now(), signataire_agent_id = $4,
                 mode_signature = $3,
                 modifie_par = $2, modifie_le = now(), version = version + 1
             WHERE id = $1`,
            [id, utilisateurId, demande.mode, signataireAgentId],
          );
        } else {
          await this.appliquerEffets(client, entiteId, avant, utilisateurId, contexte);
          await client.query(
            `UPDATE mouvement.piece_mouvement
             SET statut = 'CLOTURE', signe_le = now(), signataire_agent_id = $4,
                 mode_signature = $3,
                 modifie_par = $2, modifie_le = now(), version = version + 1
             WHERE id = $1`,
            [id, utilisateurId, demande.mode, signataireAgentId],
          );
        }
        const piece = await this.vue(client, entiteId, id);
        await this.journal.insererModification(
          client,
          entiteId,
          utilisateurId,
          'piece_mouvement',
          id,
          { statut: avant.statut },
          { statut: piece.statut, decision: demande.decision },
          contexte,
          demande.decision === 'SIGNER' ? 'Signature PV' : demande.motif,
        );
        const libelle = libelleTypePiece(avant.type_piece);
        const ref = piece.numero ?? piece.identifiantProvisoire ?? id.slice(0, 8);
        const initiateurId = avant.initie_par;
        if (initiateurId !== utilisateurId) {
          await this.notifications.emettreInApp(client, {
            entiteId,
            destinataireId: initiateurId,
            typeEvenement: demande.decision === 'SIGNER' ? 'TRAITEMENT_TERMINE' : 'TACHE_A_TRAITER',
            titre:
              demande.decision === 'SIGNER'
                ? `${libelle.charAt(0).toUpperCase()}${libelle.slice(1)} clôturé`
                : `${libelle.charAt(0).toUpperCase()}${libelle.slice(1)} signature refusée`,
            message:
              demande.decision === 'SIGNER'
                ? `Le ${libelle} « ${ref} » a été signé et clôturé.`
                : `Signature refusée pour « ${ref} » : ${demande.motif?.trim() ?? 'sans motif'}.`,
            objetType: 'piece_mouvement',
            objetId: id,
            priorite: 'NORMALE',
            creePar: utilisateurId,
            evenementId: uuidEvenement(`piece-mouvement:signature:${id}:${initiateurId}`),
          });
        }
        await this.terminerIdempotence(client, utilisateurId, cleIdempotence, 200, piece);
        return { piece, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  private async creerDecharge(
    client: PoolClient,
    entiteId: string,
    bienId: string,
    utilisateurId: string,
    demande: DemandeRestitution,
    contexte: ContexteTrace,
  ): Promise<{ id: string; version: number }> {
    return this.creerDechargeMulti(client, entiteId, [bienId], utilisateurId, demande, contexte);
  }

  private async creerDechargeMulti(
    client: PoolClient,
    entiteId: string,
    bienIds: string[],
    utilisateurId: string,
    demande: DemandeRestitution,
    contexte: ContexteTrace,
  ): Promise<{ id: string; version: number }> {
    if (demande.constat !== 'RESTITUE' && demande.constat !== 'ENDOMMAGE') {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'Constat manquant / NON_RESTITUE non traité dans cette tranche (RESTITUE ou ENDOMMAGE).',
      );
    }
    await this.assurerPeriodeOuverte(client, entiteId, demande.dateEffet);
    await this.assurerLocalisation(client, entiteId, demande.localisationRetourId);
    const etat = await client.query<{ id: string }>(
      `SELECT id FROM referentiel.valeur_referentiel
       WHERE type_referentiel = 'ETAT_PHYSIQUE' AND code = $1 AND (entite_id IS NULL OR entite_id = $2)
       ORDER BY entite_id NULLS LAST LIMIT 1`,
      [demande.etatConstate, entiteId],
    );
    if (!etat.rows[0])
      throw new ErreurMetier('REQUETE_INVALIDE', `État physique « ${demande.etatConstate} » inconnu.`);

    const biens: BienDb[] = [];
    for (const bienId of bienIds) {
      const bien = await this.chargerBien(client, entiteId, bienId);
      if (bien.statut !== 'EN_SERVICE') {
        throw new ErreurMetier(
          'BIEN_TRANSITION_INTERDITE',
          'Seuls les biens EN_SERVICE peuvent être restitués.',
        );
      }
      if (bien.engagement_piece_id) {
        throw new ErreurMetier('BIEN_DEJA_ENGAGE', 'Le bien est engagé par une autre pièce.');
      }
      biens.push(bien);
    }
    const premier = biens[0]!;
    const pieceId = randomUUID();
    await client.query(
      `INSERT INTO mouvement.piece_mouvement
         (id, entite_id, type_piece, date_effet, motif,
          localisation_destination_id, structure_destination_id,
          restituant_agent_id, restituant_structure_id, mode_signature,
          statut, initie_par, cree_par, version)
       VALUES ($1,$2,'PV_DECHARGE',$3::date,$4,$5,$6,$7,$8,$9,'BROUILLON',$10,$10,1)`,
      [
        pieceId,
        entiteId,
        demande.dateEffet,
        demande.observations ?? 'Restitution',
        demande.localisationRetourId,
        premier.structure_id,
        premier.detenteur_agent_id,
        premier.detenteur_structure_id,
        demande.modeSignature ?? 'PAPIER_SCANNE',
        utilisateurId,
      ],
    );
    let rang = 1;
    for (const bien of biens) {
      await client.query(
        `INSERT INTO mouvement.ligne_mouvement
           (entite_id, piece_id, rang, bien_id, date_effet, statut_bien_avant,
            origine_localisation_id, origine_structure_id, origine_detenteur_agent_id, origine_detenteur_structure_id,
            destination_localisation_id, destination_structure_id,
            etat_depart_id, constat_restitution, cree_par)
         VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          entiteId,
          pieceId,
          rang++,
          bien.id,
          demande.dateEffet,
          bien.statut,
          bien.localisation_id,
          bien.structure_id,
          bien.detenteur_agent_id,
          bien.detenteur_structure_id,
          demande.localisationRetourId,
          bien.structure_id,
          etat.rows[0]!.id,
          demande.constat === 'ENDOMMAGE' ? 'ENDOMMAGE' : 'RESTITUE',
          utilisateurId,
        ],
      );
      await client.query(
        `UPDATE patrimoine.bien
         SET engagement_piece_type = 'PV_DECHARGE', engagement_piece_id = $2,
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [bien.id, pieceId, utilisateurId],
      );
    }
    await this.journal.insererCreation(
      client,
      entiteId,
      utilisateurId,
      'piece_mouvement',
      pieceId,
      { typePiece: 'PV_DECHARGE', bienIds },
      contexte,
    );
    return { id: pieceId, version: 1 };
  }

  private async appliquerEffetsDecharge(
    client: PoolClient,
    entiteId: string,
    piece: PieceDb,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<void> {
    const lignes = await this.lignes(client, piece.id);
    for (const ligne of lignes) {
      const bien = await this.chargerBien(client, entiteId, ligne.bien_id);
      await cloturerPeriodesOuvertes(
        client,
        bien.id,
        piece.date_effet,
        'PV_DECHARGE',
        piece.id,
        utilisateurId,
      );
      const site = await client.query<{ site_id: string | null }>(
        `SELECT site_id FROM referentiel.localisation WHERE id = $1`,
        [ligne.destination_localisation_id],
      );
      await client.query(
        `INSERT INTO mouvement.historique_localisation
           (entite_id, bien_id, localisation_id, site_id, structure_id, piece_type, piece_id, date_debut, cree_par)
         VALUES ($1,$2,$3,$4,$5,'PV_DECHARGE',$6,$7::date,$8)`,
        [
          entiteId,
          bien.id,
          ligne.destination_localisation_id,
          site.rows[0]?.site_id ?? null,
          ligne.destination_structure_id,
          piece.id,
          piece.date_effet,
          utilisateurId,
        ],
      );
      await client.query(
        `UPDATE patrimoine.bien
         SET statut = 'EN_STOCK',
             localisation_id = $2,
             site_id = $3,
             detenteur_agent_id = NULL,
             detenteur_structure_id = NULL,
             type_affectation = NULL,
             engagement_piece_type = NULL,
             engagement_piece_id = NULL,
             modifie_par = $4, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [bien.id, ligne.destination_localisation_id, site.rows[0]?.site_id ?? null, utilisateurId],
      );
      await client.query(
        `UPDATE mouvement.ligne_mouvement
         SET statut_bien_apres = 'EN_STOCK', modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1 AND date_effet = $3::date`,
        [ligne.id, utilisateurId, piece.date_effet],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'bien',
        bien.id,
        { statut: bien.statut },
        { statut: 'EN_STOCK', localisationId: ligne.destination_localisation_id },
        contexte,
        'Restitution / décharge',
      );
    }
  }

  private async creerBordereau(
    client: PoolClient,
    entiteId: string,
    bienId: string,
    utilisateurId: string,
    demande: DemandeTransfert,
    contexte: ContexteTrace,
  ): Promise<{ id: string; version: number }> {
    return this.creerBordereauMulti(client, entiteId, [bienId], utilisateurId, demande, contexte);
  }

  private async creerBordereauMulti(
    client: PoolClient,
    entiteId: string,
    bienIds: string[],
    utilisateurId: string,
    demande: DemandeTransfert,
    contexte: ContexteTrace,
  ): Promise<{ id: string; version: number }> {
    if (!demande.destination?.localisationId) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'localisationId de destination obligatoire.');
    }
    await this.assurerPeriodeOuverte(client, entiteId, demande.dateEffet);
    await this.assurerLocalisation(client, entiteId, demande.destination.localisationId);

    const dest = await client.query<{ site_id: string | null }>(
      `SELECT site_id FROM referentiel.localisation WHERE id = $1`,
      [demande.destination.localisationId],
    );
    const destSite = dest.rows[0]?.site_id ?? null;
    const biens: BienDb[] = [];
    for (const bienId of bienIds) {
      const bien = await this.chargerBien(client, entiteId, bienId);
      if (!STATUTS_ELIGIBLES.has(bien.statut)) {
        throw new ErreurMetier(
          'BIEN_TRANSITION_INTERDITE',
          `Statut « ${bien.statut} » incompatible avec un transfert.`,
        );
      }
      if (bien.statut_etiquetage !== 'CONFIRMEE' && bien.statut_etiquetage !== 'SANS_ETIQUETTE') {
        throw new ErreurMetier(
          'ETIQUETTE_NON_CONFIRMEE',
          'Étiquetez d’abord ce bien : le déplacement vient après l’étiquette et l’affectation.',
          { regle: 'PARCOURS-ETIQUETAGE' },
        );
      }
      if (bien.statut !== 'EN_SERVICE' || (!bien.detenteur_agent_id && !bien.detenteur_structure_id)) {
        throw new ErreurMetier(
          'BIEN_TRANSITION_INTERDITE',
          'Affectez d’abord ce bien à une personne ou un service : le déplacement vient après.',
          { regle: 'PARCOURS-AFFECTATION' },
        );
      }
      if (bien.engagement_piece_id) {
        throw new ErreurMetier('BIEN_DEJA_ENGAGE', 'Le bien est engagé par une autre pièce.');
      }
      if (demande.destination.localisationId === bien.localisation_id) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Le local de destination doit être différent.');
      }
      biens.push(bien);
    }
    const premier = biens[0]!;
    const destStructure = demande.destination.structureId ?? premier.structure_id;
    if (!destStructure) throw new ErreurMetier('REQUETE_INVALIDE', 'Structure de destination obligatoire.');

    let typeTransfert: 'CHANGEMENT_LOCAL' | 'INTER_SERVICES' | 'INTER_SITES' | 'INTER_ENTITES' =
      'CHANGEMENT_LOCAL';
    if (demande.destination.entiteId && demande.destination.entiteId !== entiteId) {
      typeTransfert = 'INTER_ENTITES';
    } else if (destSite && premier.site_id && destSite !== premier.site_id) {
      typeTransfert = 'INTER_SITES';
    } else if (destStructure !== premier.structure_id) {
      typeTransfert = 'INTER_SERVICES';
    }

    const etatCode = demande.etatConstate ?? 'BON';
    const etat = await client.query<{ id: string }>(
      `SELECT id FROM referentiel.valeur_referentiel
       WHERE type_referentiel = 'ETAT_PHYSIQUE' AND code = $1 AND (entite_id IS NULL OR entite_id = $2)
       ORDER BY entite_id NULLS LAST LIMIT 1`,
      [etatCode, entiteId],
    );
    if (!etat.rows[0]) throw new ErreurMetier('REQUETE_INVALIDE', `État physique « ${etatCode} » inconnu.`);

    const pieceId = randomUUID();
    await client.query(
      `INSERT INTO mouvement.piece_mouvement
         (id, entite_id, type_piece, type_transfert, date_effet, motif,
          localisation_destination_id, structure_destination_id, entite_destination_id,
          detenteur_agent_id, detenteur_structure_id, type_affectation,
          statut, initie_par, cree_par, version)
       VALUES ($1,$2,'BORDEREAU_TRANSFERT',$3,$4::date,$5,$6,$7,$8,$9,$10,$11,'BROUILLON',$12,$12,1)`,
      [
        pieceId,
        entiteId,
        typeTransfert,
        demande.dateEffet,
        demande.motif,
        demande.destination.localisationId,
        destStructure,
        typeTransfert === 'INTER_ENTITES' ? demande.destination.entiteId! : null,
        premier.detenteur_agent_id,
        premier.detenteur_structure_id,
        premier.type_affectation,
        utilisateurId,
      ],
    );
    let rang = 1;
    for (const bien of biens) {
      await client.query(
        `INSERT INTO mouvement.ligne_mouvement
           (entite_id, piece_id, rang, bien_id, date_effet, statut_bien_avant,
            origine_localisation_id, origine_structure_id, origine_detenteur_agent_id, origine_detenteur_structure_id,
            destination_localisation_id, destination_structure_id,
            destination_detenteur_agent_id, destination_detenteur_structure_id,
            etat_depart_id, cree_par)
         VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [
          entiteId,
          pieceId,
          rang++,
          bien.id,
          demande.dateEffet,
          bien.statut,
          bien.localisation_id,
          bien.structure_id,
          bien.detenteur_agent_id,
          bien.detenteur_structure_id,
          demande.destination.localisationId,
          destStructure,
          bien.detenteur_agent_id,
          bien.detenteur_structure_id,
          etat.rows[0]!.id,
          utilisateurId,
        ],
      );
      await client.query(
        `UPDATE patrimoine.bien
         SET engagement_piece_type = 'BORDEREAU_TRANSFERT', engagement_piece_id = $2,
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [bien.id, pieceId, utilisateurId],
      );
    }
    await this.journal.insererCreation(
      client,
      entiteId,
      utilisateurId,
      'piece_mouvement',
      pieceId,
      { typePiece: 'BORDEREAU_TRANSFERT', typeTransfert, bienIds },
      contexte,
    );
    return { id: pieceId, version: 1 };
  }

  private async appliquerEffetsTransfert(
    client: PoolClient,
    entiteId: string,
    piece: PieceDb,
    /** Faux : le bien est à destination tout de suite, sans réception à attendre. */
    enTransit: boolean,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<void> {
    const typeTransfert = piece.type_transfert ?? 'CHANGEMENT_LOCAL';
    const lignes = await this.lignes(client, piece.id);
    for (const ligne of lignes) {
      const bien = await this.chargerBien(client, entiteId, ligne.bien_id);
      await cloturerPeriodesOuvertes(
        client,
        bien.id,
        piece.date_effet,
        'BORDEREAU_TRANSFERT',
        piece.id,
        utilisateurId,
      );
      const site = await client.query<{ site_id: string | null }>(
        `SELECT site_id FROM referentiel.localisation WHERE id = $1`,
        [ligne.destination_localisation_id],
      );
      if (!enTransit && (bien.detenteur_agent_id || bien.detenteur_structure_id)) {
        await client.query(
          `INSERT INTO mouvement.affectation
             (entite_id, bien_id, piece_type, piece_id, type_affectation,
              detenteur_agent_id, detenteur_structure_id, structure_id, localisation_id,
              date_debut, cree_par)
           VALUES ($1,$2,'BORDEREAU_TRANSFERT',$3,$4,$5,$6,$7,$8,$9::date,$10)`,
          [
            entiteId,
            bien.id,
            piece.id,
            bien.type_affectation ?? 'INDIVIDUELLE',
            ligne.destination_detenteur_agent_id,
            ligne.destination_detenteur_structure_id,
            ligne.destination_structure_id,
            ligne.destination_localisation_id,
            piece.date_effet,
            utilisateurId,
          ],
        );
      }
      await client.query(
        `INSERT INTO mouvement.historique_localisation
           (entite_id, bien_id, localisation_id, site_id, structure_id, piece_type, piece_id, date_debut, cree_par)
         VALUES ($1,$2,$3,$4,$5,'BORDEREAU_TRANSFERT',$6,$7::date,$8)`,
        [
          entiteId,
          bien.id,
          ligne.destination_localisation_id,
          site.rows[0]?.site_id ?? null,
          ligne.destination_structure_id,
          piece.id,
          piece.date_effet,
          utilisateurId,
        ],
      );
      if (enTransit) {
        // T05 : EN_SERVICE → EN_TRANSIT (réception ultérieure)
        await client.query(
          `UPDATE patrimoine.bien
           SET statut = 'EN_TRANSIT',
               localisation_id = $2,
               site_id = $3,
               structure_id = coalesce($4, structure_id),
               engagement_piece_type = NULL,
               engagement_piece_id = NULL,
               modifie_par = $5, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [
            bien.id,
            ligne.destination_localisation_id,
            site.rows[0]?.site_id ?? null,
            ligne.destination_structure_id,
            utilisateurId,
          ],
        );
      } else {
        await client.query(
          `UPDATE patrimoine.bien
           SET localisation_id = $2,
               site_id = $3,
               structure_id = coalesce($4, structure_id),
               engagement_piece_type = NULL,
               engagement_piece_id = NULL,
               modifie_par = $5, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [
            bien.id,
            ligne.destination_localisation_id,
            site.rows[0]?.site_id ?? null,
            ligne.destination_structure_id,
            utilisateurId,
          ],
        );
      }
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'bien',
        bien.id,
        { localisationId: bien.localisation_id, structureId: bien.structure_id, statut: bien.statut },
        {
          localisationId: ligne.destination_localisation_id,
          structureId: ligne.destination_structure_id,
          statut: enTransit ? 'EN_TRANSIT' : bien.statut,
          typeTransfert,
        },
        contexte,
        `Transfert ${typeTransfert}`,
      );
    }
  }

  /** Bordereau en cours d'acheminement d'un bien « En transit » (pour la réception depuis la fiche). */
  async bordereauEnTransit(entiteId: string, bienId: string): Promise<{ id: string; version: number }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{ id: string; version: number }>(
        `SELECT p.id, p.version
         FROM mouvement.piece_mouvement p JOIN mouvement.ligne_mouvement l ON l.piece_id = p.id
         WHERE p.entite_id = $1 AND l.bien_id = $2 AND p.type_piece = 'BORDEREAU_TRANSFERT'
           AND p.type_transfert IN ('INTER_SITES', 'INTER_ENTITES') AND p.statut IN ('VALIDE', 'EXPEDIE')
         ORDER BY p.valide_le DESC NULLS LAST LIMIT 1`,
        [entiteId, bienId],
      );
      if (!r.rows[0]) {
        throw new ErreurMetier(
          'RESSOURCE_INTROUVABLE',
          'Aucun transfert en cours d’acheminement pour ce bien.',
        );
      }
      return r.rows[0];
    });
  }

  /**
   * Réception d'un bordereau inter-sites ou inter-entités (MVT-02, T06 / T21 / T22).
   * Inter-sites : le bien quitte « En transit » et reprend son statut d'avant l'expédition.
   * Inter-entités : le bien sort de l'actif de l'entité d'origine (TRANSFERT_SORTANT, compte de
   * liaison 181) ; l'entité destinataire l'inscrit par un bordereau de transfert entrant.
   */
  async receptionner(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    dateReception: string | null,
    contexte: ContexteTrace,
  ): Promise<PieceMouvement> {
    return this.base.avecEntites([entiteId], async (client) => {
      const piece = await this.verrouiller(client, entiteId, id, versionAttendue);
      const typeTransfert = piece.type_transfert ?? 'CHANGEMENT_LOCAL';
      if (
        piece.type_piece !== 'BORDEREAU_TRANSFERT' ||
        (typeTransfert !== 'INTER_SITES' && typeTransfert !== 'INTER_ENTITES')
      ) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Seul un transfert inter-sites ou inter-entités se réceptionne.',
        );
      }
      if (piece.statut !== 'VALIDE' && piece.statut !== 'EXPEDIE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Ce bordereau n’est pas en cours d’acheminement.');
      }
      if (piece.initie_par === utilisateurId) {
        throw new ErreurMetier(
          'SEPARATION_DES_TACHES',
          'L’expéditeur ne peut pas réceptionner son propre envoi.',
          {
            regle: 'RG-DRT-01',
          },
        );
      }
      const date = dateReception ?? new Date().toISOString().slice(0, 10);
      if (date < piece.date_effet.slice(0, 10)) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'La date de réception précède la date d’expédition.');
      }
      await this.assurerPeriodeOuverte(client, entiteId, date);
      for (const ligne of await this.lignes(client, id)) {
        const bien = await this.chargerBien(client, entiteId, ligne.bien_id);
        if (bien.statut !== 'EN_TRANSIT') continue;
        if (typeTransfert === 'INTER_SITES') {
          const statut = ligne.statut_bien_avant === 'EN_STOCK' ? 'EN_STOCK' : 'EN_SERVICE';
          await client.query(
            `UPDATE patrimoine.bien SET statut = $2, modifie_par = $3, modifie_le = now(), version = version + 1
             WHERE id = $1`,
            [bien.id, statut, utilisateurId],
          );
          if (ligne.destination_detenteur_agent_id || ligne.destination_detenteur_structure_id) {
            await client.query(
              `INSERT INTO mouvement.affectation
                 (entite_id, bien_id, piece_type, piece_id, type_affectation,
                  detenteur_agent_id, detenteur_structure_id, structure_id, localisation_id, date_debut, cree_par)
               VALUES ($1,$2,'BORDEREAU_TRANSFERT',$3,$4,$5,$6,$7,$8,$9::date,$10)`,
              [
                entiteId,
                bien.id,
                id,
                bien.type_affectation ?? 'INDIVIDUELLE',
                ligne.destination_detenteur_agent_id,
                ligne.destination_detenteur_structure_id,
                ligne.destination_structure_id,
                ligne.destination_localisation_id,
                date,
                utilisateurId,
              ],
            );
          }
          await this.journal.insererModification(
            client,
            entiteId,
            utilisateurId,
            'bien',
            bien.id,
            { statut: 'EN_TRANSIT' },
            { statut },
            contexte,
            'Réception du transfert inter-sites',
          );
          continue;
        }
        // Inter-entités : sortie de l'actif d'origine (T22) et écriture de liaison.
        // Amortissement jusqu'à la date du transfert, avant la sortie de l'actif.
        await this.dotations.doterJusquALaSortie(client, entiteId, bien.id, date, utilisateurId);
        const compta = await client.query<{ categorie_id: string; valeur_origine: string; cumul: string }>(
          `SELECT b.categorie_id, coalesce(b.valeur_origine, 0)::text AS valeur_origine,
                  coalesce((SELECT p.cumul_initial + coalesce((
                              SELECT sum(l.dotation) FROM comptabilite.ligne_amortissement l
                              WHERE l.plan_id = p.id AND l.statut = 'COMPTABILISEE'), 0)
                            FROM comptabilite.plan_amortissement p
                            WHERE p.bien_id = b.id AND p.type_plan = 'COMPTABLE' AND p.courant LIMIT 1), 0)::text AS cumul
           FROM patrimoine.bien b WHERE b.id = $1`,
          [bien.id],
        );
        const brut = Number(compta.rows[0]?.valeur_origine ?? 0);
        const cumul = Math.min(Number(compta.rows[0]?.cumul ?? 0), brut);
        await client.query(
          `UPDATE patrimoine.bien
           SET statut = 'SORTI', mode_sortie = 'TRANSFERT_SORTANT', date_sortie = $2::date,
               modifie_par = $3, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [bien.id, date, utilisateurId],
        );
        await client.query(
          `UPDATE comptabilite.plan_amortissement
           SET statut = 'ARRETE', date_arret = $2::date, courant = false,
               modifie_par = $3, modifie_le = now(), version = version + 1
           WHERE bien_id = $1 AND courant AND statut = 'ACTIF'`,
          [bien.id, date, utilisateurId],
        );
        if (brut > 0) {
          await this.ecritures.generer(client, {
            entiteId,
            evenement: 'TRANSFERT_SORTANT',
            categorieId: compta.rows[0]!.categorie_id,
            bienId: bien.id,
            dateComptable: date,
            sourceType: 'BORDEREAU_TRANSFERT',
            sourceId: id,
            libelle: `${bien.code_bien} ${ligne.libelle}`,
            montants: {
              VALEUR_ORIGINE: brut.toFixed(2),
              CUMUL_AMORTISSEMENTS: cumul.toFixed(2),
              VNC: (brut - cumul).toFixed(2),
            },
            utilisateurId,
          });
        }
        await this.journal.insererModification(
          client,
          entiteId,
          utilisateurId,
          'bien',
          bien.id,
          { statut: 'EN_TRANSIT' },
          { statut: 'SORTI', modeSortie: 'TRANSFERT_SORTANT' },
          contexte,
          'Réception du transfert inter-entités (sortie de l’actif d’origine)',
        );
      }
      await client.query(
        `UPDATE mouvement.piece_mouvement
         SET statut = 'RECEPTIONNE', receptionne_par = $2, receptionne_le = now(), date_reception = $3::date,
             modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, utilisateurId, date],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'piece_mouvement',
        id,
        { statut: piece.statut },
        { statut: 'RECEPTIONNE', dateReception: date },
        contexte,
        'Réception du bordereau de transfert',
      );
      return this.vue(client, entiteId, id);
    });
  }

  private async creerPv(
    client: PoolClient,
    entiteId: string,
    bienIds: string[],
    utilisateurId: string,
    demande: DemandeAffectation,
    contexte: ContexteTrace,
  ): Promise<{ id: string; version: number }> {
    await this.assurerPeriodeOuverte(client, entiteId, demande.dateEffet);
    await this.assurerLocalisation(client, entiteId, demande.localisationId);

    let detenteurAgentId: string | null = null;
    let detenteurStructureId: string | null = null;
    let structureId = demande.structureId ?? null;
    if (demande.typeAffectation === 'INDIVIDUELLE') {
      if (demande.detenteur.type !== 'AGENT') {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          'Détenteur agent obligatoire pour une affectation individuelle.',
        );
      }
      const agent = await client.query<{ id: string; structure_id: string; statut: string }>(
        `SELECT id, structure_id, statut FROM referentiel.agent WHERE entite_id = $1 AND id = $2`,
        [entiteId, demande.detenteur.id],
      );
      if (!agent.rows[0] || agent.rows[0]!.statut === 'PARTI') {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Agent détenteur introuvable ou inactif.');
      }
      detenteurAgentId = agent.rows[0]!.id;
      structureId = structureId ?? agent.rows[0]!.structure_id;
    } else {
      if (demande.detenteur.type !== 'STRUCTURE') {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Détenteur structure obligatoire pour collective/pool.');
      }
      const st = await client.query(`SELECT 1 FROM referentiel.structure WHERE entite_id = $1 AND id = $2`, [
        entiteId,
        demande.detenteur.id,
      ]);
      if (!st.rows[0]) throw new ErreurMetier('REQUETE_INVALIDE', 'Structure détentrice introuvable.');
      detenteurStructureId = demande.detenteur.id;
      structureId = structureId ?? demande.detenteur.id;
    }
    if (!structureId) throw new ErreurMetier('REQUETE_INVALIDE', 'Structure de rattachement obligatoire.');

    const etat = await client.query<{ id: string }>(
      `SELECT id FROM referentiel.valeur_referentiel
       WHERE type_referentiel = 'ETAT_PHYSIQUE' AND code = $1 AND (entite_id IS NULL OR entite_id = $2)
       ORDER BY entite_id NULLS LAST LIMIT 1`,
      [demande.etatConstate, entiteId],
    );
    if (!etat.rows[0])
      throw new ErreurMetier('REQUETE_INVALIDE', `État physique « ${demande.etatConstate} » inconnu.`);

    const dateMes = demande.dateMiseEnService ?? demande.dateEffet;
    const biens: BienDb[] = [];
    for (const bienId of bienIds) {
      const bien = await this.chargerBien(client, entiteId, bienId);
      await this.assurerHorsCampagneBloquante(client, entiteId, [
        bien.localisation_id,
        demande.localisationId,
      ]);
      if (!STATUTS_ELIGIBLES.has(bien.statut)) {
        throw new ErreurMetier(
          'BIEN_TRANSITION_INTERDITE',
          `Statut « ${bien.statut} » incompatible avec une affectation.`,
        );
      }
      if (bien.engagement_piece_id) {
        throw new ErreurMetier('BIEN_DEJA_ENGAGE', 'Le bien est engagé par une autre pièce.');
      }
      if (bien.quantite > 1) {
        throw new ErreurMetier('MOUVEMENT_PARTIEL_LOT_INTERDIT', 'Mouvement partiel de lot interdit.', {
          regle: 'RG-BIEN-06',
        });
      }
      if (bien.statut_etiquetage !== 'CONFIRMEE' && bien.statut_etiquetage !== 'SANS_ETIQUETTE') {
        throw new ErreurMetier(
          'ETIQUETTE_NON_CONFIRMEE',
          'L’étiquette doit être confirmée avant l’affectation.',
          { regle: 'RG-ACQ-04' },
        );
      }
      if (dateMes < bien.date_acquisition) {
        throw new ErreurMetier(
          'DATE_MISE_EN_SERVICE_ANTERIEURE',
          'La date de mise en service doit être ≥ date d’acquisition.',
          { regle: 'RG-BIEN-02' },
        );
      }
      biens.push(bien);
    }

    const pieceId = randomUUID();
    await client.query(
      `INSERT INTO mouvement.piece_mouvement
         (id, entite_id, type_piece, type_affectation, date_effet, motif,
          localisation_destination_id, structure_destination_id,
          detenteur_agent_id, detenteur_structure_id, projet_id, mode_signature,
          statut, initie_par, cree_par, version)
       VALUES ($1,$2,'PV_PRISE_EN_CHARGE',$3,$4::date,$5,$6,$7,$8,$9,$10,$11,'BROUILLON',$12,$12,1)`,
      [
        pieceId,
        entiteId,
        demande.typeAffectation,
        demande.dateEffet,
        demande.motif ?? 'Affectation',
        demande.localisationId,
        structureId,
        detenteurAgentId,
        detenteurStructureId,
        demande.projetId ?? null,
        demande.modeSignature,
        utilisateurId,
      ],
    );

    let rang = 1;
    for (const bien of biens) {
      await client.query(
        `INSERT INTO mouvement.ligne_mouvement
           (entite_id, piece_id, rang, bien_id, date_effet, statut_bien_avant,
            origine_localisation_id, origine_structure_id, origine_detenteur_agent_id, origine_detenteur_structure_id,
            destination_localisation_id, destination_structure_id,
            destination_detenteur_agent_id, destination_detenteur_structure_id,
            etat_depart_id, date_mise_en_service, cree_par)
         VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::date,$17)`,
        [
          entiteId,
          pieceId,
          rang,
          bien.id,
          demande.dateEffet,
          bien.statut,
          bien.localisation_id,
          bien.structure_id,
          bien.detenteur_agent_id,
          bien.detenteur_structure_id,
          demande.localisationId,
          structureId,
          detenteurAgentId,
          detenteurStructureId,
          etat.rows[0]!.id,
          dateMes,
          utilisateurId,
        ],
      );
      await client.query(
        `UPDATE patrimoine.bien
         SET engagement_piece_type = 'PV_PRISE_EN_CHARGE', engagement_piece_id = $2,
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [bien.id, pieceId, utilisateurId],
      );
      rang += 1;
    }

    const piece = { id: pieceId, version: 1 };
    await this.journal.insererCreation(
      client,
      entiteId,
      utilisateurId,
      'piece_mouvement',
      pieceId,
      { typePiece: 'PV_PRISE_EN_CHARGE', bienIds },
      contexte,
    );
    return piece;
  }

  private async passerSoumis(
    client: PoolClient,
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<void> {
    const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
    if (avant.statut !== 'BROUILLON' && avant.statut !== 'REJETE') {
      throw new ErreurMetier(
        'TRANSITION_INTERDITE',
        'Seule une pièce brouillon ou rejetée peut être soumise.',
      );
    }
    if (avant.initie_par !== utilisateurId) {
      throw new ErreurMetier('ACCES_REFUSE', 'Seul l’initiateur peut soumettre cette pièce.');
    }
    await client.query(
      `UPDATE mouvement.piece_mouvement
       SET statut = 'SOUMIS', soumis_le = now(), motif_rejet = NULL,
           modifie_par = $2, modifie_le = now(), version = version + 1
       WHERE id = $1`,
      [id, utilisateurId],
    );
    await this.journal.insererModification(
      client,
      entiteId,
      utilisateurId,
      'piece_mouvement',
      id,
      { statut: avant.statut },
      { statut: 'SOUMISE' },
      contexte,
      avant.type_piece === 'BORDEREAU_TRANSFERT'
        ? 'Soumission bordereau de transfert'
        : 'Soumission PV prise en charge',
    );
    if (avant.type_transfert !== 'INTER_ENTITES' && (await estEnValidationSimple(client, entiteId))) {
      const soumise = await this.verrouillerLibre(client, entiteId, id);
      await this.appliquerValidation(client, entiteId, soumise, utilisateurId, true, contexte);
      return;
    }
    const ref = `PROV-${avant.type_piece === 'BORDEREAU_TRANSFERT' ? 'BTR' : 'PPC'}-${id.slice(0, 8)}`;
    const libelle = libelleTypePiece(avant.type_piece);
    await this.notifications.notifierPermission(client, {
      entiteId,
      permissionCode: 'piece-mouvement:valider',
      exclusIds: [utilisateurId],
      typeEvenement: 'TACHE_A_TRAITER',
      titre: `${libelle.charAt(0).toUpperCase()}${libelle.slice(1)} à valider`,
      message: `Le ${libelle} « ${ref} » a été soumis et attend votre validation.`,
      objetType: 'piece_mouvement',
      objetId: id,
      priorite: 'HAUTE',
      creePar: utilisateurId,
      evenementCle: uuidEvenement(`piece-mouvement:soumettre:${id}`),
    });
  }

  private async appliquerEffetsAnnulation(
    client: PoolClient,
    entiteId: string,
    piece: PieceDb,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<void> {
    if (!piece.piece_annulee_id) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Contre-pièce sans pièce annulée.');
    }
    const origine = await this.verrouillerLibre(client, entiteId, piece.piece_annulee_id);
    const lignes = await this.lignes(client, piece.id);

    for (const ligne of lignes) {
      const bien = await this.chargerBien(client, entiteId, ligne.bien_id);
      // T1 : si la pièce d'origine était un PV et le bien était EN_STOCK avant → première MES
      const lignesOrigine = await this.lignes(client, origine.id);
      const ligneOrig = lignesOrigine.find((l) => l.bien_id === ligne.bien_id);
      const etaitEnStock = ligneOrig?.statut_bien_avant === 'EN_STOCK';

      await cloturerPeriodesOuvertes(
        client,
        bien.id,
        piece.date_effet,
        'PIECE_ANNULATION',
        piece.id,
        utilisateurId,
      );

      const statutCible =
        etaitEnStock && origine.type_piece === 'PV_PRISE_EN_CHARGE'
          ? 'EN_STOCK'
          : (ligneOrig?.statut_bien_avant ?? 'EN_STOCK');

      if (statutCible !== 'EN_STOCK' && ligne.destination_localisation_id) {
        const site = await client.query<{ site_id: string | null }>(
          `SELECT site_id FROM referentiel.localisation WHERE id = $1`,
          [ligne.destination_localisation_id],
        );
        await client.query(
          `INSERT INTO mouvement.affectation
             (entite_id, bien_id, piece_type, piece_id, type_affectation,
              detenteur_agent_id, detenteur_structure_id, structure_id, localisation_id, projet_id,
              date_debut, cree_par)
           VALUES ($1,$2,'PIECE_ANNULATION',$3,$4,$5,$6,$7,$8,$9,$10::date,$11)`,
          [
            entiteId,
            bien.id,
            piece.id,
            origine.type_affectation,
            ligne.destination_detenteur_agent_id,
            ligne.destination_detenteur_structure_id,
            ligne.destination_structure_id,
            ligne.destination_localisation_id,
            piece.projet_id,
            piece.date_effet,
            utilisateurId,
          ],
        );
        await client.query(
          `INSERT INTO mouvement.historique_localisation
             (entite_id, bien_id, localisation_id, site_id, structure_id, piece_type, piece_id, date_debut, cree_par)
           VALUES ($1,$2,$3,$4,$5,'PIECE_ANNULATION',$6,$7::date,$8)`,
          [
            entiteId,
            bien.id,
            ligne.destination_localisation_id,
            site.rows[0]?.site_id ?? null,
            ligne.destination_structure_id,
            piece.id,
            piece.date_effet,
            utilisateurId,
          ],
        );
      }

      await client.query(
        `UPDATE patrimoine.bien
         SET statut = $2,
             localisation_id = $3,
             site_id = (SELECT site_id FROM referentiel.localisation WHERE id = $3),
             structure_id = $4,
             detenteur_agent_id = $5,
             detenteur_structure_id = $6,
             type_affectation = CASE WHEN $2 = 'EN_STOCK' THEN NULL ELSE type_affectation END,
             date_mise_en_service = CASE WHEN $7 THEN NULL ELSE date_mise_en_service END,
             engagement_piece_type = NULL,
             engagement_piece_id = NULL,
             modifie_par = $8, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [
          bien.id,
          statutCible,
          ligne.destination_localisation_id,
          ligne.destination_structure_id,
          ligne.destination_detenteur_agent_id,
          ligne.destination_detenteur_structure_id,
          etaitEnStock && origine.type_piece === 'PV_PRISE_EN_CHARGE',
          utilisateurId,
        ],
      );
      if (etaitEnStock && origine.type_piece === 'PV_PRISE_EN_CHARGE') {
        await this.plans.annulerPlansMiseEnService(client, bien.id, utilisateurId);
      }
      await client.query(
        `UPDATE mouvement.ligne_mouvement
         SET statut_bien_apres = $2, modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1 AND date_effet = $4::date`,
        [ligne.id, statutCible, utilisateurId, piece.date_effet],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'bien',
        bien.id,
        { statut: bien.statut, localisationId: bien.localisation_id },
        {
          statut: statutCible,
          localisationId: ligne.destination_localisation_id,
          annulation: piece.numero ?? piece.id,
        },
        contexte,
        `Annulation ${origine.numero ?? origine.id}`,
      );
    }
  }

  private async appliquerEffets(
    client: PoolClient,
    entiteId: string,
    piece: PieceDb,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<void> {
    const lignes = await this.lignes(client, piece.id);
    for (const ligne of lignes) {
      const bien = await this.chargerBien(client, entiteId, ligne.bien_id);
      await cloturerPeriodesOuvertes(
        client,
        bien.id,
        piece.date_effet,
        'PV_PRISE_EN_CHARGE',
        piece.id,
        utilisateurId,
      );

      const site = await client.query<{ site_id: string | null }>(
        `SELECT site_id FROM referentiel.localisation WHERE id = $1`,
        [ligne.destination_localisation_id],
      );
      await client.query(
        `INSERT INTO mouvement.affectation
           (entite_id, bien_id, piece_type, piece_id, type_affectation,
            detenteur_agent_id, detenteur_structure_id, structure_id, localisation_id, projet_id,
            date_debut, cree_par)
         VALUES ($1,$2,'PV_PRISE_EN_CHARGE',$3,$4,$5,$6,$7,$8,$9,$10::date,$11)`,
        [
          entiteId,
          bien.id,
          piece.id,
          piece.type_affectation,
          ligne.destination_detenteur_agent_id,
          ligne.destination_detenteur_structure_id,
          ligne.destination_structure_id,
          ligne.destination_localisation_id,
          piece.projet_id,
          piece.date_effet,
          utilisateurId,
        ],
      );
      await client.query(
        `INSERT INTO mouvement.historique_localisation
           (entite_id, bien_id, localisation_id, site_id, structure_id, piece_type, piece_id, date_debut, cree_par)
         VALUES ($1,$2,$3,$4,$5,'PV_PRISE_EN_CHARGE',$6,$7::date,$8)`,
        [
          entiteId,
          bien.id,
          ligne.destination_localisation_id,
          site.rows[0]?.site_id ?? null,
          ligne.destination_structure_id,
          piece.id,
          piece.date_effet,
          utilisateurId,
        ],
      );

      const dateMes = bien.date_mise_en_service ?? ligne.date_mise_en_service ?? piece.date_effet;
      if (bien.statut === 'EN_STOCK') {
        await client.query(
          `UPDATE patrimoine.bien
           SET statut = 'EN_SERVICE',
               localisation_id = $2,
               site_id = $3,
               structure_id = $4,
               detenteur_agent_id = $5,
               detenteur_structure_id = $6,
               type_affectation = $7,
               date_mise_en_service = coalesce(date_mise_en_service, $8::date),
               engagement_piece_type = NULL,
               engagement_piece_id = NULL,
               modifie_par = $9, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [
            bien.id,
            ligne.destination_localisation_id,
            site.rows[0]?.site_id ?? null,
            ligne.destination_structure_id,
            ligne.destination_detenteur_agent_id,
            ligne.destination_detenteur_structure_id,
            piece.type_affectation,
            dateMes,
            utilisateurId,
          ],
        );
        await this.plans.creerPourMiseEnService(client, entiteId, bien.id, dateMes, utilisateurId);
      } else {
        await client.query(
          `UPDATE patrimoine.bien
           SET localisation_id = $2,
               site_id = $3,
               structure_id = $4,
               detenteur_agent_id = $5,
               detenteur_structure_id = $6,
               type_affectation = $7,
               engagement_piece_type = NULL,
               engagement_piece_id = NULL,
               modifie_par = $8, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [
            bien.id,
            ligne.destination_localisation_id,
            site.rows[0]?.site_id ?? null,
            ligne.destination_structure_id,
            ligne.destination_detenteur_agent_id,
            ligne.destination_detenteur_structure_id,
            piece.type_affectation,
            utilisateurId,
          ],
        );
      }
      await client.query(
        `UPDATE mouvement.ligne_mouvement
         SET statut_bien_apres = 'EN_SERVICE', modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1 AND date_effet = $3::date`,
        [ligne.id, utilisateurId, piece.date_effet],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'bien',
        bien.id,
        { statut: bien.statut, localisationId: bien.localisation_id },
        {
          statut: 'EN_SERVICE',
          localisationId: ligne.destination_localisation_id,
          detenteurAgentId: ligne.destination_detenteur_agent_id,
        },
        contexte,
        'Mise en service / affectation',
      );
    }
  }

  private async assurerPeriodeOuverte(client: PoolClient, entiteId: string, date: string): Promise<void> {
    // Sans module Comptabilité, le client ne peut pas ouvrir d'exercice : celui de l'année s'ouvre seul.
    await client.query(`SELECT saas.assurer_exercice_courant($1)`, [entiteId]);
    const periode = await client.query(
      `SELECT 1 FROM comptabilite.periode
       WHERE entite_id = $1 AND statut = 'OUVERTE' AND $2::date BETWEEN date_debut AND date_fin`,
      [entiteId, date],
    );
    if (!periode.rows[0]) {
      throw new ErreurMetier('PERIODE_CLOTUREE', 'Aucune période ouverte pour la date d’effet.', {
        regle: 'RG-T06',
      });
    }
  }

  /** RG-INV-02 : campagne ouverte en mode BLOQUER. */
  private async assurerHorsCampagneBloquante(
    client: PoolClient,
    entiteId: string,
    localisationIds: (string | null | undefined)[],
  ): Promise<void> {
    const locs = [...new Set(localisationIds.filter((x): x is string => !!x))];
    if (locs.length === 0) return;
    const r = await client.query<{ code: string | null; mode_mouvements: string }>(
      `SELECT c.code, c.mode_mouvements
       FROM inventaire.campagne c
       JOIN inventaire.zone_localisation zl ON zl.campagne_id = c.id
       WHERE c.entite_id = $1
         AND c.statut IN ('OUVERTURE_EN_COURS', 'OUVERTE', 'EN_COURS', 'COMPTAGE_TERMINE', 'RAPPROCHEMENT')
         AND zl.localisation_id = ANY($2::uuid[])
       LIMIT 1`,
      [entiteId, locs],
    );
    if (r.rows[0]?.mode_mouvements === 'BLOQUER') {
      throw new ErreurMetier(
        'CAMPAGNE_INVENTAIRE_OUVERTE',
        `Bien inclus dans la campagne ${r.rows[0]!.code ?? ''} (mouvements bloqués).`,
        { regle: 'RG-INV-02' },
      );
    }
  }

  private async assurerLocalisation(
    client: PoolClient,
    entiteId: string,
    localisationId: string,
  ): Promise<void> {
    const r = await client.query(
      `SELECT 1 FROM referentiel.localisation WHERE entite_id = $1 AND id = $2 AND niveau = 'LOCAL'`,
      [entiteId, localisationId],
    );
    if (!r.rows[0]) throw new ErreurMetier('REQUETE_INVALIDE', 'Localisation destination introuvable.');
  }

  private async chargerBien(client: PoolClient, entiteId: string, bienId: string): Promise<BienDb> {
    const r = await client.query<BienDb>(
      `SELECT id, code_bien, libelle, statut, statut_etiquetage, localisation_id, site_id, structure_id,
              detenteur_agent_id, detenteur_structure_id, type_affectation,
              date_mise_en_service::text, date_acquisition::text, engagement_piece_id,
              quantite, version, coalesce(verrou_comptable, false) AS verrou_comptable
       FROM patrimoine.bien WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
      [entiteId, bienId],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable.');
    return r.rows[0]!;
  }

  private async verrouiller(
    client: PoolClient,
    entiteId: string,
    id: string,
    version: number,
  ): Promise<PieceDb> {
    const row = await this.verrouillerLibre(client, entiteId, id);
    if (row.version !== version) {
      throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
    }
    return row;
  }

  private async verrouillerLibre(client: PoolClient, entiteId: string, id: string): Promise<PieceDb> {
    const r = await client.query<PieceDb>(
      `SELECT id, entite_id, type_piece, type_transfert, numero, statut, type_affectation, date_effet::text, motif,
              localisation_destination_id, structure_destination_id, detenteur_agent_id, detenteur_structure_id,
              projet_id, mode_signature, signataire_agent_id, signe_le, motif_refus_signature,
              piece_annulee_id, instance_circuit_id, initie_par, soumis_le, valide_par, valide_le, motif_rejet,
              version, cree_le, cree_par, modifie_le, modifie_par
       FROM mouvement.piece_mouvement
       WHERE entite_id = $1 AND id = $2
       FOR UPDATE`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Pièce de mouvement introuvable.');
    return r.rows[0]!;
  }

  private async lignes(client: PoolClient, pieceId: string): Promise<LigneDb[]> {
    const r = await client.query<LigneDb>(
      `SELECT l.id, l.bien_id, b.code_bien, b.libelle, l.statut_bien_avant, l.statut_bien_apres,
              l.origine_localisation_id, l.origine_structure_id, l.origine_detenteur_agent_id,
              l.destination_localisation_id, l.destination_structure_id,
              l.destination_detenteur_agent_id, l.destination_detenteur_structure_id,
              e.code AS etat_code, l.date_mise_en_service::text
       FROM mouvement.ligne_mouvement l
       JOIN patrimoine.bien b ON b.id = l.bien_id
       LEFT JOIN referentiel.valeur_referentiel e ON e.id = l.etat_depart_id
       WHERE l.piece_id = $1
       ORDER BY l.rang`,
      [pieceId],
    );
    return r.rows;
  }

  private async vue(client: PoolClient, entiteId: string, id: string): Promise<PieceMouvement> {
    const r = await client.query<PieceDb>(
      `SELECT id, entite_id, type_piece, type_transfert, numero, statut, type_affectation, date_effet::text, motif,
              localisation_destination_id, structure_destination_id, detenteur_agent_id, detenteur_structure_id,
              projet_id, mode_signature, signataire_agent_id, signe_le, motif_refus_signature,
              piece_annulee_id, instance_circuit_id, initie_par, soumis_le, valide_par, valide_le, motif_rejet,
              version, cree_le, cree_par, modifie_le, modifie_par
       FROM mouvement.piece_mouvement
       WHERE entite_id = $1 AND id = $2`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Pièce de mouvement introuvable.');
    const row = r.rows[0]!;
    const lignes = await this.lignes(client, id);
    const contre = await client.query<{ id: string }>(
      `SELECT id FROM mouvement.piece_mouvement
       WHERE piece_annulee_id = $1 AND statut NOT IN ('ANNULE', 'REJETE')
       ORDER BY cree_le DESC LIMIT 1`,
      [id],
    );
    const prefixeProv =
      row.type_piece === 'BORDEREAU_TRANSFERT'
        ? 'BTR'
        : row.type_piece === 'PV_DECHARGE'
          ? 'PVD'
          : row.type_piece === 'PIECE_ANNULATION'
            ? 'ANN'
            : 'PPC';
    const typeApi =
      row.type_piece === 'PIECE_ANNULATION'
        ? ('CONTRE_PIECE_ANNULATION' as PieceMouvement['typePiece'])
        : (row.type_piece as PieceMouvement['typePiece']);
    return {
      id: row.id,
      entiteId: row.entite_id,
      numero: row.numero,
      identifiantProvisoire: `PROV-${prefixeProv}-${row.id.slice(0, 8)}`,
      statut: statutApi(row.statut),
      initiateurId: row.initie_par,
      instanceCircuitId: row.instance_circuit_id,
      etapeCourante: null,
      dateSoumission: row.soumis_le ? row.soumis_le.toISOString() : null,
      dateValidation: row.valide_le ? row.valide_le.toISOString() : null,
      motifRejet: row.motif_rejet,
      documentId: null,
      typePiece: typeApi,
      ...(row.type_transfert
        ? { typeTransfert: row.type_transfert as NonNullable<PieceMouvement['typeTransfert']> }
        : {}),
      typeAffectation: row.type_affectation as PieceMouvement['typeAffectation'],
      dateEffet: row.date_effet,
      ...(row.motif ? { motif: row.motif } : {}),
      destination: {
        ...(row.localisation_destination_id ? { localisationId: row.localisation_destination_id } : {}),
        ...(row.structure_destination_id ? { structureId: row.structure_destination_id } : {}),
        ...(row.detenteur_agent_id
          ? { detenteur: { type: 'AGENT' as const, id: row.detenteur_agent_id } }
          : row.detenteur_structure_id
            ? { detenteur: { type: 'STRUCTURE' as const, id: row.detenteur_structure_id } }
            : {}),
      },
      ...(row.projet_id ? { projetId: row.projet_id } : {}),
      ...(row.mode_signature ? { modeSignature: row.mode_signature as PieceMouvement['modeSignature'] } : {}),
      pieceAnnuleeId: row.piece_annulee_id,
      contrePieceId: contre.rows[0]?.id ?? null,
      lignes: lignes.map((l) => ({
        id: l.id,
        bienId: l.bien_id,
        codeBien: l.code_bien,
        libelleBien: l.libelle,
        ...(l.statut_bien_avant
          ? {
              statutBienAvant: l.statut_bien_avant as NonNullable<
                PieceMouvement['lignes'][0]['statutBienAvant']
              >,
            }
          : {}),
        destination: {
          ...(l.destination_localisation_id ? { localisationId: l.destination_localisation_id } : {}),
          ...(l.destination_structure_id ? { structureId: l.destination_structure_id } : {}),
          ...(l.destination_detenteur_agent_id
            ? { detenteur: { type: 'AGENT' as const, id: l.destination_detenteur_agent_id } }
            : l.destination_detenteur_structure_id
              ? { detenteur: { type: 'STRUCTURE' as const, id: l.destination_detenteur_structure_id } }
              : {}),
        },
        ...(l.etat_code ? { etatConstate: l.etat_code } : {}),
        ...(l.date_mise_en_service ? { dateMiseEnService: l.date_mise_en_service } : {}),
      })),
      enAttenteSignatureDe:
        row.statut === 'VALIDE' && row.detenteur_agent_id
          ? { type: 'AGENT', id: row.detenteur_agent_id }
          : null,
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
