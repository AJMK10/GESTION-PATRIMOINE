import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type {
  CompteRendu,
  CreationCompteRendu,
  CreationDemandeIntervention,
  CreationOrdreTravail,
  DemandeIntervention,
  IndicateursGmao,
  OrdreTravail,
  PageDemandeIntervention,
  ValideurPossible,
  PageOrdreTravail,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { NotificationsService } from '../socle/notifications/notifications.service.js';
import { NumerotationService } from '../socle/numerotation/numerotation.service.js';
import { jour } from '../socle/jour.js';
import { estEnValidationSimple } from '../socle/validation-simple.js';

type LigneOt = Record<string, unknown>;
type LigneDi = Record<string, unknown>;

@Injectable()
export class OrdresTravailService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  async listerOt(
    entiteId: string,
    page: number,
    taille: number,
    filtres: { statut?: string[]; bienId?: string; q?: string } = {},
  ): Promise<PageOrdreTravail> {
    return this.base.avecEntites([entiteId], async (client) => {
      const vals: unknown[] = [entiteId];
      const parts = ['entite_id = $1'];
      if (filtres.statut?.length) {
        vals.push(filtres.statut);
        parts.push(`statut = ANY($${vals.length}::text[])`);
      }
      if (filtres.bienId) {
        vals.push(filtres.bienId);
        parts.push(`bien_id = $${vals.length}::uuid`);
      }
      if (filtres.q?.trim()) {
        vals.push(`%${filtres.q.trim()}%`);
        parts.push(`(coalesce(numero,'') ILIKE $${vals.length} OR libelle ILIKE $${vals.length})`);
      }
      const where = parts.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM maintenance.ordre_travail WHERE ${where}`,
        vals,
      );
      vals.push(taille, (page - 1) * taille);
      const rows = await client.query(
        `SELECT o.*,
                (SELECT nullif(trim(coalesce(a.prenoms, '') || ' ' || coalesce(a.nom, '')), '')
                   FROM identite.utilisateur u LEFT JOIN referentiel.agent a ON a.id = u.agent_id
                  WHERE u.id = o.valideur_designe_id) AS valideur_designe_nom
           FROM maintenance.ordre_travail o WHERE ${where}
         ORDER BY cree_le DESC LIMIT $${vals.length - 1} OFFSET $${vals.length}`,
        vals,
      );
      return {
        donnees: rows.rows.map((r) => this.mapOt(r)),
        page,
        taille,
        total: Number(total.rows[0]!.n),
      };
    });
  }

  async lireOt(entiteId: string, id: string): Promise<OrdreTravail> {
    return this.base.avecEntites([entiteId], async (client) => {
      const row = await client.query(
        `SELECT * FROM maintenance.ordre_travail WHERE entite_id = $1 AND id = $2`,
        [entiteId, id],
      );
      if (!row.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Ordre de travail introuvable.');
      return this.mapOt(row.rows[0]!);
    });
  }

  async creerOt(
    entiteId: string,
    utilisateurId: string,
    demande: CreationOrdreTravail,
    contexte: ContexteTrace,
  ): Promise<OrdreTravail> {
    return this.base.avecEntites([entiteId], async (client) => {
      const bien = await this.chargerBien(client, entiteId, demande.bienId);
      if (!['EN_SERVICE', 'EN_STOCK', 'EN_MAINTENANCE'].includes(String(bien.statut))) {
        throw new ErreurMetier(
          'BIEN_TRANSITION_INTERDITE',
          await this.raisonBienIndisponible(client, entiteId, demande.bienId, String(bien.statut)),
        );
      }
      const id = randomUUID();
      await client.query(
        `INSERT INTO maintenance.ordre_travail
           (id, entite_id, bien_id, demande_intervention_id, contrat_id, type_ot, libelle, description,
            priorite, criticite_bien, statut, date_planifiee, checklist, initie_par, cree_par, version)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'BROUILLON',$11::date,$12::jsonb,$13,$13,1)`,
        [
          id,
          entiteId,
          demande.bienId,
          demande.demandeInterventionId ?? null,
          demande.contratId ?? null,
          demande.typeOt ?? 'CORRECTIF',
          demande.libelle,
          demande.description ?? null,
          demande.priorite ?? 'NORMALE',
          bien.criticite ?? null,
          demande.datePlanifiee ?? null,
          JSON.stringify(demande.checklist ?? []),
          utilisateurId,
        ],
      );
      if (demande.demandeInterventionId) {
        await client.query(
          `UPDATE maintenance.demande_intervention
           SET statut = 'CONVERTIE', ordre_travail_id = $1, modifie_par = $2, modifie_le = now(), version = version + 1
           WHERE id = $3 AND entite_id = $4 AND statut = 'OUVERTE'`,
          [id, utilisateurId, demande.demandeInterventionId, entiteId],
        );
      }
      const ot = await this.vueOt(client, entiteId, id);
      await this.journal.insererCreation(client, entiteId, utilisateurId, 'ordre-travail', id, ot, contexte);
      return ot;
    });
  }

  async soumettreOt(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
    valideurId?: string,
  ): Promise<OrdreTravail> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouillerOt(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'BROUILLON') {
        throw new ErreurMetier('STATUT_INVALIDE', 'Seul un OT brouillon peut être soumis.');
      }
      const simple = await estEnValidationSimple(client, entiteId);
      if (!simple && !valideurId) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Choisissez la personne qui validera l’intervention.');
      }
      if (valideurId) {
        const possibles = await this.notifications.destinatairesPermission(
          client,
          entiteId,
          'ordre-travail:valider',
          [String(avant.initie_par)],
        );
        if (!possibles.includes(valideurId)) {
          throw new ErreurMetier(
            'REQUETE_INVALIDE',
            'Cette personne ne peut pas valider l’intervention : choisissez-en une autre.',
          );
        }
      }
      await client.query(
        `UPDATE maintenance.ordre_travail
         SET statut = 'SOUMIS', valideur_designe_id = $3, modifie_par = $1, modifie_le = now(),
             version = version + 1
         WHERE id = $2`,
        [utilisateurId, id, valideurId ?? null],
      );
      if (valideurId) {
        await this.notifications.emettreInApp(client, {
          entiteId,
          destinataireId: valideurId,
          typeEvenement: 'TACHE_A_TRAITER',
          titre: 'Intervention à valider',
          message: `L’intervention « ${String(avant.libelle)} » attend votre validation (Réparations et entretien).`,
          objetType: 'ordre_travail',
          objetId: id,
          priorite: avant.priorite === 'CRITIQUE' || avant.priorite === 'HAUTE' ? 'HAUTE' : 'NORMALE',
          creePar: utilisateurId,
          evenementId: randomUUID(),
        });
      }
      const apres = await this.vueOt(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'ordre-travail',
        id,
        avant,
        apres,
        contexte,
      );
      return apres;
    });
  }

  async validerOt(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<OrdreTravail> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouillerOt(client, entiteId, id, versionAttendue);
      if (!['BROUILLON', 'SOUMIS'].includes(String(avant.statut))) {
        throw new ErreurMetier('STATUT_INVALIDE', 'OT non validable.');
      }
      const autoValide = String(avant.initie_par) === utilisateurId;
      if (autoValide && !(await estEnValidationSimple(client, entiteId))) {
        const designe = avant.valideur_designe_id
          ? (await this.vueOt(client, entiteId, id)).valideurDesigneNom
          : null;
        throw new ErreurMetier(
          'SEPARATION_DES_TACHES',
          designe
            ? `Vous avez créé cette intervention : c’est ${designe} qui doit la valider.`
            : 'Vous avez créé cette intervention : une autre personne doit la valider. Envoyez-la pour validation en choisissant le valideur.',
        );
      }
      const annee = new Date().getFullYear().toString();
      const entite = await client.query<{ code: string }>(
        `SELECT code FROM referentiel.entite WHERE id = $1`,
        [entiteId],
      );
      const seq = await this.numeros.prochain(client, entiteId, 'OT', annee);
      const numero = `OT-${entite.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`;
      const heuresSla =
        avant.priorite === 'CRITIQUE'
          ? 8
          : avant.priorite === 'HAUTE'
            ? 24
            : avant.priorite === 'NORMALE'
              ? 72
              : 168;

      await client.query(
        `UPDATE maintenance.ordre_travail
         SET statut = 'VALIDE', numero = $1, valide_par = $2, valide_le = now(), auto_valide = $5,
             heures_sla = $4::int, date_limite_sla = now() + make_interval(hours => $4::int),
             modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $3`,
        [numero, utilisateurId, id, heuresSla, autoValide],
      );

      await this.appliquerTransitionBien(client, entiteId, String(avant.bien_id), 'T09', utilisateurId);

      const apres = await this.vueOt(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'ordre-travail',
        id,
        avant,
        apres,
        contexte,
      );
      return apres;
    });
  }

  /** Annule une intervention pas encore validée (bien parti en sortie, demande faite par erreur…). */
  async annulerOt(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<OrdreTravail> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouillerOt(client, entiteId, id, versionAttendue);
      if (!['BROUILLON', 'SOUMIS'].includes(String(avant.statut))) {
        throw new ErreurMetier(
          'STATUT_INVALIDE',
          'Seule une intervention pas encore validée peut être annulée.',
        );
      }
      await client.query(
        `UPDATE maintenance.ordre_travail
         SET statut = 'ANNULE', modifie_par = $1, modifie_le = now(), version = version + 1
         WHERE id = $2`,
        [utilisateurId, id],
      );
      const apres = await this.vueOt(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'ordre-travail',
        id,
        avant,
        apres,
        contexte,
      );
      return apres;
    });
  }

  async demarrerOt(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<OrdreTravail> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouillerOt(client, entiteId, id, versionAttendue);
      if (avant.statut !== 'VALIDE') throw new ErreurMetier('STATUT_INVALIDE', 'OT non démarrable.');
      await client.query(
        `UPDATE maintenance.ordre_travail
         SET statut = 'EN_COURS', demarre_le = coalesce(demarre_le, now()),
             modifie_par = $1, modifie_le = now(), version = version + 1
         WHERE id = $2`,
        [utilisateurId, id],
      );
      const apres = await this.vueOt(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'ordre-travail',
        id,
        avant,
        apres,
        contexte,
      );
      return apres;
    });
  }

  async cloturerOt(
    entiteId: string,
    id: string,
    versionAttendue: number,
    utilisateurId: string,
    cr: CreationCompteRendu,
    contexte: ContexteTrace,
  ): Promise<{ ot: OrdreTravail; compteRendu: CompteRendu }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.verrouillerOt(client, entiteId, id, versionAttendue);
      if (!['VALIDE', 'EN_COURS'].includes(String(avant.statut))) {
        throw new ErreurMetier('STATUT_INVALIDE', 'OT non clôturable.');
      }

      // RG-MNT-03 : intervention sous garantie → coût interne à zéro
      const garantie = await client.query<{ id: string }>(
        `SELECT id FROM patrimoine.garantie
         WHERE entite_id = $1 AND bien_id = $2 AND date_fin >= CURRENT_DATE
         LIMIT 1`,
        [entiteId, avant.bien_id],
      );
      const sousGarantie = Boolean(garantie.rows[0]);
      if (sousGarantie) {
        await client.query(
          `UPDATE maintenance.ordre_travail
           SET cout_main_oeuvre = 0, cout_pieces = 0, cout_externe = 0,
               modifie_par = $1, modifie_le = now(), version = version + 1
           WHERE id = $2`,
          [utilisateurId, id],
        );
      }

      const crId = randomUUID();
      await client.query(
        `INSERT INTO maintenance.compte_rendu
           (id, entite_id, ordre_travail_id, resume, travaux_realises, checklist_resultat,
            compteur_releve, document_id, photo_avant_document_id, photo_apres_document_id,
            signature_base64, signe_par, signe_le, cree_par, version)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,now(),$12,1)`,
        [
          crId,
          entiteId,
          id,
          cr.resume,
          cr.travauxRealises ?? null,
          JSON.stringify(cr.checklistResultat ?? []),
          cr.compteurReleve ?? null,
          cr.documentId ?? null,
          cr.photoAvantDocumentId ?? null,
          cr.photoApresDocumentId ?? null,
          cr.signatureBase64 ?? null,
          utilisateurId,
        ],
      );
      await client.query(
        `UPDATE maintenance.ordre_travail
         SET statut = 'CLOTURE', cloture_le = now(),
             demarre_le = coalesce(demarre_le, valide_le, cree_le),
             modifie_par = $1, modifie_le = now(), version = version + 1
         WHERE id = $2`,
        [utilisateurId, id],
      );
      await this.appliquerTransitionBien(client, entiteId, String(avant.bien_id), 'T10', utilisateurId);

      const ot = await this.vueOt(client, entiteId, id);

      // RG-MNT-02 : coût > 50 % VNC → alerte proposition de réforme
      if (!sousGarantie) {
        const coutTotal =
          Number(ot.coutMainOeuvre || 0) + Number(ot.coutPieces || 0) + Number(ot.coutExterne || 0);
        const vnc = await client.query<{ vnc: string | null }>(
          `SELECT GREATEST(
             COALESCE(b.valeur_origine, 0) - COALESCE((
               SELECT p.cumul_initial + COALESCE((
                 SELECT sum(l.dotation) FROM comptabilite.ligne_amortissement l
                 WHERE l.plan_id = p.id AND l.statut = 'COMPTABILISEE'), 0)
               FROM comptabilite.plan_amortissement p
               WHERE p.bien_id = b.id AND p.type_plan = 'COMPTABLE' AND p.courant LIMIT 1
             ), 0),
             0
           )::text AS vnc
           FROM patrimoine.bien b WHERE b.id = $1`,
          [avant.bien_id],
        );
        const seuil = Number(vnc.rows[0]?.vnc ?? 0) * 0.5;
        if (seuil > 0 && coutTotal > seuil) {
          await this.notifications.notifierPermission(client, {
            entiteId,
            permissionCode: 'dossier-sortie:creer',
            typeEvenement: 'ALERTE_REFORME_COUT_OT',
            titre: 'Alerte réforme — coût OT élevé',
            message: `OT ${ot.numero ?? id} : coût ${coutTotal.toFixed(0)} > 50 % VNC (${seuil.toFixed(0)}). Proposition de réforme recommandée.`,
            objetType: 'ordre-travail',
            objetId: id,
            priorite: 'HAUTE',
            creePar: utilisateurId,
          });
        }
      }
      const compteRendu: CompteRendu = {
        id: crId,
        ordreTravailId: id,
        resume: cr.resume,
        travauxRealises: cr.travauxRealises ?? null,
        checklistResultat: cr.checklistResultat ?? [],
        compteurReleve: cr.compteurReleve != null ? String(cr.compteurReleve) : null,
        documentId: cr.documentId ?? null,
        photoAvantDocumentId: cr.photoAvantDocumentId ?? null,
        photoApresDocumentId: cr.photoApresDocumentId ?? null,
        signatureBase64: cr.signatureBase64 ?? null,
        version: 1,
      };
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'ordre-travail',
        id,
        avant,
        ot,
        contexte,
      );
      return { ot, compteRendu };
    });
  }

  async listerDi(
    entiteId: string,
    page: number,
    taille: number,
    filtres: { statut?: string[]; bienId?: string } = {},
  ): Promise<PageDemandeIntervention> {
    return this.base.avecEntites([entiteId], async (client) => {
      const vals: unknown[] = [entiteId];
      const parts = ['entite_id = $1'];
      if (filtres.statut?.length) {
        vals.push(filtres.statut);
        parts.push(`statut = ANY($${vals.length}::text[])`);
      }
      if (filtres.bienId) {
        vals.push(filtres.bienId);
        parts.push(`bien_id = $${vals.length}::uuid`);
      }
      const where = parts.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM maintenance.demande_intervention WHERE ${where}`,
        vals,
      );
      vals.push(taille, (page - 1) * taille);
      const rows = await client.query(
        `SELECT * FROM maintenance.demande_intervention WHERE ${where}
         ORDER BY cree_le DESC LIMIT $${vals.length - 1} OFFSET $${vals.length}`,
        vals,
      );
      return {
        donnees: rows.rows.map((r) => this.mapDi(r)),
        page,
        taille,
        total: Number(total.rows[0]!.n),
      };
    });
  }

  async creerDi(
    entiteId: string,
    utilisateurId: string,
    demande: CreationDemandeIntervention,
    contexte: ContexteTrace,
  ): Promise<DemandeIntervention> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.chargerBien(client, entiteId, demande.bienId);
      const id = randomUUID();
      const annee = new Date().getFullYear().toString();
      const entite = await client.query<{ code: string }>(
        `SELECT code FROM referentiel.entite WHERE id = $1`,
        [entiteId],
      );
      const seq = await this.numeros.prochain(client, entiteId, 'DI', annee);
      const numero = `DI-${entite.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`;
      await client.query(
        `INSERT INTO maintenance.demande_intervention
           (id, entite_id, numero, bien_id, incident_id, libelle, description, urgence,
            statut, demandeur_id, cree_par, version)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'OUVERTE',$9,$9,1)`,
        [
          id,
          entiteId,
          numero,
          demande.bienId,
          demande.incidentId ?? null,
          demande.libelle,
          demande.description ?? null,
          demande.urgence ?? 'NORMALE',
          utilisateurId,
        ],
      );
      const di = await this.vueDi(client, entiteId, id);
      await this.journal.insererCreation(
        client,
        entiteId,
        utilisateurId,
        'demande-intervention',
        id,
        di,
        contexte,
      );
      const bien = await client.query<{ code_bien: string; libelle: string }>(
        `SELECT code_bien, libelle FROM patrimoine.bien WHERE id = $1`,
        [demande.bienId],
      );
      await this.notifications.notifierPermission(client, {
        entiteId,
        permissionCode: 'ordre-travail:lire',
        exclusIds: [utilisateurId],
        typeEvenement: 'TACHE_A_TRAITER',
        titre: 'Panne déclarée',
        message: `« ${bien.rows[0]!.libelle} » (${bien.rows[0]!.code_bien}) : ${demande.description ?? demande.libelle}`,
        objetType: 'bien',
        objetId: demande.bienId,
        priorite: demande.urgence === 'CRITIQUE' ? 'HAUTE' : 'NORMALE',
        creePar: utilisateurId,
        evenementCle: id,
      });
      return di;
    });
  }

  async indicateurs(entiteId: string): Promise<IndicateursGmao> {
    return this.base.avecEntites([entiteId], async (client) => {
      const ot = await client.query<{
        ouverts: string;
        retard: string;
        mttr: string | null;
        preventif: string;
        total_clos: string;
        cout: string;
      }>(
        `SELECT
           count(*) FILTER (WHERE statut NOT IN ('CLOTURE','ANNULE','REJETE'))::text AS ouverts,
           count(*) FILTER (
             WHERE statut NOT IN ('CLOTURE','ANNULE','REJETE')
               AND date_limite_sla IS NOT NULL AND date_limite_sla < now()
           )::text AS retard,
           avg(EXTRACT(EPOCH FROM (cloture_le - demarre_le)) / 3600.0)
             FILTER (WHERE statut = 'CLOTURE' AND demarre_le IS NOT NULL AND cloture_le IS NOT NULL)::text AS mttr,
           count(*) FILTER (WHERE statut = 'CLOTURE' AND type_ot = 'PREVENTIF')::text AS preventif,
           count(*) FILTER (WHERE statut = 'CLOTURE')::text AS total_clos,
           coalesce(sum(cout_main_oeuvre + cout_pieces + cout_externe)
             FILTER (WHERE statut = 'CLOTURE'), 0)::text AS cout
         FROM maintenance.ordre_travail WHERE entite_id = $1`,
        [entiteId],
      );
      const mtbf = await client.query<{ mtbf: string | null }>(
        `WITH clos AS (
           SELECT bien_id, cloture_le,
                  lag(cloture_le) OVER (PARTITION BY bien_id ORDER BY cloture_le) AS prev
           FROM maintenance.ordre_travail
           WHERE entite_id = $1 AND statut = 'CLOTURE' AND type_ot = 'CORRECTIF' AND cloture_le IS NOT NULL
         )
         SELECT avg(EXTRACT(EPOCH FROM (cloture_le - prev)) / 86400.0)::text AS mtbf
         FROM clos WHERE prev IS NOT NULL`,
        [entiteId],
      );
      const gar = await client.query<{ j90: string; j30: string; j7: string }>(
        `SELECT
           count(*) FILTER (WHERE date_fin BETWEEN CURRENT_DATE AND CURRENT_DATE + 90)::text AS j90,
           count(*) FILTER (WHERE date_fin BETWEEN CURRENT_DATE AND CURRENT_DATE + 30)::text AS j30,
           count(*) FILTER (WHERE date_fin BETWEEN CURRENT_DATE AND CURRENT_DATE + 7)::text AS j7
         FROM patrimoine.garantie WHERE entite_id = $1 AND date_fin >= CURRENT_DATE`,
        [entiteId],
      );
      const r = ot.rows[0]!;
      const totalClos = Number(r.total_clos);
      const preventif = Number(r.preventif);
      return {
        otOuverts: Number(r.ouverts),
        otEnRetardSla: Number(r.retard),
        mttrHeures: r.mttr == null ? null : Math.round(Number(r.mttr) * 10) / 10,
        mtbfJours: mtbf.rows[0]?.mtbf == null ? null : Math.round(Number(mtbf.rows[0].mtbf) * 10) / 10,
        partPreventifPct: totalClos === 0 ? null : Math.round((preventif * 1000) / totalClos) / 10,
        coutMaintenanceCumule: r.cout,
        garantiesEcheanceJ90: Number(gar.rows[0]?.j90 ?? 0),
        garantiesEcheanceJ30: Number(gar.rows[0]?.j30 ?? 0),
        garantiesEcheanceJ7: Number(gar.rows[0]?.j7 ?? 0),
      };
    });
  }

  async mettreCriticite(
    entiteId: string,
    bienId: string,
    criticite: 'A' | 'B' | 'C',
    versionAttendue: number,
    utilisateurId: string,
  ): Promise<{ id: string; criticite: string; version: number }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const bien = await client.query<{ version: number }>(
        `UPDATE patrimoine.bien
         SET criticite = $1, modifie_par = $2, modifie_le = now(), version = version + 1
         WHERE id = $3 AND entite_id = $4 AND version = $5
         RETURNING version`,
        [criticite, utilisateurId, bienId, entiteId, versionAttendue],
      );
      if (!bien.rows[0]) throw new ErreurMetier('CONFLIT_VERSION', 'Version du bien périmée ou introuvable.');
      return { id: bienId, criticite, version: Number(bien.rows[0].version) };
    });
  }

  private async appliquerTransitionBien(
    client: PoolClient,
    entiteId: string,
    bienId: string,
    code: 'T09' | 'T10',
    utilisateurId: string,
  ): Promise<void> {
    const tr = await client.query<{ statut_de: string; statut_vers: string; actif: boolean }>(
      `SELECT statut_de, statut_vers, actif FROM patrimoine.transition_statut WHERE code = $1`,
      [code],
    );
    if (!tr.rows[0]?.actif) {
      throw new ErreurMetier('BIEN_TRANSITION_INTERDITE', `Transition ${code} inactive.`);
    }
    const { statut_de, statut_vers } = tr.rows[0]!;
    const maj = await client.query(
      `UPDATE patrimoine.bien
       SET statut = $1, modifie_par = $2, modifie_le = now(), version = version + 1
       WHERE id = $3 AND entite_id = $4 AND statut = $5
       RETURNING id`,
      [statut_vers, utilisateurId, bienId, entiteId, statut_de],
    );
    if (!maj.rows[0]) {
      // T09 : déjà EN_MAINTENANCE OK ; T10 : déjà EN_SERVICE OK si multi-OT
      const actuel = await client.query<{ statut: string }>(
        `SELECT statut FROM patrimoine.bien WHERE id = $1 AND entite_id = $2`,
        [bienId, entiteId],
      );
      if (code === 'T09' && actuel.rows[0]?.statut === 'EN_MAINTENANCE') return;
      if (code === 'T10' && actuel.rows[0]?.statut === 'EN_SERVICE') return;
      // Bien en stock : réparé sur place, il reste en stock (pas de passage en maintenance).
      if (actuel.rows[0]?.statut === 'EN_STOCK') return;
      // Si d'autres OT ouverts restent, rester en maintenance
      if (code === 'T10') {
        const autres = await client.query(
          `SELECT 1 FROM maintenance.ordre_travail
           WHERE entite_id = $1 AND bien_id = $2 AND statut IN ('VALIDE','EN_COURS')
           LIMIT 1`,
          [entiteId, bienId],
        );
        if (autres.rows[0]) return;
      }
      throw new ErreurMetier(
        'BIEN_TRANSITION_INTERDITE',
        await this.raisonBienIndisponible(client, entiteId, bienId, String(actuel.rows[0]?.statut ?? '?')),
      );
    }
  }

  /** Explique en clair pourquoi le bien ne peut pas entrer en réparation, et quoi faire. */
  private async raisonBienIndisponible(
    client: PoolClient,
    entiteId: string,
    bienId: string,
    statut: string,
  ): Promise<string> {
    if (statut === 'PROPOSE_REFORME' || statut === 'REFORME') {
      const dossier = await client.query<{ numero: string | null }>(
        `SELECT d.numero FROM sortie.dossier_sortie d
           JOIN sortie.ligne_dossier_sortie l ON l.dossier_id = d.id
          WHERE d.entite_id = $1 AND l.bien_id = $2
          ORDER BY d.cree_le DESC LIMIT 1`,
        [entiteId, bienId],
      );
      const ref = dossier.rows[0]?.numero ? ` n° ${dossier.rows[0].numero}` : '';
      return statut === 'REFORME'
        ? `Ce bien est réformé (dossier de sortie${ref}) : il ne peut plus être réparé. Annulez cette intervention.`
        : `Ce bien est proposé à la sortie (dossier de sortie${ref}). Pour le réparer, allez dans « Ventes et mises au rebut », cliquez sur « Réparer plutôt » pour ce dossier puis faites-le approuver : le bien passera en réparation et cette intervention pourra être validée. Sinon, annulez cette intervention.`;
    }
    const libelles: Record<string, string> = {
      SORTI: 'est sorti du patrimoine',
      MANQUANT: 'est déclaré manquant',
      EN_TRANSIT: 'est en cours de transfert',
      EN_PRET: 'est prêté',
      RECEPTIONNE: 'n’est pas encore étiqueté ni mis en service',
    };
    return `Ce bien ${libelles[statut] ?? `est au statut ${statut}`} : il ne peut pas être réparé pour le moment.`;
  }

  private async chargerBien(client: PoolClient, entiteId: string, bienId: string): Promise<LigneOt> {
    const row = await client.query(
      `SELECT id, statut, criticite FROM patrimoine.bien WHERE entite_id = $1 AND id = $2`,
      [entiteId, bienId],
    );
    if (!row.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable.');
    return row.rows[0]!;
  }

  private async verrouillerOt(
    client: PoolClient,
    entiteId: string,
    id: string,
    versionAttendue: number,
  ): Promise<LigneOt> {
    const row = await client.query(
      `SELECT * FROM maintenance.ordre_travail WHERE entite_id = $1 AND id = $2 FOR UPDATE`,
      [entiteId, id],
    );
    if (!row.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Ordre de travail introuvable.');
    if (Number(row.rows[0].version) !== versionAttendue) {
      throw new ErreurMetier('CONFLIT_VERSION', 'Version de l’OT périmée.');
    }
    return row.rows[0]!;
  }

  private async vueOt(client: PoolClient, entiteId: string, id: string): Promise<OrdreTravail> {
    const row = await client.query(
      `SELECT o.*,
                (SELECT nullif(trim(coalesce(a.prenoms, '') || ' ' || coalesce(a.nom, '')), '')
                   FROM identite.utilisateur u LEFT JOIN referentiel.agent a ON a.id = u.agent_id
                  WHERE u.id = o.valideur_designe_id) AS valideur_designe_nom
           FROM maintenance.ordre_travail o WHERE o.entite_id = $1 AND o.id = $2`,
      [entiteId, id],
    );
    return this.mapOt(row.rows[0]!);
  }

  private async vueDi(client: PoolClient, entiteId: string, id: string): Promise<DemandeIntervention> {
    const row = await client.query(
      `SELECT * FROM maintenance.demande_intervention WHERE entite_id = $1 AND id = $2`,
      [entiteId, id],
    );
    return this.mapDi(row.rows[0]!);
  }

  private mapOt(r: LigneOt): OrdreTravail {
    return {
      id: String(r.id),
      entiteId: String(r.entite_id),
      numero: r.numero == null ? null : String(r.numero),
      bienId: String(r.bien_id),
      demandeInterventionId: r.demande_intervention_id == null ? null : String(r.demande_intervention_id),
      planOccurrenceId: r.plan_occurrence_id == null ? null : String(r.plan_occurrence_id),
      contratId: r.contrat_id == null ? null : String(r.contrat_id),
      typeOt: r.type_ot as OrdreTravail['typeOt'],
      libelle: String(r.libelle),
      description: r.description == null ? null : String(r.description),
      priorite: r.priorite as OrdreTravail['priorite'],
      criticiteBien: (r.criticite_bien as OrdreTravail['criticiteBien']) ?? null,
      statut: r.statut as OrdreTravail['statut'],
      datePlanifiee: r.date_planifiee == null ? null : jour(r.date_planifiee),
      dateLimiteSla: r.date_limite_sla == null ? null : new Date(String(r.date_limite_sla)).toISOString(),
      assigneA: r.assigne_a == null ? null : String(r.assigne_a),
      prestataireId: r.prestataire_id == null ? null : String(r.prestataire_id),
      checklist: Array.isArray(r.checklist) ? r.checklist : [],
      coutMainOeuvre: String(r.cout_main_oeuvre ?? '0'),
      coutPieces: String(r.cout_pieces ?? '0'),
      coutExterne: String(r.cout_externe ?? '0'),
      initiePar: r.initie_par == null ? null : String(r.initie_par),
      valideurDesigneId: r.valideur_designe_id == null ? null : String(r.valideur_designe_id),
      valideurDesigneNom: r.valideur_designe_nom == null ? null : String(r.valideur_designe_nom),
      version: Number(r.version),
    };
  }

  /** Personnes actives pouvant valider une intervention, sauf l'utilisateur courant. */
  async valideursPossibles(entiteId: string, utilisateurId: string): Promise<ValideurPossible[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const ids = await this.notifications.destinatairesPermission(
        client,
        entiteId,
        'ordre-travail:valider',
        [utilisateurId],
      );
      if (ids.length === 0) return [];
      const r = await client.query<{ id: string; nom: string }>(
        `SELECT u.id,
                coalesce(nullif(trim(coalesce(a.prenoms, '') || ' ' || coalesce(a.nom, '')), ''), u.email) AS nom
           FROM identite.utilisateur u LEFT JOIN referentiel.agent a ON a.id = u.agent_id
          WHERE u.id = ANY($1::uuid[])
          ORDER BY 2`,
        [ids],
      );
      return r.rows.map((l) => ({ id: l.id, nom: l.nom }));
    });
  }

  private mapDi(r: LigneDi): DemandeIntervention {
    return {
      id: String(r.id),
      entiteId: String(r.entite_id),
      numero: r.numero == null ? null : String(r.numero),
      bienId: String(r.bien_id),
      incidentId: r.incident_id == null ? null : String(r.incident_id),
      libelle: String(r.libelle),
      description: r.description == null ? null : String(r.description),
      urgence: r.urgence as DemandeIntervention['urgence'],
      statut: r.statut as DemandeIntervention['statut'],
      ordreTravailId: r.ordre_travail_id == null ? null : String(r.ordre_travail_id),
      version: Number(r.version),
    };
  }
}
