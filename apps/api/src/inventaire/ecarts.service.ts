import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type {
  DecisionEcart,
  EcartInventaire,
  LotRegularisation,
  PageEcartInventaire,
  ResultatActionsMasse,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { NumerotationService } from '../socle/numerotation/numerotation.service.js';
import { estEnValidationSimple } from '../socle/validation-simple.js';

const DECISIONS_API_VERS_DB: Record<string, string> = {
  REGULARISER_LOCALISATION: 'REGULARISER_LOCALISATION',
  REGULARISER_ETAT: 'MAJ_ETAT',
  DECLARER_MANQUANT: 'DECLARER_MANQUANT',
  JUSTIFIER_SANS_REGULARISATION: 'ECART_JUSTIFIE',
  INTEGRER_EXCEDENT: 'REGULARISATION_ENTREE',
  RATTACHER_A_UN_BIEN: 'ETIQUETTE_PERDUE',
  CORRIGER_ETIQUETTE: 'ETIQUETTE_PERDUE',
};

const DECISIONS_DB_VERS_API: Record<string, DecisionEcart['type']> = {
  REGULARISER_LOCALISATION: 'REGULARISER_LOCALISATION',
  REMIS_EN_PLACE: 'REGULARISER_LOCALISATION',
  DEJA_REGULARISE: 'JUSTIFIER_SANS_REGULARISATION',
  MAJ_ETAT: 'REGULARISER_ETAT',
  MAJ_ETAT_PROPOSER_REFORME: 'REGULARISER_ETAT',
  DECLARER_MANQUANT: 'DECLARER_MANQUANT',
  ECART_JUSTIFIE: 'JUSTIFIER_SANS_REGULARISATION',
  RETROUVE: 'JUSTIFIER_SANS_REGULARISATION',
  REGULARISATION_ENTREE: 'INTEGRER_EXCEDENT',
  ETIQUETTE_PERDUE: 'RATTACHER_A_UN_BIEN',
  BIEN_TIERS: 'JUSTIFIER_SANS_REGULARISATION',
  BIEN_SORTI_RETROUVE: 'INTEGRER_EXCEDENT',
};

/** Écarts d'inventaire et lots LRI (US-078 T1). */
@Injectable()
export class EcartsService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
  ) {}

  async lister(
    entiteId: string,
    campagneId: string,
    page: number,
    taille: number,
    filtres: { statut?: string; resultat?: string[] } = {},
  ): Promise<PageEcartInventaire> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.assurerCampagne(client, entiteId, campagneId);
      const vals: unknown[] = [campagneId];
      const parts = ['e.campagne_id = $1'];
      if (filtres.resultat?.length) {
        vals.push(filtres.resultat);
        parts.push(`e.type_ecart = ANY($${vals.length}::text[])`);
      }
      if (filtres.statut === 'A_TRAITER') {
        parts.push(`e.statut = 'OUVERT' AND e.decision IS NULL`);
      } else if (filtres.statut === 'DECIDE') {
        parts.push(`(e.decision IS NOT NULL AND e.statut IN ('OUVERT', 'PROPOSE', 'APPROUVE'))`);
      } else if (filtres.statut === 'REGULARISE') {
        parts.push(`e.statut = 'CLOS'`);
      }
      const where = parts.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM inventaire.ecart_inventaire e WHERE ${where}`,
        vals,
      );
      const lim = vals.length + 1;
      const off = vals.length + 2;
      const rows = await client.query(
        `SELECT e.*, i.code_bien
         FROM inventaire.ecart_inventaire e
         LEFT JOIN inventaire.instantane_theorique i
           ON i.campagne_id = e.campagne_id AND i.bien_id = e.bien_id
         WHERE ${where}
         ORDER BY e.type_ecart, e.cree_le
         LIMIT $${lim} OFFSET $${off}`,
        [...vals, taille, (page - 1) * taille],
      );
      return {
        donnees: rows.rows.map((r) => this.mapEcart(r as Record<string, unknown>)),
        page,
        taille,
        total: Number(total.rows[0]!.n),
      };
    });
  }

  async decider(
    entiteId: string,
    ecartId: string,
    versionAttendue: number,
    utilisateurId: string,
    decision: DecisionEcart,
    contexte: ContexteTrace,
  ): Promise<EcartInventaire> {
    return this.base.avecEntites([entiteId], async (client) => {
      const row = await this.assurerEcart(client, entiteId, ecartId);
      if (Number(row['version']) !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (row['statut'] !== 'OUVERT' || row['lot_decision_id'] != null) {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Écart déjà engagé dans un lot.');
      }
      if (decision.type === 'RECHERCHE_COMPLEMENTAIRE') {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          '« Poursuivre les recherches » n’est pas une décision (RG-INV-05).',
        );
      }
      const decisionDb = DECISIONS_API_VERS_DB[decision.type];
      if (!decisionDb) throw new ErreurMetier('REQUETE_INVALIDE', 'Décision inconnue.');
      if (decisionDb === 'DECLARER_MANQUANT' && row['bien_id']) {
        const bien = await client.query<{ statut: string }>(
          `SELECT statut FROM patrimoine.bien WHERE id = $1`,
          [row['bien_id']],
        );
        if (bien.rows[0] && bien.rows[0].statut !== 'EN_SERVICE') {
          throw new ErreurMetier(
            'BIEN_TRANSITION_INTERDITE',
            'Déclarer manquant réservé aux biens EN_SERVICE (Q-35).',
            { regle: 'Q-35' },
          );
        }
      }
      if (String(row['type_ecart']) === 'EXCEDENTAIRE' && decisionDb === 'DECLARER_MANQUANT') {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Décision incompatible avec l’écart.');
      }
      // Décisions sans lot LRI : clôture immédiate (RG-INV-05 / validation campagne).
      const clotureImmediate = [
        'ECART_JUSTIFIE',
        'DEJA_REGULARISE',
        'RETROUVE',
        'BIEN_TIERS',
        'REMIS_EN_PLACE',
      ].includes(decisionDb);
      await client.query(
        `UPDATE inventaire.ecart_inventaire
         SET decision = $2, justification = $3, decide_par = $4, decide_le = now(),
             statut = CASE WHEN $5 THEN 'CLOS' ELSE statut END,
             modifie_par = $4, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [ecartId, decisionDb, decision.motif, utilisateurId, clotureImmediate],
      );
      const apres = await this.assurerEcart(client, entiteId, ecartId);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'ecart_inventaire',
        ecartId,
        { decision: null },
        { decision: decisionDb },
        contexte,
        'Décision écart inventaire',
      );
      return this.mapEcart(apres);
    });
  }

  async deciderEnMasse(
    entiteId: string,
    utilisateurId: string,
    ecartIds: string[],
    decision: DecisionEcart,
    confirmation: boolean,
  ): Promise<ResultatActionsMasse> {
    if (!confirmation) {
      return {
        traites: 0,
        refuses: ecartIds.length,
        resultats: ecartIds.map((id) => ({
          id,
          statut: 'REFUSE' as const,
          code: 'REQUETE_INVALIDE' as const,
          message: 'Confirmation requise (confirmation=true).',
        })),
      };
    }
    let traites = 0;
    const resultats: NonNullable<ResultatActionsMasse['resultats']> = [];
    for (const id of ecartIds) {
      try {
        const row = await this.base.avecEntites([entiteId], (c) => this.assurerEcart(c, entiteId, id));
        await this.decider(entiteId, id, Number(row['version']), utilisateurId, decision, {
          correlationId: randomUUID(),
          adresseIp: '127.0.0.1',
          agentUtilisateur: null,
        });
        traites += 1;
        resultats.push({ id, statut: 'OK' });
      } catch (e) {
        resultats.push({
          id,
          statut: 'REFUSE',
          code: 'REQUETE_INVALIDE',
          message: e instanceof Error ? e.message : 'Échec',
        });
      }
    }
    return { traites, refuses: resultats.length - traites, resultats };
  }

  async creerLot(
    entiteId: string,
    campagneId: string,
    utilisateurId: string,
    ecartIds: string[],
    cleIdempotence: string,
    contexte: ContexteTrace,
  ): Promise<{ lot: LotRegularisation; rejouee: boolean }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const existante = await client.query<{ statut: string; reponse: unknown }>(
        `SELECT statut, reponse FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`,
        [utilisateurId, cleIdempotence],
      );
      if (existante.rows[0]) {
        if (existante.rows[0]!.statut === 'EN_COURS') {
          throw new ErreurMetier('REQUETE_IDEMPOTENTE_EN_COURS', 'Requête idempotente en cours.');
        }
        return { lot: existante.rows[0]!.reponse as LotRegularisation, rejouee: true };
      }
      await client.query(
        `INSERT INTO socle.cle_idempotence (cle, utilisateur_id, entite_id, methode, route, empreinte_requete)
         VALUES ($1,$2,$3,'POST','POST /api/v1/campagnes-inventaire/{id}/lots-regularisation',$4)`,
        [cleIdempotence, utilisateurId, entiteId, cleIdempotence.replace(/-/g, '').slice(0, 64)],
      );
      try {
        await this.assurerCampagne(client, entiteId, campagneId);
        if (ecartIds.length === 0) throw new ErreurMetier('REQUETE_INVALIDE', 'ecartIds obligatoire.');
        const ecarts = await client.query(
          `SELECT * FROM inventaire.ecart_inventaire
           WHERE entite_id = $1 AND campagne_id = $2 AND id = ANY($3::uuid[])`,
          [entiteId, campagneId, ecartIds],
        );
        if (ecarts.rows.length !== ecartIds.length) {
          throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Un ou plusieurs écarts introuvables.');
        }
        for (const e of ecarts.rows) {
          const r = e as Record<string, unknown>;
          if (r['statut'] !== 'OUVERT' || r['decision'] == null) {
            throw new ErreurMetier('TRANSITION_INTERDITE', 'Chaque écart doit être décidé avant le lot.');
          }
          if (r['lot_decision_id'] != null) {
            throw new ErreurMetier('BIEN_DEJA_ENGAGE', 'Écart déjà dans un lot.');
          }
        }
        const lotId = randomUUID();
        await client.query(
          `INSERT INTO inventaire.lot_decision_ecart
             (id, entite_id, campagne_id, statut, initie_par, cree_par, version)
           VALUES ($1,$2,$3,'BROUILLON',$4,$4,1)`,
          [lotId, entiteId, campagneId, utilisateurId],
        );
        await client.query(
          `UPDATE inventaire.ecart_inventaire
           SET lot_decision_id = $2, statut = 'PROPOSE',
               modifie_par = $3, modifie_le = now(), version = version + 1
           WHERE id = ANY($1::uuid[])`,
          [ecartIds, lotId, utilisateurId],
        );
        const lot = await this.mapLot(client, entiteId, lotId);
        await this.journal.insererCreation(
          client,
          entiteId,
          utilisateurId,
          'lot_decision_ecart',
          lotId,
          lot,
          contexte,
        );
        await client.query(
          `UPDATE socle.cle_idempotence SET statut = 'TERMINE', code_http = 201, reponse = $3::jsonb
           WHERE utilisateur_id = $1 AND cle = $2`,
          [utilisateurId, cleIdempotence, JSON.stringify(lot)],
        );
        return { lot, rejouee: false };
      } catch (erreur) {
        await client.query(`DELETE FROM socle.cle_idempotence WHERE utilisateur_id = $1 AND cle = $2`, [
          utilisateurId,
          cleIdempotence,
        ]);
        throw erreur;
      }
    });
  }

  async lireLot(entiteId: string, lotId: string): Promise<LotRegularisation> {
    return this.base.avecEntites([entiteId], (client) => this.mapLot(client, entiteId, lotId));
  }

  async soumettre(
    entiteId: string,
    lotId: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<LotRegularisation> {
    return this.base.avecEntites([entiteId], async (client) => {
      const lot = await this.assurerLot(client, entiteId, lotId);
      if (Number(lot['version']) !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (lot['statut'] !== 'BROUILLON') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Seul un lot brouillon se soumet.');
      }
      if (String(lot['initie_par']) !== utilisateurId) {
        throw new ErreurMetier('ACCES_REFUSE', 'Seul l’initiateur soumet le lot.');
      }
      await client.query(
        `UPDATE inventaire.lot_decision_ecart
         SET statut = 'SOUMIS', modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [lotId, utilisateurId],
      );
      const apres = await this.mapLot(client, entiteId, lotId);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'lot_decision_ecart',
        lotId,
        { statut: 'BROUILLON' },
        { statut: 'SOUMIS' },
        contexte,
        'Soumission lot régularisation',
      );
      return apres;
    });
  }

  async approuver(
    entiteId: string,
    lotId: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<LotRegularisation> {
    return this.base.avecEntites([entiteId], async (client) => {
      const lot = await this.assurerLot(client, entiteId, lotId);
      if (Number(lot['version']) !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (lot['statut'] !== 'SOUMIS') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Seul un lot soumis s’approuve.');
      }
      const sansControle = String(lot['initie_par']) === utilisateurId;
      if (sansControle && !(await estEnValidationSimple(client, entiteId))) {
        throw new ErreurMetier('SEPARATION_DES_TACHES', 'L’auteur du lot ne peut pas l’approuver.', {
          regle: 'RG-DRT-01',
        });
      }
      const annee = new Date().getFullYear().toString();
      const seq = await this.numeros.prochain(client, entiteId, 'LRI', annee);
      const entite = await client.query<{ code: string }>(
        `SELECT code FROM referentiel.entite WHERE id = $1`,
        [entiteId],
      );
      const numero = `LRI-${entite.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`;
      await client.query(
        `UPDATE inventaire.lot_decision_ecart
         SET statut = 'APPROUVE', numero = $2, valide_par = $3, valide_le = now(),
             sans_controle = $4, modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [lotId, numero, utilisateurId, sansControle],
      );
      const ecarts = await client.query(
        `SELECT * FROM inventaire.ecart_inventaire WHERE lot_decision_id = $1`,
        [lotId],
      );
      for (const e of ecarts.rows) {
        await this.appliquerEffet(client, e as Record<string, unknown>, utilisateurId);
      }
      await client.query(
        `UPDATE inventaire.ecart_inventaire
         SET statut = 'CLOS', modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE lot_decision_id = $1`,
        [lotId, utilisateurId],
      );
      const apres = await this.mapLot(client, entiteId, lotId);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'lot_decision_ecart',
        lotId,
        { statut: 'SOUMIS' },
        { statut: 'APPROUVE', numero },
        contexte,
        'Approbation lot régularisation',
      );
      return apres;
    });
  }

  private async appliquerEffet(
    client: PoolClient,
    ecart: Record<string, unknown>,
    utilisateurId: string,
  ): Promise<void> {
    const decision = String(ecart['decision'] ?? '');
    const bienId = ecart['bien_id'] != null ? String(ecart['bien_id']) : null;
    if (decision === 'DECLARER_MANQUANT' && bienId) {
      await client.query(
        `UPDATE patrimoine.bien
         SET statut = 'MANQUANT', modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $1 AND statut IN ('EN_SERVICE', 'EN_STOCK')`, // T11, T25 (AJ-09)
        [bienId, utilisateurId],
      );
    }
    if (decision === 'REGULARISER_LOCALISATION' && bienId) {
      const loc = await client.query<{ localisation_constatee_id: string | null }>(
        `SELECT localisation_constatee_id FROM inventaire.resultat_rapprochement
         WHERE campagne_id = $1 AND bien_id = $2 LIMIT 1`,
        [ecart['campagne_id'], bienId],
      );
      const localisationId = loc.rows[0]?.localisation_constatee_id;
      if (localisationId) {
        await client.query(
          `UPDATE patrimoine.bien
           SET localisation_id = $2, modifie_par = $3, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [bienId, localisationId, utilisateurId],
        );
      }
    }
  }

  private async assurerCampagne(client: PoolClient, entiteId: string, id: string) {
    const r = await client.query(`SELECT id FROM inventaire.campagne WHERE entite_id = $1 AND id = $2`, [
      entiteId,
      id,
    ]);
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Campagne introuvable.');
  }

  private async assurerEcart(
    client: PoolClient,
    entiteId: string,
    id: string,
  ): Promise<Record<string, unknown>> {
    const r = await client.query(
      `SELECT * FROM inventaire.ecart_inventaire WHERE entite_id = $1 AND id = $2`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Écart introuvable.');
    return r.rows[0] as Record<string, unknown>;
  }

  private async assurerLot(
    client: PoolClient,
    entiteId: string,
    id: string,
  ): Promise<Record<string, unknown>> {
    const r = await client.query(
      `SELECT * FROM inventaire.lot_decision_ecart WHERE entite_id = $1 AND id = $2`,
      [entiteId, id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Lot introuvable.');
    return r.rows[0] as Record<string, unknown>;
  }

  private mapEcart(r: Record<string, unknown>): EcartInventaire {
    const statutDb = String(r['statut']);
    let statut: EcartInventaire['statut'] = 'A_TRAITER';
    if (statutDb === 'CLOS') statut = 'REGULARISE';
    else if (r['decision'] != null || statutDb === 'PROPOSE' || statutDb === 'APPROUVE') statut = 'DECIDE';
    const decisionDb = r['decision'] != null ? String(r['decision']) : null;
    return {
      id: String(r['id']),
      campagneId: String(r['campagne_id']),
      resultatRapprochement: r['type_ecart'] as EcartInventaire['resultatRapprochement'],
      statut,
      bienId: r['bien_id'] != null ? String(r['bien_id']) : null,
      ...(r['code_bien'] != null ? { codeBien: String(r['code_bien']) } : {}),
      ficheProvisoireId: r['fiche_provisoire_id'] != null ? String(r['fiche_provisoire_id']) : null,
      ...(decisionDb
        ? {
            decision: {
              type: DECISIONS_DB_VERS_API[decisionDb] ?? 'JUSTIFIER_SANS_REGULARISATION',
              motif: String(r['justification'] ?? ''),
            },
          }
        : { decision: null }),
      decideParId: r['decide_par'] != null ? String(r['decide_par']) : null,
      pieceRegularisationId:
        r['piece_regularisation_id'] != null ? String(r['piece_regularisation_id']) : null,
      version: Number(r['version'] ?? 1),
      creeLe: r['cree_le'] instanceof Date ? r['cree_le'].toISOString() : String(r['cree_le']),
      creePar: String(r['cree_par']),
      ...(r['modifie_le']
        ? {
            modifieLe:
              r['modifie_le'] instanceof Date ? r['modifie_le'].toISOString() : String(r['modifie_le']),
          }
        : {}),
      ...(r['modifie_par'] != null ? { modifiePar: String(r['modifie_par']) } : {}),
    };
  }

  private async mapLot(client: PoolClient, entiteId: string, id: string): Promise<LotRegularisation> {
    const lot = await this.assurerLot(client, entiteId, id);
    const ids = await client.query<{ id: string }>(
      `SELECT id FROM inventaire.ecart_inventaire WHERE lot_decision_id = $1`,
      [id],
    );
    const statutDb = String(lot['statut']);
    const statutMap: Record<string, LotRegularisation['statut']> = {
      BROUILLON: 'BROUILLON',
      SOUMIS: 'SOUMISE',
      APPROUVE: 'VALIDEE',
      REJETE: 'REJETEE',
      RENVOYE: 'REJETEE',
    };
    return {
      id: String(lot['id']),
      entiteId: String(lot['entite_id']),
      campagneId: String(lot['campagne_id']),
      statut: statutMap[statutDb] ?? 'BROUILLON',
      version: Number(lot['version'] ?? 1),
      initiateurId: String(lot['initie_par']),
      numero: lot['numero'] != null ? String(lot['numero']) : null,
      identifiantProvisoire: `LRI-TMP-${String(lot['id']).slice(0, 8)}`,
      instanceCircuitId: null,
      etapeCourante: statutDb === 'SOUMIS' ? 'APPROBATION_DPAT' : null,
      dateSoumission:
        statutDb !== 'BROUILLON' && lot['modifie_le'] instanceof Date
          ? lot['modifie_le'].toISOString()
          : null,
      dateValidation: lot['valide_le'] instanceof Date ? lot['valide_le'].toISOString() : null,
      motifRejet: lot['motif_rejet'] != null ? String(lot['motif_rejet']) : null,
      documentId: null,
      ecartIds: ids.rows.map((r) => r.id),
      nombreEcarts: ids.rows.length,
      piecesAval: [],
    };
  }
}
