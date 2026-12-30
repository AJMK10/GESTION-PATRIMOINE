import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';
import type { BienAjoute, DemandeAjoutSimple } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { analyserSecret, empreinteCle, genererSecret, memeEmpreinte } from '../socle/cles-api/format-cle.js';
import { AjoutSimpleService } from '../demarrage/ajout-simple.service.js';
import { aLaPermission, type Acteur } from '../socle/identite/acteur.js';
import { ficheTechnique, fusionnerDescription } from './fiche-technique.js';
import { NotificationsService } from '../socle/notifications/notifications.service.js';
import { NumerotationService } from '../socle/numerotation/numerotation.service.js';
import {
  calculerAlertesInventaire,
  type Changement,
  CODES_INVENTAIRE,
  detecterChangements,
  type InventaireMateriel,
  type InventairePoste,
  normaliserInventaire,
} from './inventaire-poste.js';
import {
  type AlerteCalculee,
  calculerAlertes,
  type CodeAlerte,
  CODES_SANTE,
  etatGlobal,
  LIBELLES_ALERTES,
  normaliserIdentite,
  normaliserSante,
  numeroSerieUtile,
  type SanteMachine,
} from './regles-sante.js';

/** Jeton d'installation (« sigpi_… ») et clé propre à chaque machine (« sigpa_… »). */
export const PREFIXE_JETON = 'sigpi_';
export const PREFIXE_CLE_POSTE = 'sigpa_';

/** Acteur technique des écritures faites au nom de l'agent (comme les signalements sans compte). */
const AGENT_SIGP = '00000000-0000-0000-0000-000000000000';

/** Intervalle conseillé entre deux relevés ; un relevé plus rapproché n'est pas réenregistré. */
export const INTERVALLE_MINUTES = 60;
/** Signal léger de l'agent (voir battement) : il demande s'il doit envoyer un relevé. */
const INTERVALLE_BATTEMENT_MINUTES = 5;
const INTERVALLE_MINIMAL_MS = 5 * 60_000;
const CONSERVATION_RELEVES_JOURS = 90;
const CONSERVATION_CHANGEMENTS_JOURS = 730;
/** L'inventaire complet (matériel, logiciels) est redemandé une fois par jour. */
/** Inventaire relancé à la main sur la machine (sigp-agent.exe releve --inventaire) : 30 min d'écart au moins. */
const INVENTAIRE_MINIMAL_MS = 30 * 60_000;

/**
 * L'inventaire complet d'une machine n'est fait que sur demande : à l'installation (aucun encore),
 * quand quelqu'un clique « Relever l'inventaire », ou quand un inventaire qui compte son bien est lancé.
 */
const INVENTAIRE_ATTENDU_SQL = `(inv.recu_le IS NULL
    OR coalesce(p.inventaire_demande_le > inv.recu_le, false)
    OR EXISTS (SELECT 1 FROM inventaire.campagne c
               JOIN inventaire.instantane_theorique t ON t.campagne_id = c.id AND t.bien_id = p.bien_id
               WHERE c.entite_id = p.entite_id AND c.statut IN ('OUVERTE', 'EN_COURS')
                 AND c.ouvert_le > inv.recu_le))`;
const DUREES_JETON = [7, 30, 90] as const;

/** Empreinte de comparaison quand le préfixe est inconnu : même durée de réponse dans tous les cas. */
const EMPREINTE_LEURRE = empreinteCle('sigpa_leurre');

export interface JetonInscription {
  id: string;
  libelle: string;
  apercu: string;
  expireLe: string;
  nombreInscriptions: number;
  statut: 'ACTIF' | 'EXPIRE' | 'REVOQUE';
  creeLe: string;
  creePar: string;
}

export interface AlertePoste {
  id: string;
  code: string;
  libelle: string;
  niveau: 'ATTENTION' | 'PANNE';
  message: string;
  apparueLe: string;
  derniereFoisLe: string;
  resolueLe: string | null;
  demandeInterventionNumero: string | null;
}

export interface PosteSupervise {
  id: string;
  nomMachine: string;
  numeroSerie: string | null;
  fabricant: string | null;
  modele: string | null;
  systeme: string | null;
  versionAgent: string | null;
  etat: 'INCONNU' | 'BON' | 'ATTENTION' | 'PANNE';
  bien: { id: string; code: string; libelle: string } | null;
  rattachement: 'AUTOMATIQUE' | 'MANUEL' | null;
  inscritLe: string;
  dernierReleveLe: string | null;
  derniereAdresseIp: string | null;
  silencieux: boolean;
  alertesOuvertes: number;
  retire: boolean;
  typeMateriel: string | null;
  /** Inventaire complet demandé, pas encore reçu (la machine l'enverra à son prochain passage). */
  inventaireDemande: boolean;
  /** Machine laissée hors du patrimoine par une personne (personnelle, prestataire, test…). */
  horsPatrimoine: { motif: string; le: string } | null;
}

export interface DetailPoste extends PosteSupervise {
  adressesMac: string[];
  sante: SanteMachine | null;
  alertes: AlertePoste[];
  releves: { recuLe: string; etat: string }[];
  inventaire: (InventairePoste & { recuLe: string }) | null;
  changements: (Changement & { detecteLe: string })[];
}

/** Inventaire en cours : ordinateurs comptés par l'agent et ceux qu'il n'a pas encore vus. */
export interface SuiviInventaire {
  campagneId: string;
  code: string | null;
  libelle: string;
  statut: string;
  ordinateursSuivis: number;
  ordinateursVus: number;
  autresBiensVus: number;
  nonVus: { posteId: string; nomMachine: string; codeBien: string; dernierReleveLe: string | null }[];
}

export interface ReponseBattement {
  /** L'agent doit relever et envoyer l'état de la machine maintenant. */
  releveAttendu: boolean;
  intervalleMinutes: number;
}

export interface ReponseReleve {
  intervalleMinutes: number;
  etat: 'BON' | 'ATTENTION' | 'PANNE';
  /** L'agent doit joindre l'inventaire complet à son prochain envoi. */
  inventaireAttendu: boolean;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/**
 * Agent SIGP sur les ordinateurs (matrice comparative n° 31).
 *
 * L'organisation crée un jeton d'installation ; l'agent s'inscrit avec, reçoit une clé propre à la
 * machine (montrée une seule fois, gardée chiffrée sur la machine) et envoie un relevé chaque heure.
 * Le serveur reconnaît la machine par son numéro de série, en déduit les alertes, ouvre une demande
 * d'intervention pour la maintenance et compte le bien pendant un inventaire ouvert.
 */
@Injectable()
export class SupervisionService {
  private readonly journalLog = new Logger(SupervisionService.name);

  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
    @Inject(AjoutSimpleService) private readonly ajoutSimple: AjoutSimpleService,
  ) {}

  // —— Côté organisation ——

