import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { CorrectionAcquisition, CreationCorrectionAcquisition } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../../socle/base-de-donnees.service.js';
import { NumerotationService } from '../../socle/numerotation/numerotation.service.js';

interface PieceDb {
  id: string;
  entite_id: string;
  type_piece: string;
  numero: string | null;
  bien_id: string;
  motif: string;
  donnees: Record<string, unknown>;
  statut: string;
  instance_circuit_id: string | null;
  initie_par: string;
  valide_par: string | null;
  valide_le: Date | null;
  motif_rejet: string | null;
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
}

interface BienDb {
  id: string;
  categorie_id: string;
  nature: string;
  statut: string;
  date_acquisition: string;
  date_mise_en_service: string | null;
  valeur_acquisition_ht: string;
  frais_accessoires: string;
  valeur_origine: string;
  verrou_comptable: boolean;
  attributs: Record<string, unknown>;
  version: number;
}

type Corrections = NonNullable<CreationCorrectionAcquisition['corrections']>;

function statutApi(statutDb: string): CorrectionAcquisition['statut'] {
  switch (statutDb) {
    case 'SOUMIS':
      return 'SOUMISE';
    case 'VALIDE':
      return 'VALIDEE';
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

/** Corrections d’acquisition COR- (US-029). */
@Injectable()
export class CorrectionsAcquisitionService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
  ) {}

  async lire(entiteId: string, id: string): Promise<CorrectionAcquisition> {
    return this.base.avecEntites([entiteId], async (client) => this.vue(client, entiteId, id));
  }

  async creer(
    entiteId: string,
    bienId: string,
    utilisateurId: string,
    corps: CreationCorrectionAcquisition,
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ piece: CorrectionAcquisition; rejouee: boolean }> {
    const empreinte = createHash('sha256')
      .update(JSON.stringify({ bienId, ...corps }))
      .digest('hex');
    return this.base.avecEntites([entiteId], async (client) => {
      const rejouee = await this.debutIdempotence(
        client,
        utilisateurId,
        cleIdempotence,
        entiteId,
        `POST /api/v1/biens/${bienId}/corrections-acquisition`,
        empreinte,
      );
      if (rejouee) return { piece: rejouee as CorrectionAcquisition, rejouee: true };
      try {
        const bien = await this.chargerBien(client, entiteId, bienId);
        if (bien.statut === 'SORTI') {
          throw new ErreurMetier('BIEN_SORTI_LECTURE_SEULE', 'Un bien sorti n’est plus modifiable.');
        }
        if (bien.verrou_comptable) {
          throw new ErreurMetier(
            'CHAMP_COMPTABLE_VERROUILLE',
            'Après la première dotation, passer par une opération de valorisation (US-054).',
            { regle: 'RG-BIEN-04' },
          );
        }
        this.controlerCorrections(corps.corrections, bien);
        const enCours = await client.query(
          `SELECT 1 FROM patrimoine.piece_patrimoine
           WHERE entite_id = $1 AND bien_id = $2 AND type_piece = 'CORRECTION_FICHE'
             AND statut IN ('BROUILLON', 'SOUMIS', 'EN_VALIDATION') LIMIT 1`,
          [entiteId, bienId],
        );
        if (enCours.rows[0]) {
          throw new ErreurMetier('BIEN_DEJA_ENGAGE', 'Une correction d’acquisition est déjà en cours.');
        }
        if (corps.corrections.categorieId) {
          await this.assurerCategorie(client, entiteId, corps.corrections.categorieId);
        }

        const avant = this.snapshot(bien);
        const apres = { ...avant, ...this.normaliserApres(corps.corrections, avant) };
        const pieceId = randomUUID();
        const donnees = {
          avant,
          apres,
          documentIds: corps.documentIds ?? [],
          dateSoumission: new Date().toISOString(),
        };
        await client.query(
          `INSERT INTO patrimoine.piece_patrimoine
             (id, entite_id, type_piece, bien_id, motif, donnees, statut, initie_par, cree_par, version)
           VALUES ($1,$2,'CORRECTION_FICHE',$3,$4,$5::jsonb,'SOUMIS',$6,$6,1)`,
          [pieceId, entiteId, bienId, corps.motif, JSON.stringify(donnees), utilisateurId],
        );
        const piece = await this.vue(client, entiteId, pieceId);
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'piece_patrimoine',
          pieceId,
          piece,
          contexte,
        );
        await this.terminerIdempotence(client, utilisateurId, cleIdempotence, 201, piece);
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

  async valider(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<CorrectionAcquisition> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'SOUMIS' && avant.statut !== 'EN_VALIDATION') {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Cette correction n’est pas en attente de validation.',
        );
      }
      if (avant.initie_par === utilisateurId) {
        throw new ErreurMetier(
          'SEPARATION_DES_TACHES',
          'L’initiateur ne peut pas valider sa propre correction.',
          {
            regle: 'RG-DRT-01',
          },
        );
      }
      const bien = await this.chargerBien(client, entiteId, avant.bien_id);
      if (bien.verrou_comptable) {
        throw new ErreurMetier(
          'CHAMP_COMPTABLE_VERROUILLE',
          'Après la première dotation, passer par une opération de valorisation (US-054).',
          { regle: 'RG-BIEN-04' },
        );
      }
      const apres = (avant.donnees['apres'] ?? {}) as Record<string, unknown>;
      const ht =
        typeof apres['valeurAcquisitionHt'] === 'string'
          ? apres['valeurAcquisitionHt']
          : bien.valeur_acquisition_ht;
      const frais =
        typeof apres['fraisAccessoires'] === 'string' ? apres['fraisAccessoires'] : bien.frais_accessoires;
      const valeurOrigine = (Number(ht) + Number(frais)).toFixed(2);
      const dateAcq =
        typeof apres['dateAcquisition'] === 'string' ? apres['dateAcquisition'] : bien.date_acquisition;
      const dateMes =
        apres['dateMiseEnService'] === null
          ? null
          : typeof apres['dateMiseEnService'] === 'string'
            ? apres['dateMiseEnService']
            : bien.date_mise_en_service;
      if (dateMes && dateMes < dateAcq) {
        throw new ErreurMetier(
          'DATE_MISE_EN_SERVICE_ANTERIEURE',
          'La date de mise en service doit être ≥ date d’acquisition.',
          { regle: 'RG-BIEN-02' },
        );
      }
      const categorieId = typeof apres['categorieId'] === 'string' ? apres['categorieId'] : bien.categorie_id;
      let nature = bien.nature;
      if (categorieId !== bien.categorie_id) {
        const cat = await client.query<{ nature_defaut: string }>(
          `SELECT nature_defaut FROM referentiel.categorie WHERE id = $1 AND entite_id = $2`,
          [categorieId, entiteId],
        );
        if (!cat.rows[0]) throw new ErreurMetier('REQUETE_INVALIDE', 'Catégorie introuvable.');
        nature = cat.rows[0]!.nature_defaut;
      }
      let attributs = { ...(bien.attributs ?? {}) };
      if (typeof apres['dureeUtiliteMois'] === 'number') {
        attributs = { ...attributs, dureeUtiliteMois: apres['dureeUtiliteMois'] };
      }
      if (typeof apres['sourceFinancement'] === 'string') {
        attributs = { ...attributs, sourceFinancement: apres['sourceFinancement'] };
      }

      const ecart = (Number(valeurOrigine) - Number(bien.valeur_origine)).toFixed(2);
      if (Number(ecart) !== 0) {
        await this.genererEcritureCorrection(
          client,
          entiteId,
          avant.id,
          bien.id,
          categorieId,
          Math.abs(Number(ecart)).toFixed(2),
          dateAcq,
          utilisateurId,
        );
      }

      await client.query(
        `UPDATE patrimoine.bien
         SET valeur_acquisition_ht = $2::numeric,
             frais_accessoires = $3::numeric,
             valeur_origine = $4::numeric,
             date_acquisition = $5::date,
             date_mise_en_service = $6::date,
             categorie_id = $7::uuid,
             nature = $8,
             attributs = $9::jsonb,
             modifie_par = $10, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [
          bien.id,
          ht,
          frais,
          valeurOrigine,
          dateAcq,
          dateMes,
          categorieId,
          nature,
          JSON.stringify(attributs),
          utilisateurId,
        ],
      );

      const entite = await client.query<{ code: string }>(
        `SELECT code FROM referentiel.entite WHERE id = $1`,
        [entiteId],
      );
      const annee = dateAcq.slice(0, 4);
      const seq = await this.numeros.prochain(client, entiteId, 'COR', annee);
      const numero = `COR-${entite.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`;

      await client.query(
        `UPDATE patrimoine.piece_patrimoine
         SET statut = 'VALIDE', numero = $2, valide_par = $3, valide_le = now(),
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, numero, utilisateurId],
      );

      const piece = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'piece_patrimoine',
        id,
        { statut: avant.statut },
        { statut: piece.statut, numero, valeurOrigine },
        contexte,
        'Validation correction acquisition',
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'bien',
        bien.id,
        {
          valeurOrigine: bien.valeur_origine,
          dateAcquisition: bien.date_acquisition,
          categorieId: bien.categorie_id,
        },
        {
          valeurOrigine,
          dateAcquisition: dateAcq,
          categorieId,
        },
        contexte,
        avant.motif,
      );
      return piece;
    });
  }

  async rejeter(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    motifRejet: string,
    contexte: ContexteTrace,
  ): Promise<CorrectionAcquisition> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouiller(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'SOUMIS' && avant.statut !== 'EN_VALIDATION') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Cette correction ne peut pas être rejetée.');
      }
      if (avant.initie_par === utilisateurId) {
        throw new ErreurMetier(
          'SEPARATION_DES_TACHES',
          'L’initiateur ne peut pas rejeter sa propre correction.',
          {
            regle: 'RG-DRT-01',
          },
        );
      }
      await client.query(
        `UPDATE patrimoine.piece_patrimoine
         SET statut = 'REJETE', motif_rejet = $2,
             modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, motifRejet, utilisateurId],
      );
      const apres = await this.vue(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'piece_patrimoine',
        id,
        { statut: avant.statut },
        { statut: apres.statut, motifRejet },
        contexte,
        motifRejet,
      );
      return apres;
    });
  }

  private controlerCorrections(corrections: Corrections, bien: BienDb): void {
    const cles = Object.keys(corrections);
    if (cles.length === 0) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Au moins une correction est obligatoire.');
    }
    const dateAcq = corrections.dateAcquisition ?? bien.date_acquisition;
    const dateMes =
      corrections.dateMiseEnService !== undefined ? corrections.dateMiseEnService : bien.date_mise_en_service;
    if (dateMes && dateMes < dateAcq) {
      throw new ErreurMetier(
        'DATE_MISE_EN_SERVICE_ANTERIEURE',
        'La date de mise en service doit être ≥ date d’acquisition.',
        { regle: 'RG-BIEN-02' },
      );
    }
    if (corrections.valeurAcquisitionHt !== undefined && Number(corrections.valeurAcquisitionHt) < 0) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'valeurAcquisitionHt invalide.');
    }
    if (corrections.fraisAccessoires !== undefined && Number(corrections.fraisAccessoires) < 0) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'fraisAccessoires invalide.');
    }
  }

  private snapshot(bien: BienDb): Record<string, unknown> {
    return {
      valeurAcquisitionHt: bien.valeur_acquisition_ht,
      fraisAccessoires: bien.frais_accessoires,
      valeurOrigine: bien.valeur_origine,
      dateAcquisition: bien.date_acquisition,
      dateMiseEnService: bien.date_mise_en_service,
      categorieId: bien.categorie_id,
      ...(typeof bien.attributs['dureeUtiliteMois'] === 'number'
        ? { dureeUtiliteMois: bien.attributs['dureeUtiliteMois'] }
        : {}),
      ...(typeof bien.attributs['sourceFinancement'] === 'string'
        ? { sourceFinancement: bien.attributs['sourceFinancement'] }
        : {}),
    };
  }

  private normaliserApres(corrections: Corrections, avant: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (corrections.valeurAcquisitionHt !== undefined)
      out.valeurAcquisitionHt = corrections.valeurAcquisitionHt;
    if (corrections.fraisAccessoires !== undefined) out.fraisAccessoires = corrections.fraisAccessoires;
    if (corrections.dateAcquisition !== undefined) out.dateAcquisition = corrections.dateAcquisition;
    if (corrections.dateMiseEnService !== undefined) out.dateMiseEnService = corrections.dateMiseEnService;
    if (corrections.categorieId !== undefined) out.categorieId = corrections.categorieId;
    if (corrections.dureeUtiliteMois !== undefined) out.dureeUtiliteMois = corrections.dureeUtiliteMois;
    if (corrections.sourceFinancement !== undefined) out.sourceFinancement = corrections.sourceFinancement;
    const ht =
      typeof out.valeurAcquisitionHt === 'string'
        ? out.valeurAcquisitionHt
        : (avant['valeurAcquisitionHt'] as string);
    const frais =
      typeof out.fraisAccessoires === 'string' ? out.fraisAccessoires : (avant['fraisAccessoires'] as string);
    out.valeurOrigine = (Number(ht) + Number(frais)).toFixed(2);
    return out;
  }

  private async genererEcritureCorrection(
    client: PoolClient,
    entiteId: string,
    pieceId: string,
    bienId: string,
    categorieId: string,
    montant: string,
    dateComptable: string,
    utilisateurId: string,
  ): Promise<void> {
    const schema = await client.query<{ schema_id: string; regle_id: string }>(
      `SELECT s.id AS schema_id, r.id AS regle_id
       FROM comptabilite.schema_comptable s
       JOIN comptabilite.regle_schema_comptable r ON r.schema_id = s.id
       WHERE s.entite_id = $1 AND s.statut = 'VALIDE' AND s.date_effet <= current_date
         AND r.evenement_comptable = 'CORRECTION_ACQUISITION'
         AND (r.categorie_id IS NULL OR r.categorie_id = $2) AND NOT r.sans_ecriture
       ORDER BY r.categorie_id NULLS LAST, s.date_effet DESC LIMIT 1`,
      [entiteId, categorieId],
    );
    if (!schema.rows[0]) {
      throw new ErreurMetier(
        'SCHEMA_COMPTABLE_INCOMPLET',
        'Schéma comptable incomplet pour CORRECTION_ACQUISITION.',
        { regle: 'RG-CPT-09' },
      );
    }
    const periode = await client.query<{ id: string }>(
      `SELECT id FROM comptabilite.periode
       WHERE entite_id = $1 AND statut = 'OUVERTE'
         AND $2::date BETWEEN date_debut AND date_fin
       LIMIT 1`,
      [entiteId, dateComptable],
    );
    if (!periode.rows[0]) {
      throw new ErreurMetier('PERIODE_CLOTUREE', 'Aucune période ouverte pour la date comptable.', {
        regle: 'RG-T06',
      });
    }
    const comptes = await client.query<{
      sens: string;
      variable_compte: string | null;
      compte_fixe: string | null;
    }>(
      `SELECT sens, variable_compte, compte_fixe FROM comptabilite.ligne_regle_schema
       WHERE regle_id = $1 ORDER BY rang`,
      [schema.rows[0]!.regle_id],
    );
    const param = await client.query<{ compte_immobilisation: string | null }>(
      `SELECT compte_immobilisation FROM referentiel.parametre_comptable_categorie
       WHERE categorie_id = $1 AND statut = 'VALIDE' ORDER BY date_effet DESC LIMIT 1`,
      [categorieId],
    );
    const annee = dateComptable.slice(0, 4);
    const seq = await this.numeros.prochain(client, entiteId, 'ECRITURE', annee);
    const numero = `ECR-${annee}-${seq.padStart(6, '0')}`;
    const ecriture = await client.query<{ id: string }>(
      `INSERT INTO comptabilite.ecriture
         (entite_id, numero, evenement_comptable, date_comptable, periode_id, journal, libelle,
          devise, source_type, source_id, bien_id, schema_id, cree_par)
       VALUES ($1,$2,'CORRECTION_ACQUISITION',$3::date,$4,'OD','Correction acquisition','XOF','PIECE_PATRIMOINE',$5,$6,$7,$8)
       RETURNING id`,
      [
        entiteId,
        numero,
        dateComptable,
        periode.rows[0]!.id,
        pieceId,
        bienId,
        schema.rows[0]!.schema_id,
        utilisateurId,
      ],
    );
    let rang = 1;
    for (const ligne of comptes.rows) {
      const compte =
        ligne.variable_compte === 'COMPTE_IMMOBILISATION'
          ? param.rows[0]?.compte_immobilisation
          : ligne.compte_fixe;
      if (!compte) {
        throw new ErreurMetier('SCHEMA_COMPTABLE_INCOMPLET', 'Compte non résolu pour l’écriture.');
      }
      await client.query(
        `INSERT INTO comptabilite.ligne_ecriture
           (entite_id, ecriture_id, rang, compte, debit, credit, libelle, cree_par)
         VALUES ($1,$2,$3,$4,$5::numeric,$6::numeric,$7,$8)`,
        [
          entiteId,
          ecriture.rows[0]!.id,
          rang,
          compte,
          ligne.sens === 'DEBIT' ? montant : '0',
          ligne.sens === 'CREDIT' ? montant : '0',
          'Correction acquisition',
          utilisateurId,
        ],
      );
      rang += 1;
    }
  }

  private async assurerCategorie(client: PoolClient, entiteId: string, categorieId: string): Promise<void> {
    const r = await client.query(
      `SELECT 1 FROM referentiel.categorie WHERE id = $1 AND entite_id = $2 AND niveau = 'CATEGORIE'`,
      [categorieId, entiteId],
    );
    if (!r.rows[0]) throw new ErreurMetier('REQUETE_INVALIDE', 'Catégorie introuvable.');
  }

  private async chargerBien(client: PoolClient, entiteId: string, bienId: string): Promise<BienDb> {
    const r = await client.query<BienDb>(
      `SELECT id, categorie_id, nature, statut, date_acquisition::text, date_mise_en_service::text,
              valeur_acquisition_ht::text, frais_accessoires::text, valeur_origine::text,
              verrou_comptable, coalesce(attributs, '{}'::jsonb) AS attributs, version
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
    const r = await client.query<PieceDb>(
      `SELECT id, entite_id, type_piece, numero, bien_id, motif, coalesce(donnees, '{}'::jsonb) AS donnees,
              statut, instance_circuit_id, initie_par, valide_par, valide_le, motif_rejet,
              version, cree_le, cree_par, modifie_le, modifie_par
       FROM patrimoine.piece_patrimoine
       WHERE entite_id = $1 AND id = $2 AND type_piece = 'CORRECTION_FICHE'
       FOR UPDATE`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Correction d’acquisition introuvable.');
    if (r.rows[0]!.version !== version) {
      throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
    }
    return r.rows[0]!;
  }

  private async vue(client: PoolClient, entiteId: string, id: string): Promise<CorrectionAcquisition> {
    const r = await client.query<PieceDb>(
      `SELECT id, entite_id, type_piece, numero, bien_id, motif, coalesce(donnees, '{}'::jsonb) AS donnees,
              statut, instance_circuit_id, initie_par, valide_par, valide_le, motif_rejet,
              version, cree_le, cree_par, modifie_le, modifie_par
       FROM patrimoine.piece_patrimoine
       WHERE entite_id = $1 AND id = $2 AND type_piece = 'CORRECTION_FICHE'`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Correction d’acquisition introuvable.');
    const row = r.rows[0]!;
    const dateSoumission =
      typeof row.donnees['dateSoumission'] === 'string' ? (row.donnees['dateSoumission'] as string) : null;
    return {
      id: row.id,
      entiteId: row.entite_id,
      numero: row.numero,
      identifiantProvisoire: `PROV-COR-${row.id.slice(0, 8)}`,
      statut: statutApi(row.statut),
      initiateurId: row.initie_par,
      instanceCircuitId: row.instance_circuit_id,
      etapeCourante: null,
      dateSoumission,
      dateValidation: row.valide_le ? row.valide_le.toISOString() : null,
      motifRejet: row.motif_rejet,
      documentId: null,
      bienId: row.bien_id,
      avant: (row.donnees['avant'] as Record<string, unknown>) ?? {},
      apres: (row.donnees['apres'] as Record<string, unknown>) ?? {},
      motif: row.motif,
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
