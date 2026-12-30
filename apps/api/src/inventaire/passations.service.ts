import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import type { Donnees } from '../socle/documents/gabarits.js';
import { type Acteur, aLaPermission } from '../socle/identite/acteur.js';
import { NotificationsService } from '../socle/notifications/notifications.service.js';
import { NumerotationService } from '../socle/numerotation/numerotation.service.js';
import { jour } from '../socle/jour.js';
import { estEnValidationSimple } from '../socle/validation-simple.js';
import type {
  BilanPassation,
  CreationPassation,
  MandatComptable,
  NatureReserve,
  Passation,
  PersonnePassation,
  PvPassation,
  ReservePassation,
  SignaturePassation,
} from './passation.types.js';
import { lireLogoEntite, logoEnDataUrl } from '../socle/documents/logo-organisation.js';
import { rendrePvPassation } from './pv-passation.js';

export const PERMISSION_GERER_PASSATION = 'passation:gerer';
export const PERMISSION_VALIDER_PASSATION = 'passation:valider';

const NATURES: readonly NatureReserve[] = [
  'MANQUANT',
  'DETERIORE',
  'NON_INSCRIT',
  'DOCUMENT_MANQUANT',
  'AUTRE',
];
export const LIBELLES_NATURES: Record<NatureReserve, string> = {
  MANQUANT: 'Bien manquant',
  DETERIORE: 'Bien détérioré',
  NON_INSCRIT: 'Bien présent mais non inscrit',
  DOCUMENT_MANQUANT: 'Document ou registre manquant',
  AUTRE: 'Autre réserve',
};
const LIBELLES_DECISIONS: Record<string, string> = {
  DECLARER_MANQUANT: 'Déclaré manquant',
  ECART_JUSTIFIE: 'Écart justifié',
  RETROUVE: 'Retrouvé',
  BIEN_SORTI_RETROUVE: 'Bien sorti retrouvé',
  DEJA_REGULARISE: 'Déjà régularisé',
};

const DATE_ISO = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const jj = (d: Date | string | null): string => {
  if (!d) return '—';
  const [a, m, j] = jour(d).split('-');
  return `${j}/${m}/${a}`;
};
const horodatage = (d: Date): string =>
  d.toLocaleString('fr-FR', { timeZone: 'Africa/Abidjan', dateStyle: 'short', timeStyle: 'short' });
const montant = (n: number): string => `${Math.round(n).toLocaleString('fr-FR')} F CFA`;
const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
const dateSql = (d: Date | string): string => jour(d);

function texteFacultatif(v: unknown, max: number, nom: string): string | null {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string') throw new ErreurMetier('REQUETE_INVALIDE', `${nom} : texte attendu.`);
  const t = v.trim();
  if (t.length > max) throw new ErreurMetier('REQUETE_INVALIDE', `${nom} : ${max} caractères au plus.`);
  return t || null;
}
function texteObligatoire(v: unknown, min: number, max: number, nom: string): string {
  const t = texteFacultatif(v, max, nom);
  if (!t || t.length < min) {
    throw new ErreurMetier('REQUETE_INVALIDE', `${nom} : ${min} caractères au moins.`);
  }
  return t;
}
function dateValide(v: unknown, nom: string): string {
  if (typeof v !== 'string' || !DATE_ISO.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) {
    throw new ErreurMetier('REQUETE_INVALIDE', `${nom} : date attendue (AAAA-MM-JJ).`);
  }
  return v;
}
function idValide(v: unknown, nom: string): string {
  if (typeof v !== 'string' || !UUID.test(v)) throw new ErreurMetier('REQUETE_INVALIDE', `${nom} invalide.`);
  return v;
}

interface LignePassation {
  id: string;
  entite_id: string;
  numero: string;
  statut: Passation['statut'];
  date_passation: Date;
  sortant_id: string;
  entrant_agent_id: string;
  acte_nomination_entrant: string | null;
  campagne_id: string;
  observations: string | null;
  bilan: BilanPassation | null;
  bilan_etabli_le: Date | null;
  signature_sortant_le: Date | null;
  signature_sortant_mode: 'COMPTE' | 'PAPIER' | null;
  signature_sortant_par: string | null;
  signature_entrant_le: Date | null;
  signature_entrant_mode: 'COMPTE' | 'PAPIER' | null;
  signature_entrant_par: string | null;
  reference_papier: string | null;
  approuve_le: Date | null;
  approuve_par: string | null;
  pv_html: string | null;
  pv_empreinte: string | null;
  motif_annulation: string | null;
  cree_le: Date;
  cree_par: string;
  version: number;
  // Jointures
  sortant_agent_id: string;
  sortant_depuis: Date;
  sortant_acte: string | null;
  campagne_code: string;
  campagne_libelle: string;
  campagne_statut: string;
  campagne_debut: Date;
  campagne_fin: Date;
}

const SELECT_PASSATION = `
  SELECT p.*, m.agent_id AS sortant_agent_id, m.date_prise_fonction AS sortant_depuis,
         m.acte_nomination AS sortant_acte, c.code AS campagne_code, c.libelle AS campagne_libelle,
         c.statut AS campagne_statut, c.date_debut AS campagne_debut, c.date_fin AS campagne_fin
  FROM inventaire.passation_service p
  JOIN inventaire.comptable_matieres m ON m.id = p.sortant_id
  JOIN inventaire.campagne c ON c.id = p.campagne_id`;

/**
 * Passation de service entre comptables-matières (EF-PUB-02, RG-CMAT-03, matrice n° 40).
 *
 * Parcours : préparation (création de l'inventaire contradictoire) → inventaire clôturé → bilan
 * → réserves → signatures du sortant et de l'entrant (compte SIGP ou PV papier) → approbation par
 * une autorité distincte des deux comptables. L'approbation fige le PV (empreinte SHA-256) et fait
 * passer la charge des biens au comptable entrant, à la date de la passation.
 */
@Injectable()
export class PassationsService {
  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  // —— Comptable-matières en poste ——