  async listerJetons(entiteId: string): Promise<JetonInscription[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{
        id: string;
        libelle: string;
        prefixe: string;
        expire_le: Date;
        nombre_inscriptions: number;
        revoque_le: Date | null;
        cree_le: Date;
        createur: string | null;
      }>(
        `SELECT j.id, j.libelle, j.prefixe, j.expire_le, j.nombre_inscriptions, j.revoque_le, j.cree_le,
                a.prenoms || ' ' || a.nom AS createur
         FROM supervision.jeton_inscription j
         LEFT JOIN identite.utilisateur u ON u.id = j.cree_par
         LEFT JOIN referentiel.agent a ON a.id = u.agent_id
         WHERE j.entite_id = $1 ORDER BY j.cree_le DESC LIMIT 100`,
        [entiteId],
      );
      const maintenant = Date.now();
      return r.rows.map((j) => ({
        id: j.id,
        libelle: j.libelle,
        apercu: `${PREFIXE_JETON}${j.prefixe}_…`,
        expireLe: j.expire_le.toISOString(),
        nombreInscriptions: j.nombre_inscriptions,
        statut: j.revoque_le ? 'REVOQUE' : j.expire_le.getTime() <= maintenant ? 'EXPIRE' : 'ACTIF',
        creeLe: j.cree_le.toISOString(),
        creePar: j.createur ?? '—',
      }));
    });
  }

  async creerJeton(
    acteur: Acteur,
    entiteId: string,
    corps: Record<string, unknown>,
    contexte: ContexteTrace,
  ): Promise<{ jeton: string; jetonInscription: JetonInscription }> {
    const libelle = typeof corps['libelle'] === 'string' ? corps['libelle'].trim() : '';
    if (libelle.length < 3 || libelle.length > 80) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Nom du jeton : entre 3 et 80 caractères.');
    }
    const duree = Number(corps['dureeJours'] ?? 30);
    if (!(DUREES_JETON as readonly number[]).includes(duree)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Durée du jeton : 7, 30 ou 90 jours.');
    }
    const { cle, prefixe, empreinte } = genererSecret(PREFIXE_JETON);
    const id = randomUUID();
    await this.base.avecEntites([entiteId], async (client) => {
      const actifs = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM supervision.jeton_inscription
         WHERE entite_id = $1 AND revoque_le IS NULL AND expire_le > now()`,
        [entiteId],
      );
      if (Number(actifs.rows[0]!.n) >= 10) {
        throw new ErreurMetier('TRANSITION_INTERDITE', '10 jetons actifs au plus : retirez-en un d’abord.');
      }
      await client.query(
        `INSERT INTO supervision.jeton_inscription (id, entite_id, libelle, prefixe, empreinte, expire_le, cree_par)
         VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6), $7)`,
        [id, entiteId, libelle, prefixe, empreinte, duree, acteur.utilisateurId],
      );
      await this.journal.insererCreation(
        client,
        entiteId,
        acteur.utilisateurId,
        'jeton_inscription_agent',
        id,
        { libelle, prefixe, dureeJours: duree },
        contexte,
      );
    });
    const jetonInscription = (await this.listerJetons(entiteId)).find((j) => j.id === id)!;
    return { jeton: cle, jetonInscription };
  }

  async revoquerJeton(acteur: Acteur, entiteId: string, id: string, contexte: ContexteTrace): Promise<void> {
    await this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `UPDATE supervision.jeton_inscription SET revoque_le = now(), revoque_par = $3
         WHERE id = $1 AND entite_id = $2 AND revoque_le IS NULL RETURNING id`,
        [id, entiteId, acteur.utilisateurId],
      );
      if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Jeton introuvable ou déjà retiré.');
      await this.journal.insererModification(
        client,
        entiteId,
        acteur.utilisateurId,
        'jeton_inscription_agent',
        id,
        { revoque: false },
        { revoque: true },
        contexte,
        'Jeton d’installation retiré : les machines déjà inscrites continuent de fonctionner.',
      );
    });
  }

  async listerPostes(entiteId: string, bienId?: string): Promise<PosteSupervise[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<LignePoste>(
        `${SELECT_POSTE} WHERE p.entite_id = $1 AND ($2::uuid IS NULL OR p.bien_id = $2) ORDER BY
           p.revoque_le IS NOT NULL, CASE p.etat WHEN 'PANNE' THEN 0 WHEN 'ATTENTION' THEN 1 ELSE 2 END,
           p.nom_machine LIMIT 5000`,
        [entiteId, bienId ?? null],
      );
      return r.rows.map(versPoste);
    });
  }

  async lirePoste(entiteId: string, id: string): Promise<DetailPoste> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<LignePoste & { adresses_mac: string[]; sante: SanteMachine | null }>(
        `${SELECT_POSTE} WHERE p.entite_id = $1 AND p.id = $2`,
        [entiteId, id],
      );
      const p = r.rows[0];
      if (!p) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Machine introuvable.');
      const alertes = await client.query<{
        id: string;
        code: string;
        niveau: 'ATTENTION' | 'PANNE';
        message: string;
        apparue_le: Date;
        derniere_fois_le: Date;
        resolue_le: Date | null;
        numero: string | null;
      }>(
        `SELECT a.id, a.code, a.niveau, a.message, a.apparue_le, a.derniere_fois_le, a.resolue_le, d.numero
         FROM supervision.alerte a
         LEFT JOIN maintenance.demande_intervention d ON d.id = a.demande_intervention_id
         WHERE a.poste_id = $1 ORDER BY a.resolue_le IS NOT NULL, a.apparue_le DESC LIMIT 50`,
        [id],
      );
      const releves = await client.query<{ recu_le: Date; etat: string }>(
        `SELECT recu_le, etat FROM supervision.releve WHERE poste_id = $1 ORDER BY recu_le DESC LIMIT 48`,
        [id],
      );
      const inv = await client.query<{
        materiel: InventairePoste['materiel'];
        systeme: InventairePoste['systeme'];
        securite: InventairePoste['securite'];
        logiciels: InventairePoste['logiciels'];
        recu_le: Date;
      }>(
        `SELECT materiel, systeme, securite, logiciels, recu_le FROM supervision.inventaire_poste WHERE poste_id = $1`,
        [id],
      );
      const changements = await client.query<Changement & { detecte_le: Date }>(
        `SELECT categorie, nature, description, detecte_le FROM supervision.changement_poste
         WHERE poste_id = $1 ORDER BY detecte_le DESC, categorie LIMIT 200`,
        [id],
      );
      const i = inv.rows[0];
      return {
        ...versPoste(p),
        inventaire: i
          ? {
              materiel: i.materiel,
              systeme: i.systeme,
              securite: i.securite,
              logiciels: i.logiciels,
              recuLe: i.recu_le.toISOString(),
            }
          : null,
        changements: changements.rows.map((c) => ({
          categorie: c.categorie,
          nature: c.nature,
          description: c.description,
          detecteLe: c.detecte_le.toISOString(),
        })),
        adressesMac: p.adresses_mac,
        sante: p.sante,
        alertes: alertes.rows.map((a) => ({
          id: a.id,
          code: a.code,
          libelle: LIBELLES_ALERTES[a.code as keyof typeof LIBELLES_ALERTES] ?? a.code,
          niveau: a.niveau,
          message: a.message,
          apparueLe: a.apparue_le.toISOString(),
          derniereFoisLe: a.derniere_fois_le.toISOString(),
          resolueLe: iso(a.resolue_le),
          demandeInterventionNumero: a.numero,
        })),
        releves: releves.rows.map((x) => ({ recuLe: x.recu_le.toISOString(), etat: x.etat })),
      };
    });
  }

  /**
   * Inventaires en cours : combien d'ordinateurs suivis par l'agent sont déjà comptés (vus en marche)
   * et lesquels ne l'ont pas encore été (éteints, absents… à chercher sur place).
   */
  async suiviInventaires(entiteId: string): Promise<SuiviInventaire[]> {
    return this.base.avecEntites([entiteId], async (client) => {
      const campagnes = await client.query<{
        id: string;
        code: string | null;
        libelle: string;
        statut: string;
      }>(
        `SELECT id, code, libelle, statut FROM inventaire.campagne
         WHERE entite_id = $1 AND statut IN ('OUVERTE', 'EN_COURS', 'COMPTAGE_TERMINE')
         ORDER BY date_debut DESC LIMIT 10`,
        [entiteId],
      );
      const resultat: SuiviInventaire[] = [];
      for (const c of campagnes.rows) {
        const postes = await client.query<{
          poste_id: string;
          nom_machine: string;
          code_bien: string;
          dernier_releve_le: Date | null;
          vu: boolean;
        }>(
          `SELECT p.id AS poste_id, p.nom_machine, i.code_bien, p.dernier_releve_le,
                  EXISTS (SELECT 1 FROM supervision.presence_campagne pc
                          WHERE pc.campagne_id = $1 AND pc.bien_id = p.bien_id) AS vu
           FROM supervision.poste p
           JOIN inventaire.instantane_theorique i ON i.campagne_id = $1 AND i.bien_id = p.bien_id
           WHERE p.entite_id = $2 AND p.revoque_le IS NULL
           ORDER BY p.nom_machine`,
          [c.id, entiteId],
        );
        const autres = await client.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM supervision.presence_campagne pc
           WHERE pc.campagne_id = $1
             AND NOT EXISTS (SELECT 1 FROM supervision.poste p WHERE p.bien_id = pc.bien_id AND p.revoque_le IS NULL)`,
          [c.id],
        );
        resultat.push({
          campagneId: c.id,
          code: c.code,
          libelle: c.libelle,
          statut: c.statut,
          ordinateursSuivis: postes.rows.length,
          ordinateursVus: postes.rows.filter((x) => x.vu).length,
          autresBiensVus: autres.rows[0]?.n ?? 0,
          nonVus: postes.rows
            .filter((x) => !x.vu)
            .slice(0, 500)
            .map((x) => ({
              posteId: x.poste_id,
              nomMachine: x.nom_machine,
              codeBien: x.code_bien,
              dernierReleveLe: iso(x.dernier_releve_le),
            })),
        });
      }
      return resultat;
    });
  }

  /** Rattache la machine à un bien (ou la détache avec bienId null). */
  async rattacher(
    acteur: Acteur,
    entiteId: string,
    id: string,
    bienId: string | null,
    contexte: ContexteTrace,
  ): Promise<DetailPoste> {
    await this.base.avecEntites([entiteId], async (client) => {
      const p = await client.query<{ bien_id: string | null; revoque_le: Date | null }>(
        `SELECT bien_id, revoque_le FROM supervision.poste WHERE id = $1 AND entite_id = $2 FOR UPDATE`,
        [id, entiteId],
      );
      if (!p.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Machine introuvable.');
      if (p.rows[0].revoque_le)
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Cette machine a été retirée.');
      if (bienId) {
        const b = await client.query<{ statut: string }>(
          `SELECT statut FROM patrimoine.bien WHERE id = $1 AND entite_id = $2`,
          [bienId, entiteId],
        );
        if (!b.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable.');
        if (['SORTI', 'REFORME'].includes(b.rows[0].statut)) {
          throw new ErreurMetier('TRANSITION_INTERDITE', 'Ce bien est sorti du patrimoine.');
        }
        const pris = await client.query<{ nom_machine: string }>(
          `SELECT nom_machine FROM supervision.poste
           WHERE bien_id = $1 AND revoque_le IS NULL AND id <> $2`,
          [bienId, id],
        );
        if (pris.rows[0]) {
          throw new ErreurMetier(
            'TRANSITION_INTERDITE',
            `Ce bien est déjà suivi par la machine « ${pris.rows[0].nom_machine} ».`,
          );
        }
      }
      await client.query(
        `UPDATE supervision.poste SET bien_id = $3, rattachement = CASE WHEN $3::uuid IS NULL THEN NULL ELSE 'MANUEL' END,
                ${SANS_DECISION_SI('$3')}, modifie_le = now(), modifie_par = $4
         WHERE id = $1 AND entite_id = $2`,
        [id, entiteId, bienId, acteur.utilisateurId],
      );
      await client.query(
        `UPDATE supervision.alerte SET bien_id = $2 WHERE poste_id = $1 AND resolue_le IS NULL`,
        [id, bienId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        acteur.utilisateurId,
        'poste_supervise',
        id,
        { bienId: p.rows[0].bien_id },
        { bienId },
        contexte,
        bienId ? 'Machine rattachée à un bien' : 'Machine détachée de son bien',
      );
    });
    return this.lirePoste(entiteId, id);
  }

  /** Retire une machine : sa clé ne marche plus (poste vendu, volé, réinstallé…). */
  async retirer(
    acteur: Acteur,
    entiteId: string,
    id: string,
    motif: string,
    contexte: ContexteTrace,
  ): Promise<DetailPoste> {
    const m = motif.trim();
    if (m.length < 3 || m.length > 300)
      throw new ErreurMetier('REQUETE_INVALIDE', 'Motif : 3 à 300 caractères.');
    await this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query(
        `UPDATE supervision.poste SET revoque_le = now(), revoque_par = $3, motif_revocation = $4,
                modifie_le = now(), modifie_par = $3
         WHERE id = $1 AND entite_id = $2 AND revoque_le IS NULL RETURNING id`,
        [id, entiteId, acteur.utilisateurId, m],
      );
      if (!r.rows[0]) throw new ErreurMetier('TRANSITION_INTERDITE', 'Machine introuvable ou déjà retirée.');
      await client.query(
        `UPDATE supervision.alerte SET resolue_le = now() WHERE poste_id = $1 AND resolue_le IS NULL`,
        [id],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        acteur.utilisateurId,
        'poste_supervise',
        id,
        { retire: false },
        { retire: true },
        contexte,
        m,
      );
    });
    return this.lirePoste(entiteId, id);
  }

  /**
   * Ajoute aux biens une machine trouvée par l'agent et reliée à aucun bien : la personne complète
   * la fiche pré-remplie (catégorie, lieu, valeur, date) ; la machine est aussitôt reliée au bien créé.
   */
  async ajouterAuPatrimoine(
    acteur: Acteur,
    entiteId: string,
    id: string,
    demande: DemandeAjoutSimple,
    contexte: ContexteTrace,
  ): Promise<{ bien: BienAjoute; poste: DetailPoste }> {
    if (!aLaPermission(acteur, 'piece-entree:creer', entiteId)) {
      throw new ErreurMetier('ACCES_REFUSE', 'Ajouter un bien demande le droit de créer des entrées.');
    }
    // La fiche technique complète (état du matériel compris) devient la description du bien.
    const fiche = ficheTechnique(await this.lirePoste(entiteId, id));
    const bien = await this.base.avecEntites([entiteId], async (client) => {
      const p = await client.query<{
        bien_id: string | null;
        revoque_le: Date | null;
        numero_serie: string | null;
        nom_machine: string;
        fabricant: string | null;
        modele: string | null;
        materiel: InventaireMateriel | null;
      }>(
        `SELECT p.bien_id, p.revoque_le, p.numero_serie, p.nom_machine, p.fabricant, p.modele, inv.materiel
         FROM supervision.poste p LEFT JOIN supervision.inventaire_poste inv ON inv.poste_id = p.id
         WHERE p.id = $1 AND p.entite_id = $2 FOR UPDATE OF p`,
        [id, entiteId],
      );
      const poste = p.rows[0];
      if (!poste) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Machine introuvable.');
      if (poste.revoque_le) throw new ErreurMetier('TRANSITION_INTERDITE', 'Cette machine a été retirée.');
      if (poste.bien_id) {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Cette machine est déjà reliée à un bien.');
      }
      const existant = await this.bienDuNumeroDeSerie(client, entiteId, poste.numero_serie);
      if (existant) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Un bien porte déjà ce numéro de série : reliez la machine à ce bien au lieu d’en créer un autre.',
        );
      }
      const cree = await this.ajoutSimple.ajouterDepuisAgent(
        client,
        entiteId,
        acteur.utilisateurId,
        demande,
        {
          numeroSerie: poste.numero_serie,
          description: fiche,
          nomMachine: poste.nom_machine,
        },
        contexte,
      );
      await client.query(
        `UPDATE supervision.poste SET bien_id = $2, rattachement = 'MANUEL', ${SANS_DECISION_SI('$2')},
                modifie_le = now(), modifie_par = $3
         WHERE id = $1`,
        [id, cree.id, acteur.utilisateurId],
      );
      await client.query(
        `UPDATE supervision.alerte SET bien_id = $2 WHERE poste_id = $1 AND resolue_le IS NULL`,
        [id, cree.id],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        acteur.utilisateurId,
        'poste_supervise',
        id,
        { bienId: null },
        { bienId: cree.id },
        contexte,
        `Machine ajoutée aux biens (${cree.codeBien})`,
      );
      return cree;
    });
    return { bien, poste: await this.lirePoste(entiteId, id) };
  }

  /**
   * Reprend dans la description du bien relié ce que l'agent a relevé (identité, système, processeur,
   * mémoire, disques, lecteurs, batterie…). Le texte écrit par une personne est gardé ; l'ancien
   * relevé de l'agent est remplacé. Une personne le décide : rien n'est écrit d'office.
   */
  async completerDescriptionBien(
    acteur: Acteur,
    entiteId: string,
    id: string,
    contexte: ContexteTrace,
  ): Promise<{ bienId: string; description: string }> {
    if (!aLaPermission(acteur, 'bien:modifier', entiteId)) {
      throw new ErreurMetier(
        'ACCES_REFUSE',
        'Modifier la description demande le droit de modifier les biens.',
      );
    }
    const detail = await this.lirePoste(entiteId, id);
    if (!detail.bien) {
      throw new ErreurMetier('TRANSITION_INTERDITE', 'Reliez d’abord cette machine à un bien.');
    }
    const fiche = ficheTechnique(detail);
    if (!fiche) {
      throw new ErreurMetier('TRANSITION_INTERDITE', 'L’agent n’a encore rien relevé sur cette machine.');
    }
    const bienId = detail.bien.id;
    return this.base.avecEntites([entiteId], async (client) => {
      const b = await client.query<{ description: string | null; statut: string }>(
        `SELECT description, statut FROM patrimoine.bien WHERE id = $1 AND entite_id = $2 FOR UPDATE`,
        [bienId, entiteId],
      );
      const avant = b.rows[0];
      if (!avant) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Bien introuvable.');
      if (avant.statut === 'SORTI') {
        throw new ErreurMetier('BIEN_SORTI_LECTURE_SEULE', 'Un bien sorti n’est plus modifiable.');
      }
      const description = fusionnerDescription(avant.description, fiche);
      await client.query(
        `UPDATE patrimoine.bien
         SET description = $3, modifie_par = $4, modifie_le = now(), version = version + 1
         WHERE id = $1 AND entite_id = $2`,
        [bienId, entiteId, description, acteur.utilisateurId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        acteur.utilisateurId,
        'bien',
        bienId,
        { description: avant.description },
        { description },
        contexte,
        'Description complétée par l’agent SIGP',
      );
      return { bienId, description };
    });
  }

  /**
   * Laisse une machine hors du patrimoine (motif obligatoire), ou revient sur ce choix (motif null).
   * Elle reste suivie (pannes, sécurité) mais n'est plus proposée à l'ajout.
   */
  async deciderHorsPatrimoine(
    acteur: Acteur,
    entiteId: string,
    id: string,
    motif: string | null,
    contexte: ContexteTrace,
  ): Promise<DetailPoste> {
    const m = motif?.trim() ?? null;
    if (m !== null && (m.length < 3 || m.length > 300)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Motif : 3 à 300 caractères.');
    }
    await this.base.avecEntites([entiteId], async (client) => {
      const avant = await client.query<{ hors_patrimoine_motif: string | null }>(
        `SELECT hors_patrimoine_motif FROM supervision.poste
         WHERE id = $1 AND entite_id = $2 AND revoque_le IS NULL AND bien_id IS NULL FOR UPDATE`,
        [id, entiteId],
      );
      if (!avant.rows[0]) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Machine introuvable, retirée ou déjà reliée à un bien.',
        );
      }
      await client.query(
        `UPDATE supervision.poste
         SET hors_patrimoine_motif = $3, hors_patrimoine_le = CASE WHEN $3::text IS NULL THEN NULL ELSE now() END,
             hors_patrimoine_par = CASE WHEN $3::text IS NULL THEN NULL ELSE $4::uuid END,
             modifie_le = now(), modifie_par = $4
         WHERE id = $1 AND entite_id = $2`,
        [id, entiteId, m, acteur.utilisateurId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        acteur.utilisateurId,
        'poste_supervise',
        id,
        { horsPatrimoine: avant.rows[0].hors_patrimoine_motif },
        { horsPatrimoine: m },
        contexte,
        m ? `Machine laissée hors du patrimoine : ${m}` : 'Machine de nouveau proposée à l’ajout aux biens',
      );
    });
    return this.lirePoste(entiteId, id);
  }

  /**
   * Demande l'inventaire complet d'une machine, ou de toutes les machines suivies de l'entité.
   * Chaque machine l'envoie à son prochain passage (dans l'heure).
   */
  async demanderInventaire(
    acteur: Acteur,
    entiteId: string,
    posteId: string | null,
    contexte: ContexteTrace,
  ): Promise<{ machines: number }> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{ id: string }>(
        `UPDATE supervision.poste SET inventaire_demande_le = now(), inventaire_demande_par = $3
         WHERE entite_id = $1 AND revoque_le IS NULL AND ($2::uuid IS NULL OR id = $2) RETURNING id`,
        [entiteId, posteId, acteur.utilisateurId],
      );
      if (posteId && !r.rows[0]) {
        throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Machine introuvable ou retirée.');
      }
      for (const ligne of r.rows) {
        await this.journal.insererModification(
          client,
          entiteId,
          acteur.utilisateurId,
          'poste_supervise',
          ligne.id,
          {},
          { inventaireDemande: true },
          contexte,
          'Inventaire complet demandé',
        );
      }
      return { machines: r.rows.length };
    });
  }

  // —— Côté agent (sans compte : jeton puis clé de la machine) ——

  /**
   * Inscription d'une machine avec le jeton d'installation. Une machine déjà inscrite (même
   * identifiant matériel) reçoit une nouvelle clé : l'ancienne cesse aussitôt de fonctionner.
   */
  async inscrire(
    corps: Record<string, unknown>,
    contexte: ContexteTrace,
  ): Promise<{ cle: string; intervalleMinutes: number; bienReconnu: boolean }> {
    const jeton = typeof corps['jeton'] === 'string' ? corps['jeton'].trim() : '';
    const identite = normaliserIdentite(corps['identite']);
    const versionAgent =
      typeof corps['versionAgent'] === 'string' ? corps['versionAgent'].slice(0, 30) : null;
    const forme = analyserSecret(PREFIXE_JETON, jeton);
    const ligne = forme
      ? (
          await this.base.avecEntites([], (client) =>
            client.query<{
              id: string;
              entite_id: string;
              empreinte: Buffer;
              expire_le: Date;
              revoque_le: Date | null;
              entite_active: boolean;
            }>(`SELECT * FROM supervision.jeton_a_verifier($1)`, [forme.prefixe]),
          )
        ).rows[0]
      : undefined;
    const juste = memeEmpreinte(ligne?.empreinte ?? EMPREINTE_LEURRE, empreinteCle(jeton));
    if (
      !ligne ||
      !juste ||
      ligne.revoque_le ||
      ligne.expire_le.getTime() <= Date.now() ||
      !ligne.entite_active
    ) {
      throw new ErreurMetier(
        'NON_AUTHENTIFIE',
        'Jeton d’installation refusé : il est faux, expiré ou retiré. Demandez-en un nouveau dans SIGP.',
      );
    }
    const entiteId = ligne.entite_id;
    const { cle, prefixe, empreinte } = genererSecret(PREFIXE_CLE_POSTE);
    let bienReconnu = false;
    await this.base.avecEntites([entiteId], async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('agent-sigp:' || $1 || ':' || $2))`, [
        entiteId,
        identite.uuidMateriel,
      ]);
      const existant = await client.query<{ id: string; bien_id: string | null }>(
        `SELECT id, bien_id FROM supervision.poste
         WHERE entite_id = $1 AND uuid_materiel = $2 AND revoque_le IS NULL FOR UPDATE`,
        [entiteId, identite.uuidMateriel],
      );
      let posteId = existant.rows[0]?.id;
      let bienId = existant.rows[0]?.bien_id ?? null;
      if (!bienId) bienId = await this.bienDuNumeroDeSerie(client, entiteId, identite.numeroSerie);
      bienReconnu = !!bienId;
      if (posteId) {
        await client.query(
          `UPDATE supervision.poste SET prefixe = $3, empreinte = $4, jeton_inscription_id = $5,
                  bien_id = coalesce(bien_id, $6), rattachement = coalesce(rattachement, CASE WHEN $6::uuid IS NULL THEN NULL ELSE 'AUTOMATIQUE' END),
                  ${SANS_DECISION_SI('$6')},
                  version_agent = $7, modifie_le = now(), modifie_par = $8
           WHERE id = $1 AND entite_id = $2`,
          [posteId, entiteId, prefixe, empreinte, ligne.id, bienId, versionAgent, AGENT_SIGP],
        );
      } else {
        posteId = randomUUID();
        await client.query(
          `INSERT INTO supervision.poste
             (id, entite_id, jeton_inscription_id, prefixe, empreinte, bien_id, rattachement, numero_serie,
              uuid_materiel, nom_machine, fabricant, modele, systeme, adresses_mac, version_agent)
           VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $6::uuid IS NULL THEN NULL ELSE 'AUTOMATIQUE' END, $7,
                   $8, $9, $10, $11, $12, $13, $14)`,
          [
            posteId,
            entiteId,
            ligne.id,
            prefixe,
            empreinte,
            bienId,
            identite.numeroSerie,
            identite.uuidMateriel,
            identite.nomMachine,
            identite.fabricant,
            identite.modele,
            identite.systeme,
            identite.adressesMac,
            versionAgent,
          ],
        );
      }
      await client.query(
        `UPDATE supervision.jeton_inscription SET nombre_inscriptions = nombre_inscriptions + 1 WHERE id = $1`,
        [ligne.id],
      );
      await this.journal.insererCreation(
        client,
        entiteId,
        AGENT_SIGP,
        'poste_supervise',
        posteId,
        {
          nomMachine: identite.nomMachine,
          numeroSerie: identite.numeroSerie,
          bienId,
          reinscription: !!existant.rows[0],
          jeton: ligne.id,
        },
        contexte,
      );
    });
    return { cle, intervalleMinutes: INTERVALLE_MINUTES, bienReconnu };
  }

  /**
   * Signal léger de l'agent, toutes les 5 minutes : SIGP lui dit s'il doit envoyer un relevé
   * maintenant. Oui une fois par heure (état de la machine), et aussitôt qu'un inventaire lancé
   * attend cet ordinateur ou que son inventaire complet est demandé : la machine est comptée en
   * quelques minutes, sans relever la santé de tout le parc toutes les 5 minutes.
   */
  async battement(autorisation: string | undefined): Promise<ReponseBattement> {
    const ligne = await this.verifierCle(autorisation);
    return this.base.avecEntites([ligne.entite_id], async (client) => {
      const r = await client.query<{
        releve_du: boolean;
        inventaire_attendu: boolean;
        compte_attendu: boolean;
      }>(
        `SELECT (p.dernier_releve_le IS NULL OR p.dernier_releve_le < now() - make_interval(mins => $2))
                  AS releve_du,
                ${INVENTAIRE_ATTENDU_SQL} AS inventaire_attendu,
                EXISTS (
                  SELECT 1 FROM inventaire.campagne c
                  JOIN inventaire.instantane_theorique t ON t.campagne_id = c.id AND t.bien_id = p.bien_id
                  WHERE c.entite_id = p.entite_id AND c.statut IN ('OUVERTE', 'EN_COURS')
                    AND NOT EXISTS (SELECT 1 FROM supervision.presence_campagne pc
                                    WHERE pc.campagne_id = c.id AND pc.bien_id = t.bien_id)
                ) AS compte_attendu
         FROM supervision.poste p LEFT JOIN supervision.inventaire_poste inv ON inv.poste_id = p.id
         WHERE p.id = $1`,
        [ligne.id, INTERVALLE_MINUTES - 5],
      );
      const p = r.rows[0];
      return {
        releveAttendu: Boolean(p && (p.releve_du || p.inventaire_attendu || p.compte_attendu)),
        intervalleMinutes: INTERVALLE_BATTEMENT_MINUTES,
      };
    });
  }

  /** Reconnaît la machine à sa clé (en-tête Authorization), en temps constant. */
  private async verifierCle(autorisation: string | undefined): Promise<{ id: string; entite_id: string }> {
    const cle = autorisation?.startsWith('Bearer ') ? autorisation.slice(7).trim() : '';
    const forme = analyserSecret(PREFIXE_CLE_POSTE, cle);
    const ligne = forme
      ? (
          await this.base.avecEntites([], (client) =>
            client.query<{
              id: string;
              entite_id: string;
              empreinte: Buffer;
              revoque_le: Date | null;
              entite_active: boolean;
            }>(`SELECT * FROM supervision.poste_a_verifier($1)`, [forme.prefixe]),
          )
        ).rows[0]
      : undefined;
    const juste = memeEmpreinte(ligne?.empreinte ?? EMPREINTE_LEURRE, empreinteCle(cle));
    if (!ligne || !juste || ligne.revoque_le || !ligne.entite_active) {
      throw new ErreurMetier(
        'NON_AUTHENTIFIE',
        'Machine non reconnue : réinscrivez-la avec un jeton d’installation.',
        { complements: { reinscrire: true } },
      );
    }
    return ligne;
  }

  async recevoirReleve(
    autorisation: string | undefined,
    corps: Record<string, unknown>,
    contexte: ContexteTrace,
  ): Promise<ReponseReleve> {
    const ligne = await this.verifierCle(autorisation);
    const identite = normaliserIdentite(corps['identite']);
    const sante = normaliserSante(corps['sante']);
    const inventaire = corps['inventaire'] == null ? null : normaliserInventaire(corps['inventaire']);
    const inventaireForce = corps['inventaireForce'] === true;
    const versionAgent =
      typeof corps['versionAgent'] === 'string' ? corps['versionAgent'].slice(0, 30) : null;
    const alertes = calculerAlertes(sante);
    const entiteId = ligne.entite_id;
    const posteId = ligne.id;

    return this.base.avecEntites([entiteId], async (client) => {
      const p = await client.query<{
        bien_id: string | null;
        dernier_releve_le: Date | null;
        uuid_materiel: string;
        nom_machine: string;
        etat: ReponseReleve['etat'] | 'INCONNU';
        inventaire_le: Date | null;
        inventaire_attendu: boolean;
      }>(
        `SELECT p.bien_id, p.dernier_releve_le, p.uuid_materiel, p.nom_machine, p.etat, inv.recu_le AS inventaire_le,
                ${INVENTAIRE_ATTENDU_SQL} AS inventaire_attendu
         FROM supervision.poste p LEFT JOIN supervision.inventaire_poste inv ON inv.poste_id = p.id
         WHERE p.id = $1 FOR UPDATE OF p`,
        [posteId],
      );
      const poste = p.rows[0]!;
      if (poste.uuid_materiel !== identite.uuidMateriel) {
        // Clé recopiée sur une autre machine : refusée, et tracée.
        this.journalLog.warn(`Clé de la machine ${posteId} présentée par un autre matériel.`);
        throw new ErreurMetier('ACCES_REFUSE', 'Cette clé appartient à une autre machine.');
      }
      const maintenant = Date.now();
      const inventaireAge = poste.inventaire_le ? maintenant - poste.inventaire_le.getTime() : Infinity;
      const prendreReleve =
        !poste.dernier_releve_le || maintenant - poste.dernier_releve_le.getTime() >= INTERVALLE_MINIMAL_MS;
      // Un inventaire non demandé est ignoré, sauf s'il est relancé à la main sur la machine.
      const prendreInventaire =
        inventaire !== null &&
        (poste.inventaire_attendu || (inventaireForce && inventaireAge >= INVENTAIRE_MINIMAL_MS));
      if (!prendreReleve && !prendreInventaire) {
        // Trop rapproché : rien à réenregistrer, mais la machine allumée compte pour un inventaire
        // lancé entre-temps.
        await this.noterPresence(client, entiteId, posteId, poste.bien_id, contexte.adresseIp);
        return {
          intervalleMinutes: INTERVALLE_MINUTES,
          etat: poste.etat === 'INCONNU' ? 'BON' : poste.etat,
          inventaireAttendu: poste.inventaire_attendu,
        };
      }
      let bienId = poste.bien_id;
      if (!bienId) {
        bienId = await this.bienDuNumeroDeSerie(client, entiteId, identite.numeroSerie);
        if (bienId) {
          await client.query(
            `UPDATE supervision.poste SET bien_id = $2, rattachement = 'AUTOMATIQUE', ${SANS_DECISION_SI('$2')}
             WHERE id = $1`,
            [posteId, bienId],
          );
        }
      }
      if (prendreReleve) {
        await client.query(
          `UPDATE supervision.poste
           SET numero_serie = $2, nom_machine = $3, fabricant = $4, modele = $5, systeme = $6, adresses_mac = $7,
               version_agent = coalesce($8, version_agent), sante = $9::jsonb, dernier_releve_le = now(),
               derniere_adresse_ip = $10::inet, nombre_releves = nombre_releves + 1
           WHERE id = $1`,
          [
            posteId,
            identite.numeroSerie,
            identite.nomMachine,
            identite.fabricant,
            identite.modele,
            identite.systeme,
            identite.adressesMac,
            versionAgent,
            JSON.stringify(sante),
            contexte.adresseIp,
          ],
        );
        await this.mettreAJourAlertes(
          client,
          entiteId,
          posteId,
          bienId,
          identite.nomMachine,
          alertes,
          CODES_SANTE,
        );
      }
      if (prendreInventaire) {
        const changements = await this.enregistrerInventaire(client, entiteId, posteId, inventaire);
        await this.mettreAJourAlertes(
          client,
          entiteId,
          posteId,
          bienId,
          identite.nomMachine,
          calculerAlertesInventaire(inventaire, changements),
          CODES_INVENTAIRE,
        );
      }
      // État d'ensemble : la pire des alertes encore ouvertes (santé, sécurité, matériel).
      const ouvertes = await client.query<{ niveau: 'ATTENTION' | 'PANNE' }>(
        `SELECT niveau FROM supervision.alerte WHERE poste_id = $1 AND resolue_le IS NULL`,
        [posteId],
      );
      const etat = etatGlobal(
        ouvertes.rows.map((o) => ({ code: 'PLANTAGES', niveau: o.niveau, message: '' })),
      );
      await client.query(`UPDATE supervision.poste SET etat = $2 WHERE id = $1`, [posteId, etat]);
      if (prendreReleve) {
        await client.query(
          `INSERT INTO supervision.releve (entite_id, poste_id, etat, sante) VALUES ($1, $2, $3, $4::jsonb)`,
          [entiteId, posteId, etat, JSON.stringify(sante)],
        );
        await client.query(
          `DELETE FROM supervision.releve WHERE poste_id = $1 AND recu_le < now() - make_interval(days => $2)`,
          [posteId, CONSERVATION_RELEVES_JOURS],
        );
      }
      await this.noterPresence(client, entiteId, posteId, bienId, contexte.adresseIp);
      return {
        intervalleMinutes: INTERVALLE_MINUTES,
        etat,
        inventaireAttendu: !prendreInventaire && poste.inventaire_attendu,
      };
    });
  }

  // —— Outils ——

  /** Bien de l'organisation dont le numéro de série est celui de la machine (s'il est unique et libre). */
  private async bienDuNumeroDeSerie(
    client: PoolClient,
    entiteId: string,
    numeroSerie: string | null,
  ): Promise<string | null> {
    const numero = numeroSerieUtile(numeroSerie);
    if (!numero) return null;
    const r = await client.query<{ id: string }>(
      `SELECT b.id FROM patrimoine.bien b
       WHERE b.entite_id = $1 AND upper(btrim(b.numero_serie)) = upper($2)
         AND b.statut NOT IN ('SORTI', 'REFORME')
         AND NOT EXISTS (SELECT 1 FROM supervision.poste p WHERE p.bien_id = b.id AND p.revoque_le IS NULL)
       LIMIT 2`,
      [entiteId, numero],
    );
    return r.rows.length === 1 ? r.rows[0]!.id : null;
  }

  /**
   * Nouvelle alerte : demande d'intervention pour la maintenance (si la machine est rattachée à un
   * bien) et notification. Alerte toujours présente : mise à jour. Alerte disparue : résolue.
   */
  private async mettreAJourAlertes(
    client: PoolClient,
    entiteId: string,
    posteId: string,
    bienId: string | null,
    nomMachine: string,
    alertes: AlerteCalculee[],
    /** Famille d'alertes concernée : seules celles-ci peuvent être résolues par cet envoi. */
    codesGeres: readonly CodeAlerte[],
  ): Promise<void> {
    const ouvertes = await client.query<{ id: string; code: string; niveau: string }>(
      `SELECT id, code, niveau FROM supervision.alerte
       WHERE poste_id = $1 AND resolue_le IS NULL AND code = ANY ($2::text[])`,
      [posteId, codesGeres],
    );
    const codes = new Set(alertes.map((a) => a.code));
    for (const o of ouvertes.rows) {
      if (!codes.has(o.code as AlerteCalculee['code'])) {
        await client.query(`UPDATE supervision.alerte SET resolue_le = now() WHERE id = $1`, [o.id]);
      }
    }
    for (const a of alertes) {
      const deja = ouvertes.rows.find((o) => o.code === a.code);
      if (deja) {
        await client.query(
          `UPDATE supervision.alerte SET derniere_fois_le = now(), message = $2, niveau = $3, bien_id = $4 WHERE id = $1`,
          [deja.id, a.message, a.niveau, bienId],
        );
        continue;
      }
      const alerteId = randomUUID();
      let demandeId: string | null = null;
      let bien: { code_bien: string; libelle: string } | undefined;
      if (bienId) {
        bien = (
          await client.query<{ code_bien: string; libelle: string }>(
            `SELECT code_bien, libelle FROM patrimoine.bien WHERE id = $1`,
            [bienId],
          )
        ).rows[0];
        demandeId = await this.ouvrirDemande(client, entiteId, bienId, nomMachine, a);
      }
      await client.query(
        `INSERT INTO supervision.alerte (id, entite_id, poste_id, bien_id, code, niveau, message, demande_intervention_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [alerteId, entiteId, posteId, bienId, a.code, a.niveau, a.message, demandeId],
      );
      const cible = bien
        ? `« ${bien.libelle} » (${bien.code_bien})`
        : `la machine ${nomMachine} (non rattachée à un bien)`;
      await this.notifications.notifierPermission(client, {
        entiteId,
        permissionCode: bienId ? 'ordre-travail:lire' : 'agent-sigp:gerer',
        typeEvenement: 'TACHE_A_TRAITER',
        titre: `${LIBELLES_ALERTES[a.code]} — remonté par l’agent SIGP`,
        message: `${cible} : ${a.message}`.slice(0, 500),
        objetType: bienId ? 'bien' : 'poste_supervise',
        objetId: bienId ?? posteId,
        priorite: a.niveau === 'PANNE' ? 'HAUTE' : 'NORMALE',
        creePar: AGENT_SIGP,
        evenementCle: alerteId,
      });
    }
  }

  private async ouvrirDemande(
    client: PoolClient,
    entiteId: string,
    bienId: string,
    nomMachine: string,
    a: AlerteCalculee,
  ): Promise<string> {
    const annee = new Date().getFullYear().toString();
    const entite = await client.query<{ code: string }>(`SELECT code FROM referentiel.entite WHERE id = $1`, [
      entiteId,
    ]);
    const seq = await this.numeros.prochain(client, entiteId, 'DI', annee);
    const id = randomUUID();
    await client.query(
      `INSERT INTO maintenance.demande_intervention
         (id, entite_id, numero, bien_id, libelle, description, urgence, statut, demandeur_id, cree_par, version)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'OUVERTE', $8, $8, 1)`,
      [
        id,
        entiteId,
        `DI-${entite.rows[0]!.code}-${annee}-${seq.padStart(6, '0')}`,
        bienId,
        `${LIBELLES_ALERTES[a.code]} (agent SIGP)`.slice(0, 200),
        `${a.message}\n\nRemonté automatiquement par l’agent SIGP installé sur la machine ${nomMachine}.`,
        a.niveau === 'PANNE' ? 'HAUTE' : 'NORMALE',
        AGENT_SIGP,
      ],
    );
    return id;
  }

  /**
   * Pendant un inventaire ouvert, la machine en marche compte son bien (preuve de présence), ainsi
   * que les écrans qui y sont branchés quand leur numéro de série est celui d'un bien.
   */
  private async noterPresence(
    client: PoolClient,
    entiteId: string,
    posteId: string,
    bienId: string | null,
    adresseIp: string | null,
  ): Promise<void> {
    const inv = await client.query<{ series: string[] | null }>(
      `SELECT array_agg(upper(btrim(e->>'numeroSerie'))) FILTER (WHERE e->>'numeroSerie' IS NOT NULL) AS series
       FROM supervision.inventaire_poste i, jsonb_array_elements(i.materiel->'ecrans') e
       WHERE i.poste_id = $1`,
      [posteId],
    );
    const ecrans = inv.rows[0]?.series ?? [];
    if (!bienId && ecrans.length === 0) return;
    await client.query(
      `INSERT INTO supervision.presence_campagne (campagne_id, bien_id, entite_id, poste_id, adresse_ip)
       SELECT c.id, i.bien_id, $1, $3, $4::inet
       FROM inventaire.campagne c
       JOIN inventaire.instantane_theorique i ON i.campagne_id = c.id
       JOIN patrimoine.bien b ON b.id = i.bien_id
       WHERE c.entite_id = $1 AND c.statut IN ('OUVERTE', 'EN_COURS')
         AND (i.bien_id = $2 OR upper(btrim(b.numero_serie)) = ANY ($5::text[]))
       ON CONFLICT (campagne_id, bien_id)
       DO UPDATE SET derniere_fois = now(), poste_id = EXCLUDED.poste_id, adresse_ip = EXCLUDED.adresse_ip`,
      [entiteId, bienId, posteId, adresseIp, ecrans],
    );
  }

  /** Remplace l'inventaire de la machine et note ce qui a changé depuis le précédent. */
  private async enregistrerInventaire(
    client: PoolClient,
    entiteId: string,
    posteId: string,
    inventaire: InventairePoste,
  ): Promise<Changement[]> {
    const precedent = await client.query<InventairePoste>(
      `SELECT materiel, systeme, securite, logiciels FROM supervision.inventaire_poste WHERE poste_id = $1`,
      [posteId],
    );
    const changements = detecterChangements(precedent.rows[0] ?? null, inventaire);
    await client.query(
      `INSERT INTO supervision.inventaire_poste
         (poste_id, entite_id, materiel, systeme, securite, logiciels, nombre_logiciels, recu_le)
       VALUES ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb, $7, now())
       ON CONFLICT (poste_id) DO UPDATE SET materiel = EXCLUDED.materiel, systeme = EXCLUDED.systeme,
         securite = EXCLUDED.securite, logiciels = EXCLUDED.logiciels,
         nombre_logiciels = EXCLUDED.nombre_logiciels, recu_le = now()`,
      [
        posteId,
        entiteId,
        JSON.stringify(inventaire.materiel),
        JSON.stringify(inventaire.systeme),
        JSON.stringify(inventaire.securite),
        JSON.stringify(inventaire.logiciels),
        inventaire.logiciels.length,
      ],
    );
    for (const c of changements) {
      await client.query(
        `INSERT INTO supervision.changement_poste (entite_id, poste_id, categorie, nature, description)
         VALUES ($1, $2, $3, $4, $5)`,
        [entiteId, posteId, c.categorie, c.nature, c.description],
      );
    }
    await client.query(
      `DELETE FROM supervision.changement_poste
       WHERE poste_id = $1 AND detecte_le < now() - make_interval(days => $2)`,
      [posteId, CONSERVATION_CHANGEMENTS_JOURS],
    );
    return changements;
  }
}

interface LignePoste {
  id: string;
  nom_machine: string;
  numero_serie: string | null;
  fabricant: string | null;
  modele: string | null;
  systeme: string | null;
  version_agent: string | null;
  etat: PosteSupervise['etat'];
  bien_id: string | null;
  code_bien: string | null;
  libelle_bien: string | null;
  rattachement: PosteSupervise['rattachement'];
  inscrit_le: Date;
  dernier_releve_le: Date | null;
  derniere_adresse_ip: string | null;
  alertes_ouvertes: number;
  revoque_le: Date | null;
  type_materiel: string | null;
  inventaire_attendu: boolean;
  hors_patrimoine_motif: string | null;
  hors_patrimoine_le: Date | null;
}

const SELECT_POSTE = `
  SELECT p.*, host(p.derniere_adresse_ip) AS derniere_adresse_ip, b.code_bien, b.libelle AS libelle_bien,
         (SELECT count(*)::int FROM supervision.alerte a WHERE a.poste_id = p.id AND a.resolue_le IS NULL) AS alertes_ouvertes,
         inv.materiel->>'type' AS type_materiel,
         ${INVENTAIRE_ATTENDU_SQL} AS inventaire_attendu
  FROM supervision.poste p
  LEFT JOIN patrimoine.bien b ON b.id = p.bien_id
  LEFT JOIN supervision.inventaire_poste inv ON inv.poste_id = p.id`;