  async listerMandats(entiteId: string): Promise<MandatComptable[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{
        id: string;
        agent_id: string;
        date_prise_fonction: Date;
        date_cessation: Date | null;
        acte_nomination: string | null;
        origine: MandatComptable['origine'];
        passation_id: string | null;
        motif_cessation: string | null;
      }>(
        `SELECT id, agent_id, date_prise_fonction, date_cessation, acte_nomination, origine, passation_id,
                motif_cessation
         FROM inventaire.comptable_matieres WHERE entite_id = $1
         ORDER BY date_prise_fonction DESC, cree_le DESC`,
        [entiteId],
      );
      const personnes = await this.personnes(
        client,
        r.rows.map((l) => l.agent_id),
      );
      return r.rows.map((l) => ({
        id: l.id,
        agent: personnes.get(l.agent_id)!,
        datePriseFonction: dateSql(l.date_prise_fonction),
        dateCessation: l.date_cessation ? dateSql(l.date_cessation) : null,
        acteNomination: l.acte_nomination,
        origine: l.origine,
        passationId: l.passation_id,
        motifCessation: l.motif_cessation,
        enPoste: l.date_cessation === null,
      }));
    });
  }

  /**
   * Première désignation (ou désignation après une cessation sans successeur). Quand un
   * comptable est en poste, la relève passe obligatoirement par une passation de service.
   */
  async installer(
    acteur: Acteur,
    entiteId: string,
    corps: Record<string, unknown>,
    contexte: ContexteTrace,
  ): Promise<MandatComptable[]> {
    const agentId = idValide(corps['agentId'], 'agentId');
    const date = dateValide(corps['datePriseFonction'], 'Date de prise de fonction');
    const acte = texteFacultatif(corps['acteNomination'], 200, 'Acte de nomination');
    await this.base.avecEntites([entiteId], async (client) => {
      await this.verrouiller(client, entiteId);
      const enPoste = await this.mandatEnPoste(client, entiteId);
      if (enPoste) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Un comptable-matières est déjà en poste : sa relève se fait par une passation de service.',
          { regle: 'RG-CMAT-03' },
        );
      }
      const derniere = await client.query<{ fin: Date | null }>(
        `SELECT max(date_cessation) AS fin FROM inventaire.comptable_matieres WHERE entite_id = $1`,
        [entiteId],
      );
      const fin = derniere.rows[0]?.fin;
      if (fin && dateSql(fin) > date) {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          `La prise de fonction ne peut pas précéder la cessation du comptable précédent (${jj(fin)}).`,
        );
      }
      await this.agentActif(client, entiteId, agentId, 'Le comptable désigné');
      const id = randomUUID();
      await client.query(
        `INSERT INTO inventaire.comptable_matieres
           (id, entite_id, agent_id, date_prise_fonction, acte_nomination, origine, cree_par)
         VALUES ($1, $2, $3, $4::date, $5, 'INSTALLATION', $6)`,
        [id, entiteId, agentId, date, acte, acteur.utilisateurId],
      );
      await this.journal.insererCreation(
        client,
        entiteId,
        acteur.utilisateurId,
        'comptable_matieres',
        id,
        { agentId, datePriseFonction: date, acteNomination: acte, origine: 'INSTALLATION' },
        contexte,
      );
    });
    return this.listerMandats(entiteId);
  }

  /** Cessation sans successeur immédiat (décès, suspension, absence prolongée). */
  async cesser(
    acteur: Acteur,
    entiteId: string,
    mandatId: string,
    corps: Record<string, unknown>,
    contexte: ContexteTrace,
  ): Promise<MandatComptable[]> {
    idValide(mandatId, 'Mandat');
    const date = dateValide(corps['dateCessation'], 'Date de cessation');
    const motif = texteObligatoire(corps['motif'], 3, 300, 'Motif de la cessation');
    await this.base.avecEntites([entiteId], async (client) => {
      await this.verrouiller(client, entiteId);
      const mandat = await this.mandatEnPoste(client, entiteId);
      if (!mandat || mandat.id !== mandatId) {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Ce comptable-matières n’est plus en poste.');
      }
      if (await this.passationEnCours(client, entiteId)) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Une passation de service est en cours : terminez-la ou annulez-la d’abord.',
        );
      }
      if (date < dateSql(mandat.date_prise_fonction)) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'La cessation ne peut pas précéder la prise de fonction.');
      }
      await client.query(
        `UPDATE inventaire.comptable_matieres
         SET date_cessation = $3::date, motif_cessation = $4, modifie_le = now(), modifie_par = $5
         WHERE id = $1 AND entite_id = $2 AND date_cessation IS NULL`,
        [mandatId, entiteId, date, motif, acteur.utilisateurId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        acteur.utilisateurId,
        'comptable_matieres',
        mandatId,
        { dateCessation: null },
        { dateCessation: date },
        contexte,
        motif,
      );
    });
    return this.listerMandats(entiteId);
  }

  // —— Passations ——

  async lister(acteur: Acteur, entiteId: string): Promise<Passation[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<LignePassation>(
        `${SELECT_PASSATION} WHERE p.entite_id = $1 ORDER BY p.cree_le DESC LIMIT 100`,
        [entiteId],
      );
      const vues: Passation[] = [];
      for (const ligne of r.rows) vues.push(await this.versVue(client, acteur, ligne));
      return vues;
    });
  }

  /**
   * Lecture d'une passation : droit passation:lire, ou être l'un des deux comptables (qui doit
   * voir ce qu'il signe sans avoir d'autre droit). Sinon, la passation est réputée introuvable.
   */
  async lireAutorise(acteur: Acteur, entiteId: string, id: string): Promise<Passation> {
    return this.base.avecEntites([entiteId], async (client) => {
      const p = await this.ligne(client, entiteId, id);
      if (!aLaPermission(acteur, 'passation:lire', entiteId) && !this.qualiteDe(acteur, p)) {
        throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Passation de service introuvable.');
      }
      return this.versVue(client, acteur, p);
    });
  }

  /** Passations où la personne connectée est le comptable sortant ou entrant. */
  async listerMiennes(acteur: Acteur, entiteId: string): Promise<Passation[]> {
    if (!acteur.agentId) return [];
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<LignePassation>(
        `${SELECT_PASSATION} WHERE p.entite_id = $1 AND (m.agent_id = $2 OR p.entrant_agent_id = $2)
         ORDER BY p.cree_le DESC LIMIT 20`,
        [entiteId, acteur.agentId],
      );
      const vues: Passation[] = [];
      for (const ligne of r.rows) vues.push(await this.versVue(client, acteur, ligne));
      return vues;
    });
  }

  async creer(
    acteur: Acteur,
    entiteId: string,
    corps: Record<string, unknown>,
    contexte: ContexteTrace,
  ): Promise<Passation> {
    const demande: CreationPassation = {
      entrantAgentId: idValide(corps['entrantAgentId'], 'Comptable entrant'),
      datePassation: dateValide(corps['datePassation'], 'Date de la passation'),
      acteNominationEntrant: texteFacultatif(corps['acteNominationEntrant'], 200, 'Acte de nomination'),
      presidentAgentId:
        corps['presidentAgentId'] === undefined ||
        corps['presidentAgentId'] === null ||
        corps['presidentAgentId'] === ''
          ? null
          : idValide(corps['presidentAgentId'], 'Président de la commission'),
      observations: texteFacultatif(corps['observations'], 2000, 'Observations'),
    };
    return this.base.avecEntites([entiteId], async (client) => {
      await this.verrouiller(client, entiteId);
      const sortant = await this.mandatEnPoste(client, entiteId);
      if (!sortant) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Aucun comptable-matières n’est en poste : désignez d’abord le comptable actuel.',
          { regle: 'RG-CMAT-03' },
        );
      }
      if (await this.passationEnCours(client, entiteId)) {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Une passation de service est déjà en cours.');
      }
      if (demande.entrantAgentId === sortant.agent_id) {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          'Le comptable entrant doit être une autre personne que le sortant.',
        );
      }
      if (
        demande.presidentAgentId &&
        (demande.presidentAgentId === sortant.agent_id || demande.presidentAgentId === demande.entrantAgentId)
      ) {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          'Le président de la commission doit être une autre personne que les deux comptables.',
        );
      }
      if (demande.datePassation < dateSql(sortant.date_prise_fonction)) {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          `La passation ne peut pas précéder la prise de fonction du comptable sortant (${jj(sortant.date_prise_fonction)}).`,
        );
      }
      await this.agentActif(client, entiteId, demande.entrantAgentId, 'Le comptable entrant');
      if (demande.presidentAgentId) {
        await this.agentActif(client, entiteId, demande.presidentAgentId, 'Le président de la commission');
      }

      const annee = demande.datePassation.slice(0, 4);
      const entite = await client.query<{ code: string }>(
        `SELECT code FROM referentiel.entite WHERE id = $1`,
        [entiteId],
      );
      const sequence = await this.numeros.prochain(client, entiteId, 'PAS', annee);
      const numero = `PAS-${entite.rows[0]!.code}-${annee}-${sequence.padStart(4, '0')}`;

      // Inventaire contradictoire : une campagne dédiée, mouvements bloqués pendant le comptage.
      const campagneId = randomUUID();
      const aujourdHui = dateSql(new Date());
      const fin = demande.datePassation > aujourdHui ? demande.datePassation : aujourdHui;
      await client.query(
        `INSERT INTO inventaire.campagne
           (id, entite_id, code, libelle, type_campagne, date_reference, date_debut, date_fin,
            mode_comptage, mode_mouvements, statut, responsable_id, initie_par, cree_par, version)
         VALUES ($1, $2, $3, $4, 'CONTRADICTOIRE_PASSATION', $5::date, $5::date, $6::date,
                 'SIMPLE', 'BLOQUER', 'PREPARATION', $7, $7, $7, 1)`,
        [
          campagneId,
          entiteId,
          numero,
          `Inventaire contradictoire de passation ${numero}`,
          aujourdHui,
          fin,
          acteur.utilisateurId,
        ],
      );
      const membres: [string, string][] = [
        ...(demande.presidentAgentId
          ? ([[demande.presidentAgentId, 'PRESIDENT']] as [string, string][])
          : []),
        [sortant.agent_id, 'OBSERVATEUR'],
        [demande.entrantAgentId, 'OBSERVATEUR'],
      ];
      for (const [agentId, role] of membres) {
        await client.query(
          `INSERT INTO inventaire.membre_commission (id, entite_id, campagne_id, agent_id, role, cree_par, version)
           VALUES ($1, $2, $3, $4, $5, $6, 1) ON CONFLICT (campagne_id, agent_id) DO NOTHING`,
          [randomUUID(), entiteId, campagneId, agentId, role, acteur.utilisateurId],
        );
      }

      const id = randomUUID();
      await client.query(
        `INSERT INTO inventaire.passation_service
           (id, entite_id, numero, sortant_id, entrant_agent_id, acte_nomination_entrant, date_passation,
            campagne_id, observations, cree_par)
         VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8, $9, $10)`,
        [
          id,
          entiteId,
          numero,
          sortant.id,
          demande.entrantAgentId,
          demande.acteNominationEntrant,
          demande.datePassation,
          campagneId,
          demande.observations,
          acteur.utilisateurId,
        ],
      );
      await this.journal.insererCreation(
        client,
        entiteId,
        acteur.utilisateurId,
        'passation_service',
        id,
        { numero, ...demande, sortantMandatId: sortant.id, campagneId },
        contexte,
      );
      await this.prevenir(
        client,
        acteur,
        entiteId,
        id,
        PERMISSION_VALIDER_PASSATION,
        'PASSATION_PREPAREE',
        'Passation de service préparée',
        `${acteur.nomComplet} a préparé la passation ${numero}, au ${jj(demande.datePassation)}. L’inventaire contradictoire ${numero} est à organiser.`,
      );
      return this.versVue(client, acteur, await this.ligne(client, entiteId, id));
    });
  }

  /** L'inventaire contradictoire est clôturé : le bilan est figé et le PV peut être signé. */
  async etablirBilan(
    acteur: Acteur,
    entiteId: string,
    id: string,
    versionAttendue: number,
    contexte: ContexteTrace,
  ): Promise<Passation> {
    return this.base.avecEntites([entiteId], async (client) => {
      const p = await this.ligne(client, entiteId, id, true);
      this.verifierVersion(p, versionAttendue);
      if (p.statut !== 'INVENTAIRE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Le bilan de cette passation est déjà établi.');
      }
      if (p.campagne_statut !== 'CLOTUREE') {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          `L’inventaire contradictoire ${p.campagne_code} n’est pas encore clôturé : terminez le comptage, traitez les écarts et validez la campagne.`,
          { complements: { statutCampagne: p.campagne_statut } },
        );
      }
      const bilan = await this.calculerBilan(client, entiteId, p.campagne_id);
      await client.query(
        `UPDATE inventaire.passation_service
         SET statut = 'A_SIGNER', bilan = $3::jsonb, bilan_etabli_le = now(), bilan_etabli_par = $4,
             modifie_le = now(), modifie_par = $4, version = version + 1
         WHERE id = $1 AND entite_id = $2`,
        [id, entiteId, JSON.stringify(bilan), acteur.utilisateurId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        acteur.utilisateurId,
        'passation_service',
        id,
        { statut: 'INVENTAIRE' },
        { statut: 'A_SIGNER', bilan: { ...bilan, listeManquants: bilan.listeManquants.length } },
        contexte,
        'Bilan de l’inventaire contradictoire',
      );
      await this.prevenirComptables(client, acteur, p);
      return this.versVue(client, acteur, await this.ligne(client, entiteId, id));
    });
  }

  async ajouterReserve(
    acteur: Acteur,
    entiteId: string,
    id: string,
    corps: Record<string, unknown>,
    contexte: ContexteTrace,
  ): Promise<Passation> {
    const formuleePar = corps['formuleePar'];
    if (formuleePar !== 'ENTRANT' && formuleePar !== 'SORTANT') {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Réserve formulée par ENTRANT ou SORTANT.');
    }
    const nature = corps['nature'];
    if (typeof nature !== 'string' || !NATURES.includes(nature as NatureReserve)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Nature de réserve inconnue.');
    }
    const description = texteObligatoire(corps['description'], 3, 1000, 'Description de la réserve');
    const bienId =
      corps['bienId'] === undefined || corps['bienId'] === null || corps['bienId'] === ''
        ? null
        : idValide(corps['bienId'], 'Bien');
    return this.base.avecEntites([entiteId], async (client) => {
      const p = await this.ligne(client, entiteId, id, true);
      this.reservesModifiables(p);
      if (bienId) {
        const bien = await client.query(`SELECT 1 FROM patrimoine.bien WHERE id = $1 AND entite_id = $2`, [
          bienId,
          entiteId,
        ]);
        if (!bien.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable.');
      }
      const reserveId = randomUUID();
      await client.query(
        `INSERT INTO inventaire.reserve_passation
           (id, entite_id, passation_id, formulee_par, nature, bien_id, description, cree_par)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [reserveId, entiteId, id, formuleePar, nature, bienId, description, acteur.utilisateurId],
      );
      await this.toucher(client, entiteId, id, acteur.utilisateurId);
      await this.journal.insererCreation(
        client,
        entiteId,
        acteur.utilisateurId,
        'reserve_passation',
        reserveId,
        { passationId: id, formuleePar, nature, bienId, description },
        contexte,
      );
      return this.versVue(client, acteur, await this.ligne(client, entiteId, id));
    });
  }

  async retirerReserve(
    acteur: Acteur,
    entiteId: string,
    id: string,
    reserveId: string,
    contexte: ContexteTrace,
  ): Promise<Passation> {
    idValide(reserveId, 'Réserve');
    return this.base.avecEntites([entiteId], async (client) => {
      const p = await this.ligne(client, entiteId, id, true);
      this.reservesModifiables(p);
      const supprimee = await client.query<{ description: string }>(
        `DELETE FROM inventaire.reserve_passation WHERE id = $1 AND passation_id = $2 AND entite_id = $3
         RETURNING description`,
        [reserveId, id, entiteId],
      );
      if (!supprimee.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Réserve introuvable.');
      await this.toucher(client, entiteId, id, acteur.utilisateurId);
      await this.journal.insererModification(
        client,
        entiteId,
        acteur.utilisateurId,
        'reserve_passation',
        reserveId,
        { description: supprimee.rows[0].description },
        null,
        contexte,
        'Réserve retirée avant signature',
      );
      return this.versVue(client, acteur, await this.ligne(client, entiteId, id));
    });
  }

  /** Signature avec son propre compte : la personne connectée doit être le sortant ou l'entrant. */
  async signer(acteur: Acteur, entiteId: string, id: string, contexte: ContexteTrace): Promise<Passation> {
    return this.base.avecEntites([entiteId], async (client) => {
      const p = await this.ligne(client, entiteId, id, true);
      const qualite = this.qualiteDe(acteur, p);
      if (!qualite) {
        throw new ErreurMetier(
          'ACCES_REFUSE',
          'Seuls le comptable sortant et le comptable entrant signent le procès-verbal.',
        );
      }
      await this.enregistrerSignature(client, acteur, p, qualite, 'COMPTE', null, contexte);
      return this.versVue(client, acteur, await this.ligne(client, entiteId, id));
    });
  }

  /**
   * PV signé sur papier par une personne sans compte : constaté par un tiers (jamais par la
   * personne elle-même), avec la référence d'archivage de l'original.
   */
  async signerPapier(
    acteur: Acteur,
    entiteId: string,
    id: string,
    corps: Record<string, unknown>,
    contexte: ContexteTrace,
  ): Promise<Passation> {
    const qualite = corps['qualite'];
    if (qualite !== 'SORTANT' && qualite !== 'ENTRANT') {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Qualité du signataire : SORTANT ou ENTRANT.');
    }
    const reference = texteObligatoire(corps['reference'], 3, 200, 'Référence d’archivage du PV papier');
    return this.base.avecEntites([entiteId], async (client) => {
      const p = await this.ligne(client, entiteId, id, true);
      if (this.qualiteDe(acteur, p)) {
        throw new ErreurMetier(
          'SEPARATION_DES_TACHES',
          'Un comptable ne constate pas une signature papier : signez avec votre compte, ou faites constater par un tiers.',
        );
      }
      await this.enregistrerSignature(client, acteur, p, qualite, 'PAPIER', reference, contexte);
      return this.versVue(client, acteur, await this.ligne(client, entiteId, id));
    });
  }

  /**
   * Approbation par l'autorité : fige le PV, termine le mandat du sortant et ouvre celui de
   * l'entrant à la date de la passation.
   */
  async approuver(
    acteur: Acteur,
    entiteId: string,
    id: string,
    versionAttendue: number,
    contexte: ContexteTrace,
  ): Promise<Passation> {
    return this.base.avecEntites([entiteId], async (client) => {
      await this.verrouiller(client, entiteId);
      const p = await this.ligne(client, entiteId, id, true);
      this.verifierVersion(p, versionAttendue);
      const refus = await this.raisonApprobationImpossible(client, acteur, p);
      if (refus) throw new ErreurMetier(refus.code, refus.message, { regle: 'RG-DRT-01' });
      const sortant = await this.mandatEnPoste(client, entiteId);
      if (!sortant || sortant.id !== p.sortant_id) {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Le comptable sortant n’est plus en poste.');
      }

      const maintenant = new Date();
      const date = dateSql(p.date_passation);
      await client.query(
        `UPDATE inventaire.comptable_matieres
         SET date_cessation = $3::date, motif_cessation = $4, modifie_le = now(), modifie_par = $5
         WHERE id = $1 AND entite_id = $2 AND date_cessation IS NULL`,
        [p.sortant_id, entiteId, date, `Passation de service ${p.numero}`, acteur.utilisateurId],
      );
      const mandatEntrant = randomUUID();
      await client.query(
        `INSERT INTO inventaire.comptable_matieres
           (id, entite_id, agent_id, date_prise_fonction, acte_nomination, origine, passation_id, cree_par)
         VALUES ($1, $2, $3, $4::date, $5, 'PASSATION', $6, $7)`,
        [
          mandatEntrant,
          entiteId,
          p.entrant_agent_id,
          date,
          p.acte_nomination_entrant,
          id,
          acteur.utilisateurId,
        ],
      );

      const approbation = `Approuvé par ${acteur.nomComplet} le ${horodatage(maintenant)}`;
      const { html, empreinte } = rendrePvPassation(
        await this.donneesPv(client, entiteId, p, approbation),
        maintenant,
        logoEnDataUrl(await lireLogoEntite(client, entiteId)),
      );
      const documentId = randomUUID();
      const typePv = await client.query<{ id: string }>(
        `SELECT id FROM referentiel.valeur_referentiel
         WHERE type_referentiel = 'TYPE_DOCUMENT' AND code = 'PV' AND entite_id IS NULL LIMIT 1`,
      );
      await client.query(
        `INSERT INTO document.document
           (id, entite_id, titre, type_document_id, origine, objet_type, objet_id, confidentialite, cree_par,
            version, verrouille)
         VALUES ($1, $2, $3, $4, 'GENERE', 'passation_service', $5, 'INTERNE', $6, 1, true)`,
        [
          documentId,
          entiteId,
          `PV de passation de service ${p.numero}`,
          typePv.rows[0]?.id ?? null,
          id,
          acteur.utilisateurId,
        ],
      );
      await client.query(
        `UPDATE inventaire.passation_service
         SET statut = 'APPROUVEE', approuve_le = $3, approuve_par = $4, pv_html = $5, pv_empreinte = $6,
             pv_document_id = $7, modifie_le = now(), modifie_par = $4, version = version + 1
         WHERE id = $1 AND entite_id = $2`,
        [id, entiteId, maintenant, acteur.utilisateurId, html, empreinte, documentId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        acteur.utilisateurId,
        'passation_service',
        id,
        { statut: 'A_SIGNER', comptableEnPoste: p.sortant_id },
        { statut: 'APPROUVEE', comptableEnPoste: mandatEntrant, pvEmpreinte: empreinte },
        contexte,
        `Passation approuvée : charge des biens transférée au ${jj(date)}`,
      );
      await this.prevenir(
        client,
        acteur,
        entiteId,
        id,
        'passation:lire',
        'PASSATION_APPROUVEE',
        'Passation de service approuvée',
        `La passation ${p.numero} est approuvée : le nouveau comptable-matières est en poste depuis le ${jj(date)}.`,
      );
      return this.versVue(client, acteur, await this.ligne(client, entiteId, id));
    });
  }

  async annuler(
    acteur: Acteur,
    entiteId: string,
    id: string,
    corps: Record<string, unknown>,
    contexte: ContexteTrace,
  ): Promise<Passation> {
    const motif = texteObligatoire(corps['motif'], 3, 300, 'Motif de l’annulation');
    return this.base.avecEntites([entiteId], async (client) => {
      const p = await this.ligne(client, entiteId, id, true);
      if (p.statut !== 'INVENTAIRE' && p.statut !== 'A_SIGNER') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Cette passation est déjà terminée.');
      }
      await client.query(
        `UPDATE inventaire.passation_service
         SET statut = 'ANNULEE', motif_annulation = $3, modifie_le = now(), modifie_par = $4, version = version + 1
         WHERE id = $1 AND entite_id = $2`,
        [id, entiteId, motif, acteur.utilisateurId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        acteur.utilisateurId,
        'passation_service',
        id,
        { statut: p.statut },
        { statut: 'ANNULEE' },
        contexte,
        motif,
      );
      return this.versVue(client, acteur, await this.ligne(client, entiteId, id));
    });
  }

  /** PV : projet recalculé tant que la passation n'est pas approuvée, puis version figée. */
  async pv(entiteId: string, id: string): Promise<PvPassation> {
    return this.base.avecEntites([entiteId], async (client) => {
      const p = await this.ligne(client, entiteId, id);
      const titre = `PV de passation de service ${p.numero}`;
      if (p.statut === 'APPROUVEE' && p.pv_html && p.pv_empreinte) {
        return { titre, html: p.pv_html, empreinte: p.pv_empreinte, definitif: true };
      }
      const { html, empreinte } = rendrePvPassation(
        await this.donneesPv(client, entiteId, p, null),
        new Date(),
        logoEnDataUrl(await lireLogoEntite(client, entiteId)),
      );
      return { titre, html, empreinte, definitif: false };
    });
  }

  // —— Outils ——

  private async verrouiller(client: PoolClient, entiteId: string): Promise<void> {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('passation:' || $1))`, [entiteId]);
  }

  private async mandatEnPoste(
    client: PoolClient,
    entiteId: string,
  ): Promise<{ id: string; agent_id: string; date_prise_fonction: Date } | null> {
    const r = await client.query<{ id: string; agent_id: string; date_prise_fonction: Date }>(
      `SELECT id, agent_id, date_prise_fonction FROM inventaire.comptable_matieres
       WHERE entite_id = $1 AND date_cessation IS NULL FOR UPDATE`,
      [entiteId],
    );
    return r.rows[0] ?? null;
  }

  private async passationEnCours(client: PoolClient, entiteId: string): Promise<boolean> {
    const r = await client.query(
      `SELECT 1 FROM inventaire.passation_service WHERE entite_id = $1 AND statut IN ('INVENTAIRE', 'A_SIGNER')`,
      [entiteId],
    );
    return r.rows.length > 0;
  }

  private async agentActif(
    client: PoolClient,
    entiteId: string,
    agentId: string,
    nom: string,
  ): Promise<void> {
    const r = await client.query(
      `SELECT 1 FROM referentiel.agent WHERE id = $1 AND entite_id = $2 AND statut = 'ACTIF'`,
      [agentId, entiteId],
    );
    if (!r.rows[0]) {
      throw new ErreurMetier('REQUETE_INVALIDE', `${nom} doit être un agent actif de l’organisation.`);
    }
  }

  private async ligne(
    client: PoolClient,
    entiteId: string,
    id: string,
    verrou = false,
  ): Promise<LignePassation> {
    idValide(id, 'Passation');
    if (verrou) {
      await client.query(
        `SELECT 1 FROM inventaire.passation_service WHERE id = $1 AND entite_id = $2 FOR UPDATE`,
        [id, entiteId],
      );
    }
    const r = await client.query<LignePassation>(`${SELECT_PASSATION} WHERE p.id = $1 AND p.entite_id = $2`, [
      id,
      entiteId,
    ]);
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Passation de service introuvable.');
    return r.rows[0];
  }

  private verifierVersion(p: LignePassation, versionAttendue: number): void {
    if (Number(p.version) !== versionAttendue) {
      throw new ErreurMetier('VERSION_PERIMEE', 'La passation a changé entre-temps : rechargez la page.');
    }
  }

  private reservesModifiables(p: LignePassation): void {
    if (p.statut !== 'A_SIGNER') {
      throw new ErreurMetier(
        'TRANSITION_INTERDITE',
        p.statut === 'INVENTAIRE'
          ? 'Les réserves se formulent une fois le bilan de l’inventaire établi.'
          : 'Cette passation est terminée.',
      );
    }
    if (p.signature_sortant_le || p.signature_entrant_le) {
      throw new ErreurMetier(
        'TRANSITION_INTERDITE',
        'Le procès-verbal est déjà signé : les réserves ne peuvent plus changer.',
      );
    }
  }

  private async toucher(
    client: PoolClient,
    entiteId: string,
    id: string,
    utilisateurId: string,
  ): Promise<void> {
    await client.query(
      `UPDATE inventaire.passation_service SET modifie_le = now(), modifie_par = $3, version = version + 1
       WHERE id = $1 AND entite_id = $2`,
      [id, entiteId, utilisateurId],
    );
  }

  private qualiteDe(acteur: Acteur, p: LignePassation): 'SORTANT' | 'ENTRANT' | null {
    if (acteur.agentId === p.sortant_agent_id) return 'SORTANT';
    if (acteur.agentId === p.entrant_agent_id) return 'ENTRANT';
    return null;
  }

  private async enregistrerSignature(
    client: PoolClient,
    acteur: Acteur,
    p: LignePassation,
    qualite: 'SORTANT' | 'ENTRANT',
    mode: 'COMPTE' | 'PAPIER',
    reference: string | null,
    contexte: ContexteTrace,
  ): Promise<void> {
    if (p.statut !== 'A_SIGNER') {
      throw new ErreurMetier(
        'TRANSITION_INTERDITE',
        p.statut === 'INVENTAIRE'
          ? 'Le procès-verbal se signe une fois le bilan de l’inventaire établi.'
          : 'Cette passation est terminée.',
      );
    }
    const deja = qualite === 'SORTANT' ? p.signature_sortant_le : p.signature_entrant_le;
    if (deja) {
      throw new ErreurMetier(
        'TRANSITION_INTERDITE',
        `Le comptable ${qualite === 'SORTANT' ? 'sortant' : 'entrant'} a déjà signé.`,
      );
    }
    const prefixe = qualite === 'SORTANT' ? 'signature_sortant' : 'signature_entrant';
    await client.query(
      `UPDATE inventaire.passation_service
       SET ${prefixe}_le = now(), ${prefixe}_mode = $3, ${prefixe}_par = $4,
           reference_papier = coalesce($5, reference_papier),
           modifie_le = now(), modifie_par = $4, version = version + 1
       WHERE id = $1 AND entite_id = $2`,
      [p.id, p.entite_id, mode, acteur.utilisateurId, reference],
    );
    await this.journal.insererModification(
      client,
      p.entite_id,
      acteur.utilisateurId,
      'passation_service',
      p.id,
      { [`${prefixe}`]: null },
      { [`${prefixe}`]: { mode, reference } },
      contexte,
      mode === 'COMPTE'
        ? `Signature du comptable ${qualite === 'SORTANT' ? 'sortant' : 'entrant'}`
        : `PV papier signé par le comptable ${qualite === 'SORTANT' ? 'sortant' : 'entrant'} (réf. ${reference})`,
    );
  }

  private async raisonApprobationImpossible(
    client: PoolClient,
    acteur: Acteur,
    p: LignePassation,
  ): Promise<{ code: string; message: string } | null> {
    if (!aLaPermission(acteur, PERMISSION_VALIDER_PASSATION, p.entite_id)) {
      return {
        code: 'ACCES_REFUSE',
        message: 'Approbation réservée à l’autorité (droit « passation:valider »).',
      };
    }
    if (p.statut !== 'A_SIGNER') {
      return {
        code: 'TRANSITION_INTERDITE',
        message:
          p.statut === 'INVENTAIRE'
            ? 'Le bilan de l’inventaire n’est pas encore établi.'
            : 'Cette passation est terminée.',
      };
    }
    if (!p.signature_sortant_le || !p.signature_entrant_le) {
      return {
        code: 'TRANSITION_INTERDITE',
        message: 'Les deux comptables doivent d’abord signer le procès-verbal.',
      };
    }
    if (this.qualiteDe(acteur, p)) {
      return {
        code: 'SEPARATION_DES_TACHES',
        message: 'Un comptable ne peut pas approuver sa propre passation.',
      };
    }
    if (
      acteur.utilisateurId === p.signature_sortant_par ||
      acteur.utilisateurId === p.signature_entrant_par
    ) {
      return {
        code: 'SEPARATION_DES_TACHES',
        message: 'Vous avez constaté une signature papier : une autre personne doit approuver.',
      };
    }
    if (acteur.utilisateurId === p.cree_par && !(await estEnValidationSimple(client, p.entite_id))) {
      return {
        code: 'SEPARATION_DES_TACHES',
        message: 'La personne qui a préparé la passation ne peut pas l’approuver.',
      };
    }
    return null;
  }

  private async calculerBilan(
    client: PoolClient,
    entiteId: string,
    campagneId: string,
  ): Promise<BilanPassation> {
    const theorique = await client.query<{ n: string; valeur: string }>(
      `SELECT count(*)::text AS n, coalesce(sum(valeur_brute), 0)::text AS valeur
       FROM inventaire.instantane_theorique WHERE campagne_id = $1 AND entite_id = $2`,
      [campagneId, entiteId],
    );
    const resultats = await client.query<{ resultat: string; n: string }>(
      `SELECT resultat, count(*)::text AS n FROM inventaire.resultat_rapprochement
       WHERE campagne_id = $1 AND entite_id = $2 GROUP BY resultat`,
      [campagneId, entiteId],
    );
    const par = new Map(resultats.rows.map((r) => [r.resultat, Number(r.n)]));
    const manquants = await client.query<{
      bien_id: string;
      code: string;
      libelle: string;
      valeur: string;
      decision: string | null;
    }>(
      `SELECT r.bien_id, coalesce(i.code_bien, b.code_bien) AS code, coalesce(i.libelle, b.libelle) AS libelle,
              coalesce(i.valeur_brute, 0)::text AS valeur,
              (SELECT e.decision FROM inventaire.ecart_inventaire e
               WHERE e.campagne_id = r.campagne_id AND e.bien_id = r.bien_id AND e.type_ecart = 'MANQUANT'
               ORDER BY e.cree_le DESC LIMIT 1) AS decision
       FROM inventaire.resultat_rapprochement r
       LEFT JOIN inventaire.instantane_theorique i ON i.campagne_id = r.campagne_id AND i.bien_id = r.bien_id
       LEFT JOIN patrimoine.bien b ON b.id = r.bien_id
       WHERE r.campagne_id = $1 AND r.entite_id = $2 AND r.resultat = 'MANQUANT' AND r.bien_id IS NOT NULL
       ORDER BY 2
       LIMIT 1000`,
      [campagneId, entiteId],
    );
    const horsInventaire = await client.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM patrimoine.bien b
       WHERE b.entite_id = $1 AND b.statut NOT IN ('SORTI', 'REFORME')
         AND NOT EXISTS (SELECT 1 FROM inventaire.instantane_theorique i
                         WHERE i.campagne_id = $2 AND i.bien_id = b.id)`,
      [entiteId, campagneId],
    );
    const liste = manquants.rows.map((m) => ({
      bienId: m.bien_id,
      code: m.code,
      libelle: m.libelle,
      valeur: Number(m.valeur),
      decision: m.decision,
    }));
    return {
      theoriques: Number(theorique.rows[0]?.n ?? 0),
      valeurTheorique: Number(theorique.rows[0]?.valeur ?? 0),
      conformes: par.get('CONFORME') ?? 0,
      deplaces: par.get('DEPLACE') ?? 0,
      changementsEtat: par.get('CHANGEMENT_ETAT') ?? 0,
      manquants: par.get('MANQUANT') ?? 0,
      valeurManquants: liste.reduce((s, m) => s + m.valeur, 0),
      excedentaires: par.get('EXCEDENTAIRE') ?? 0,
      doublons: par.get('DOUBLON_ETIQUETTE') ?? 0,
      nonInventories: Number(horsInventaire.rows[0]?.n ?? 0),
      listeManquants: liste,
    };
  }

  private async personnes(client: PoolClient, agentIds: string[]): Promise<Map<string, PersonnePassation>> {
    const uniques = [...new Set(agentIds)];
    if (uniques.length === 0) return new Map();
    const r = await client.query<{
      id: string;
      nom: string;
      prenoms: string;
      matricule: string;
      fonction: string | null;
    }>(`SELECT id, nom, prenoms, matricule, fonction FROM referentiel.agent WHERE id = ANY ($1::uuid[])`, [
      uniques,
    ]);
    return new Map(
      r.rows.map((a) => [
        a.id,
        { agentId: a.id, nomComplet: `${a.prenoms} ${a.nom}`, matricule: a.matricule, fonction: a.fonction },
      ]),
    );
  }

  private async nomsUtilisateurs(client: PoolClient, ids: (string | null)[]): Promise<Map<string, string>> {
    const uniques = [...new Set(ids.filter((i): i is string => !!i))];
    if (uniques.length === 0) return new Map();
    const r = await client.query<{ id: string; nom: string }>(
      `SELECT u.id, a.prenoms || ' ' || a.nom AS nom
       FROM identite.utilisateur u JOIN referentiel.agent a ON a.id = u.agent_id WHERE u.id = ANY ($1::uuid[])`,
      [uniques],
    );
    return new Map(r.rows.map((l) => [l.id, l.nom]));
  }

  private async reserves(client: PoolClient, p: LignePassation): Promise<ReservePassation[]> {
    const r = await client.query<{
      id: string;
      formulee_par: ReservePassation['formuleePar'];
      nature: NatureReserve;
      bien_id: string | null;
      code_bien: string | null;
      description: string;
      cree_le: Date;
    }>(
      `SELECT r.id, r.formulee_par, r.nature, r.bien_id, b.code_bien, r.description, r.cree_le
       FROM inventaire.reserve_passation r LEFT JOIN patrimoine.bien b ON b.id = r.bien_id
       WHERE r.passation_id = $1 AND r.entite_id = $2 ORDER BY r.cree_le`,
      [p.id, p.entite_id],
    );
    return r.rows.map((l) => ({
      id: l.id,
      formuleePar: l.formulee_par,
      nature: l.nature,
      bienId: l.bien_id,
      codeBien: l.code_bien,
      description: l.description,
      creeLe: l.cree_le.toISOString(),
    }));
  }

  private async versVue(client: PoolClient, acteur: Acteur, p: LignePassation): Promise<Passation> {
    const personnes = await this.personnes(client, [p.sortant_agent_id, p.entrant_agent_id]);
    const noms = await this.nomsUtilisateurs(client, [
      p.signature_sortant_par,
      p.signature_entrant_par,
      p.approuve_par,
      p.cree_par,
    ]);
    const signature = (
      le: Date | null,
      mode: 'COMPTE' | 'PAPIER' | null,
      par: string | null,
    ): SignaturePassation | null =>
      le && mode ? { le: le.toISOString(), mode, enregistreePar: (par && noms.get(par)) ?? '—' } : null;
    const qualite = this.qualiteDe(acteur, p);
    const dejaSigne =
      qualite === 'SORTANT' ? !!p.signature_sortant_le : qualite === 'ENTRANT' && !!p.signature_entrant_le;
    const refus = await this.raisonApprobationImpossible(client, acteur, p);
    return {
      id: p.id,
      numero: p.numero,
      statut: p.statut,
      datePassation: dateSql(p.date_passation),
      sortant: {
        ...personnes.get(p.sortant_agent_id)!,
        mandatId: p.sortant_id,
        depuis: dateSql(p.sortant_depuis),
        acteNomination: p.sortant_acte,
      },
      entrant: { ...personnes.get(p.entrant_agent_id)!, acteNomination: p.acte_nomination_entrant },
      campagne: {
        id: p.campagne_id,
        code: p.campagne_code,
        libelle: p.campagne_libelle,
        statut: p.campagne_statut,
      },
      observations: p.observations,
      bilan: p.bilan,
      bilanEtabliLe: iso(p.bilan_etabli_le),
      reserves: await this.reserves(client, p),
      signatureSortant: signature(p.signature_sortant_le, p.signature_sortant_mode, p.signature_sortant_par),
      signatureEntrant: signature(p.signature_entrant_le, p.signature_entrant_mode, p.signature_entrant_par),
      referencePapier: p.reference_papier,
      approuveLe: iso(p.approuve_le),
      approuvePar: p.approuve_par ? (noms.get(p.approuve_par) ?? '—') : null,
      pvEmpreinte: p.pv_empreinte,
      motifAnnulation: p.motif_annulation,
      creeLe: p.cree_le.toISOString(),
      creePar: noms.get(p.cree_par) ?? '—',
      version: Number(p.version),
      actions: {
        signerComme: p.statut === 'A_SIGNER' && qualite && !dejaSigne ? qualite : null,
        approuver: refus === null,
        raisonApprobationImpossible: refus?.message ?? null,
      },
    };
  }

  private async donneesPv(
    client: PoolClient,
    entiteId: string,
    p: LignePassation,
    approbation: string | null,
  ): Promise<Donnees> {
    const entite = await client.query<{
      code: string;
      raison_sociale: string;
      mentions_legales: string | null;
    }>(`SELECT code, raison_sociale, mentions_legales FROM referentiel.entite WHERE id = $1`, [entiteId]);
    const personnes = await this.personnes(client, [p.sortant_agent_id, p.entrant_agent_id]);
    const noms = await this.nomsUtilisateurs(client, [p.signature_sortant_par, p.signature_entrant_par]);
    const sortant = personnes.get(p.sortant_agent_id)!;
    const entrant = personnes.get(p.entrant_agent_id)!;
    const bilan = p.bilan;
    const reserves = await this.reserves(client, p);
    const texteSignature = (
      nom: string,
      le: Date | null,
      mode: 'COMPTE' | 'PAPIER' | null,
      par: string | null,
    ): Donnees | null => {
      if (!le || !mode) return null;
      return {
        texte:
          mode === 'COMPTE'
            ? `Signé par ${nom} le ${horodatage(le)}, avec son compte SIGP`
            : `PV papier signé par ${nom} ; signature constatée par ${(par && noms.get(par)) ?? '—'} le ${horodatage(le)} (original archivé, réf. ${p.reference_papier ?? '—'})`,
      };
    };
    return {
      projet: p.statut !== 'APPROUVEE' && !approbation,
      entite: {
        code: entite.rows[0]!.code,
        raisonSociale: entite.rows[0]!.raison_sociale,
        mentionsLegales: entite.rows[0]!.mentions_legales,
      },
      passation: { numero: p.numero, date: jj(p.date_passation) },
      sortant: {
        nomComplet: sortant.nomComplet,
        matricule: sortant.matricule,
        fonction: sortant.fonction ?? '—',
        acte: p.sortant_acte ?? '—',
        depuis: jj(p.sortant_depuis),
      },
      entrant: {
        nomComplet: entrant.nomComplet,
        matricule: entrant.matricule,
        fonction: entrant.fonction ?? '—',
        acte: p.acte_nomination_entrant ?? '—',
      },
      campagne: {
        code: p.campagne_code,
        libelle: p.campagne_libelle,
        debut: jj(p.campagne_debut),
        fin: jj(p.campagne_fin),
      },
      bilan: bilan
        ? {
            theoriques: bilan.theoriques,
            valeurTheorique: montant(bilan.valeurTheorique),
            conformes: bilan.conformes,
            deplaces: bilan.deplaces,
            changementsEtat: bilan.changementsEtat,
            manquants: bilan.manquants,
            valeurManquants: montant(bilan.valeurManquants),
            excedentaires: bilan.excedentaires,
            nonInventories: bilan.nonInventories,
          }
        : {
            theoriques: 'à établir',
            valeurTheorique: '—',
            conformes: '—',
            deplaces: '—',
            changementsEtat: '—',
            manquants: '—',
            valeurManquants: '—',
            excedentaires: '—',
            nonInventories: '—',
          },
      aManquants: (bilan?.listeManquants.length ?? 0) > 0,
      manquantsListe: (bilan?.listeManquants ?? []).map((m, i) => ({
        rang: i + 1,
        code: m.code,
        libelle: m.libelle,
        valeur: montant(m.valeur),
        decision: m.decision ? (LIBELLES_DECISIONS[m.decision] ?? m.decision) : 'Sans décision',
      })),
      reserves: reserves.map((r) => ({
        auteur: r.formuleePar === 'ENTRANT' ? 'Le comptable entrant' : 'Le comptable sortant',
        nature: LIBELLES_NATURES[r.nature],
        bien: r.codeBien,
        description: r.description,
      })),
      observations: p.observations,
      signatureSortant: texteSignature(
        sortant.nomComplet,
        p.signature_sortant_le,
        p.signature_sortant_mode,
        p.signature_sortant_par,
      ),
      signatureEntrant: texteSignature(
        entrant.nomComplet,
        p.signature_entrant_le,
        p.signature_entrant_mode,
        p.signature_entrant_par,
      ),
      approbation: approbation
        ? { texte: approbation }
        : p.approuve_le
          ? { texte: `Approuvé le ${horodatage(p.approuve_le)}` }
          : null,
    };
  }

  /** Les deux comptables sont invités à relire et signer le procès-verbal. */
  private async prevenirComptables(client: PoolClient, acteur: Acteur, p: LignePassation): Promise<void> {
    const r = await client.query<{ id: string }>(
      `SELECT id FROM identite.utilisateur WHERE agent_id = ANY ($1::uuid[]) AND statut = 'ACTIF'`,
      [[p.sortant_agent_id, p.entrant_agent_id]],
    );
    for (const { id } of r.rows) {
      if (id === acteur.utilisateurId) continue;
      await this.notifications.emettreInApp(client, {
        entiteId: p.entite_id,
        destinataireId: id,
        typeEvenement: 'SIGNATURE_ATTENDUE',
        titre: 'Procès-verbal de passation à signer',
        message: `Le bilan de l’inventaire contradictoire ${p.numero} est établi : relisez le procès-verbal, ajoutez vos réserves éventuelles, puis signez.`,
        objetType: 'passation_service',
        objetId: p.id,
        priorite: 'HAUTE',
        creePar: acteur.utilisateurId,
      });
    }
  }

  private async prevenir(
    client: PoolClient,
    acteur: Acteur,
    entiteId: string,
    passationId: string,
    permission: string,
    evenement: string,
    titre: string,
    message: string,
  ): Promise<void> {
    await this.notifications.notifierPermission(client, {
      entiteId,
      permissionCode: permission,
      exclusIds: [acteur.utilisateurId],
      typeEvenement: evenement,
      titre,
      message,
      objetType: 'passation_service',
      objetId: passationId,
      priorite: 'NORMALE',
      creePar: acteur.utilisateurId,
    });
  }
}