/** Une machine qui n'a rien envoyé depuis 7 jours est signalée « silencieuse ». */
const SILENCE_MS = 7 * 24 * 3600_000;

function versPoste(p: LignePoste): PosteSupervise {
  return {
    id: p.id,
    nomMachine: p.nom_machine,
    numeroSerie: p.numero_serie,
    fabricant: p.fabricant,
    modele: p.modele,
    systeme: p.systeme,
    versionAgent: p.version_agent,
    etat: p.etat,
    bien:
      p.bien_id && p.code_bien ? { id: p.bien_id, code: p.code_bien, libelle: p.libelle_bien ?? '' } : null,
    rattachement: p.rattachement,
    inscritLe: p.inscrit_le.toISOString(),
    dernierReleveLe: iso(p.dernier_releve_le),
    derniereAdresseIp: p.derniere_adresse_ip,
    silencieux:
      !p.revoque_le && (!p.dernier_releve_le || Date.now() - p.dernier_releve_le.getTime() > SILENCE_MS),
    alertesOuvertes: p.alertes_ouvertes,
    retire: !!p.revoque_le,
    typeMateriel: p.type_materiel,
    inventaireDemande: !p.revoque_le && p.inventaire_attendu,
    horsPatrimoine:
      p.hors_patrimoine_motif && p.hors_patrimoine_le
        ? { motif: p.hors_patrimoine_motif, le: p.hors_patrimoine_le.toISOString() }
        : null,
  };
}

/** Relier une machine à un bien efface la décision « hors patrimoine » (le bien a tranché). */
function SANS_DECISION_SI(bienParam: string): string {
  return ['hors_patrimoine_motif', 'hors_patrimoine_le', 'hors_patrimoine_par']
    .map((c) => `${c} = CASE WHEN ${bienParam}::uuid IS NULL THEN ${c} END`)
    .join(', ');
}
