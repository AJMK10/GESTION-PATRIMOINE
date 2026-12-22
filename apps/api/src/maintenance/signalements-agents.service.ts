import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { urlMobile } from '../socle/plateforme.js';
import { type ContexteTrace, JournalService } from '../socle/audit/journal.service.js';
import { BaseDeDonnees } from '../socle/base-de-donnees.service.js';
import { DocumentsService } from '../socle/documents/documents.service.js';
import { NotificationsService } from '../socle/notifications/notifications.service.js';
import { NumerotationService } from '../socle/numerotation/numerotation.service.js';
import { lienSignalementOrganisation } from './lien-signalement.js';

/** Auteur technique des signalements envoyés sans compte. */
const DECLARANT_SANS_COMPTE = '00000000-0000-0000-0000-000000000000';

export const NATURES_SIGNALEMENT = ['PANNE', 'CASSE', 'VOL', 'DANGER', 'AUTRE', 'SUGGESTION'] as const;
export type NatureSignalement = (typeof NATURES_SIGNALEMENT)[number];
export const STATUTS_SUGGESTION = ['RECU', 'LU', 'RETENU', 'CLASSE'] as const;
export type StatutSuggestion = (typeof STATUTS_SUGGESTION)[number];

const LIBELLES_NATURE: Record<NatureSignalement, string> = {
  PANNE: 'Panne',
  CASSE: 'Casse',
  VOL: 'Vol ou disparition',
  DANGER: 'Danger',
  AUTRE: 'Problème',
  SUGGESTION: 'Suggestion',
};

/** Au plus ce nombre de signalements par bien et par heure (contre les abus). */
const MAX_PAR_BIEN_HEURE = 5;
/** Au plus ce nombre de suggestions par organisation et par heure. */
const MAX_SUGGESTIONS_HEURE = 30;
const MIMES_PHOTO = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_OCTETS_PHOTO = 8 * 1024 * 1024;

export type CibleSignalement = {
  organisation: string;
  /** Clé de l'organisation : l'application la garde pour les suggestions générales. */
  organisationJeton: string;
  actif: boolean;
  bien: { code: string; libelle: string; enService: boolean } | null;
};

export type EnvoiSignalement = {
  nature: NatureSignalement;
  description: string;
  urgence: 'NORMALE' | 'HAUTE';
  nom?: string;
  contact?: string;
};

export type PhotoSignalement = { fichier: Buffer; typeMime: string; nomFichier: string };

export type SuiviSignalement = {
  suivi: string;
  numero: string;
  nature: NatureSignalement;
  etat: 'RECU' | 'LU' | 'RETENU' | 'CLASSE' | 'PRIS_EN_CHARGE' | 'TRAITE' | 'REJETE';
  creeLe: string;
  bien: string | null;
  organisation: string;
};

export type SignalementAgent = {
  id: string;
  numero: string;
  nature: NatureSignalement;
  description: string;
  urgence: 'NORMALE' | 'HAUTE';
  nomDeclarant: string | null;
  contactDeclarant: string | null;
  statut: StatutSuggestion;
  etat: SuiviSignalement['etat'];
  bien: { id: string; code: string; libelle: string } | null;
  demandeIntervention: { id: string; numero: string | null; statut: string } | null;
  photoDocumentId: string | null;
  creeLe: string;
  version: number;
};

export type PageSignalementsAgents = {
  donnees: SignalementAgent[];
  page: number;
  taille: number;
  total: number;
  nonLus: number;
};

export type ReglageSignalement = { actif: boolean; lienAffiche: string; organisation: string };

const ETAT_SQL = `CASE
    WHEN s.nature = 'SUGGESTION' THEN s.statut
    WHEN di.statut IN ('REJETEE', 'ANNULEE') THEN 'REJETE'
    WHEN di.statut = 'CONVERTIE' AND ot.statut = 'CLOTURE' THEN 'TRAITE'
    WHEN di.statut = 'CONVERTIE' AND ot.statut IN ('ANNULE', 'REJETE') THEN 'REJETE'
    WHEN di.statut = 'CONVERTIE' THEN 'PRIS_EN_CHARGE'
    ELSE 'RECU'
  END`;

function empreinte(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

/**
 * Signalement sans compte : n'importe quel agent qui scanne l'étiquette d'un bien (ou l'affiche d'un
 * service) signale une panne, un problème ou fait une suggestion. Les problèmes deviennent des
 * demandes d'intervention pour la maintenance ; les suggestions vont à la boîte à suggestions.
 * Sans compte, on ne révèle que le nom du bien, son code et l'organisation.
 */
@Injectable()
export class SignalementsAgentsService {
  private readonly journalLog = new Logger(SignalementsAgentsService.name);

  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(NumerotationService) private readonly numeros: NumerotationService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
  ) {}

  private async resoudre(jeton: string): Promise<{
    entiteId: string;
    organisation: string;
    organisationJeton: string;
    actif: boolean;
    bienId: string | null;
    code: string | null;
    libelle: string | null;
    enService: boolean | null;
  }> {
    if (!/^[0-9a-f]{32}$/.test(jeton)) {
      throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Étiquette inconnue.');
    }
    // La fonction (SECURITY DEFINER) retrouve l'organisation sans ouvrir ses données : contexte vide.
    const r = await this.base.avecEntites([], (client) =>
      client.query<{
        entite_id: string;
        organisation: string;
        actif: boolean;
        jeton_organisation: string;
        bien_id: string | null;
        code_bien: string | null;
        libelle_bien: string | null;
        en_service: boolean | null;
      }>(`SELECT * FROM maintenance.signalement_cible($1)`, [jeton]),
    );
    const l = r.rows[0];
    if (!l) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Étiquette inconnue.');
    return {
      entiteId: l.entite_id,
      organisation: l.organisation,
      organisationJeton: l.jeton_organisation,
      actif: l.actif,
      bienId: l.bien_id,
      code: l.code_bien,
      libelle: l.libelle_bien,
      enService: l.en_service,
    };
  }

  async cible(jeton: string): Promise<CibleSignalement> {
    const c = await this.resoudre(jeton);
    return {
      organisation: c.organisation,
      organisationJeton: c.organisationJeton,
      actif: c.actif,
      bien:
        c.bienId && c.code && c.libelle
          ? { code: c.code, libelle: c.libelle, enService: c.enService !== false }
          : null,
    };
  }

  async signaler(
    jeton: string,
    envoi: EnvoiSignalement,
    photo: PhotoSignalement | null,
    contexte: ContexteTrace,
  ): Promise<{ numero: string; suivi: string; photoEnregistree: boolean }> {
    const c = await this.resoudre(jeton);
    if (!c.actif) {
      throw new ErreurMetier(
        'ACCES_REFUSE',
        `${c.organisation} n'accepte pas les signalements sans compte. Adressez-vous au service du patrimoine.`,
      );
    }
    const suggestion = envoi.nature === 'SUGGESTION';
    if (!suggestion && !c.bienId) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        "Pour signaler un problème, scannez l'étiquette du bien concerné.",
      );
    }
    if (c.bienId && c.enService === false) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        "Ce bien n'est plus en service : il ne peut plus être signalé.",
      );
    }
    if (photo) {
      if (!MIMES_PHOTO.has(photo.typeMime)) {
        throw new ErreurMetier('FICHIER_REFUSE', 'La photo doit être une image JPEG, PNG ou WebP.');
      }
      if (photo.fichier.length === 0 || photo.fichier.length > MAX_OCTETS_PHOTO) {
        throw new ErreurMetier('FICHIER_REFUSE', 'Photo absente ou trop lourde (8 Mo au maximum).');
      }
    }
    const suivi = randomBytes(16).toString('hex');
    const id = randomUUID();
    const numero = await this.base.avecEntites([c.entiteId], async (client) => {
      await this.limiterDebit(client, c.entiteId, c.bienId, suggestion);
      const annee = new Date().getFullYear().toString();
      const entite = await client.query<{ code: string }>(
        `SELECT code FROM referentiel.entite WHERE id = $1`,
        [c.entiteId],
      );
      const codeEntite = entite.rows[0]!.code;
      const seq = await this.numeros.prochain(client, c.entiteId, 'SIG', annee);
      const numeroSignalement = `SIG-${codeEntite}-${annee}-${seq.padStart(6, '0')}`;
      await client.query(
        `INSERT INTO maintenance.signalement_agent
           (id, entite_id, numero, nature, bien_id, description, urgence, nom_declarant,
            contact_declarant, empreinte_suivi, cree_par)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          id,
          c.entiteId,
          numeroSignalement,
          envoi.nature,
          c.bienId,
          envoi.description,
          envoi.urgence,
          envoi.nom ?? null,
          envoi.contact ?? null,
          empreinte(suivi),
          DECLARANT_SANS_COMPTE,
        ],
      );
      const declarant = [envoi.nom, envoi.contact].filter(Boolean).join(' — ');
      if (!suggestion) {
        const diId = randomUUID();
        const seqDi = await this.numeros.prochain(client, c.entiteId, 'DI', annee);
        const numeroDi = `DI-${codeEntite}-${annee}-${seqDi.padStart(6, '0')}`;
        const description = `${envoi.description}\n\nSignalé sans compte (${numeroSignalement})${
          declarant ? ` par ${declarant}` : ''
        }.`;
        await client.query(
          `INSERT INTO maintenance.demande_intervention
             (id, entite_id, numero, bien_id, libelle, description, urgence, statut, demandeur_id,
              cree_par, version, signalement_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'OUVERTE',$8,$8,1,$9)`,
          [
            diId,
            c.entiteId,
            numeroDi,
            c.bienId,
            `${LIBELLES_NATURE[envoi.nature]} signalée par un agent`.slice(0, 200),
            description.slice(0, 4000),
            envoi.urgence === 'HAUTE' ? 'HAUTE' : 'NORMALE',
            DECLARANT_SANS_COMPTE,
            id,
          ],
        );
        await client.query(
          `UPDATE maintenance.signalement_agent SET demande_intervention_id = $2 WHERE id = $1`,
          [id, diId],
        );
        await this.notifications.notifierPermission(client, {
          entiteId: c.entiteId,
          permissionCode: 'ordre-travail:lire',
          typeEvenement: 'TACHE_A_TRAITER',
          titre: `${LIBELLES_NATURE[envoi.nature]} signalée par un agent`,
          message: `« ${c.libelle} » (${c.code}) : ${envoi.description}`.slice(0, 500),
          objetType: 'bien',
          objetId: c.bienId,
          priorite: envoi.urgence === 'HAUTE' ? 'HAUTE' : 'NORMALE',
          creePar: DECLARANT_SANS_COMPTE,
          evenementCle: id,
        });
      } else {
        await this.notifications.notifierPermission(client, {
          entiteId: c.entiteId,
          permissionCode: 'signalement-agent:lire',
          typeEvenement: 'INFORMATION',
          titre: 'Nouvelle suggestion',
          message: `${c.libelle ? `« ${c.libelle} » : ` : ''}${envoi.description}`.slice(0, 500),
          objetType: c.bienId ? 'bien' : null,
          objetId: c.bienId,
          priorite: 'BASSE',
          creePar: DECLARANT_SANS_COMPTE,
          evenementCle: id,
        });
      }
      await this.journal.insererCreation(
        client,
        c.entiteId,
        DECLARANT_SANS_COMPTE,
        'signalement-agent',
        id,
        { numero: numeroSignalement, nature: envoi.nature, bienId: c.bienId, urgence: envoi.urgence },
        contexte,
      );
      return numeroSignalement;
    });

    let photoEnregistree = false;
    if (photo) {
      try {
        const { document } = await this.documents.deposer(
          c.entiteId,
          DECLARANT_SANS_COMPTE,
          {
            objetType: 'SIGNALEMENT',
            objetId: id,
            typeDocument: 'PHOTO',
            titre: `Photo du signalement ${numero}`,
            fichier: photo.fichier,
            nomFichier: photo.nomFichier,
            typeMime: photo.typeMime,
          },
          randomUUID(),
          contexte,
        );
        await this.base.avecEntites([c.entiteId], (client) =>
          client.query(`UPDATE maintenance.signalement_agent SET photo_document_id = $2 WHERE id = $1`, [
            id,
            document.id,
          ]),
        );
        photoEnregistree = true;
      } catch (erreur) {
        // Le signalement reste enregistré : seule la photo manque.
        this.journalLog.warn(`Photo du signalement ${numero} non enregistrée : ${String(erreur)}`);
      }
    }
    return { numero, suivi, photoEnregistree };
  }

  private async limiterDebit(
    client: PoolClient,
    entiteId: string,
    bienId: string | null,
    suggestion: boolean,
  ): Promise<void> {
    if (bienId) {
      const n = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM maintenance.signalement_agent
         WHERE bien_id = $1 AND cree_le > now() - interval '1 hour'`,
        [bienId],
      );
      if (Number(n.rows[0]!.n) >= MAX_PAR_BIEN_HEURE) {
        throw new ErreurMetier(
          'LIMITE_DE_DEBIT_ATTEINTE',
          'Ce bien a déjà été signalé plusieurs fois dans l’heure : la maintenance est prévenue.',
        );
      }
    }
    if (suggestion) {
      const n = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM maintenance.signalement_agent
         WHERE entite_id = $1 AND nature = 'SUGGESTION' AND cree_le > now() - interval '1 hour'`,
        [entiteId],
      );
      if (Number(n.rows[0]!.n) >= MAX_SUGGESTIONS_HEURE) {
        throw new ErreurMetier(
          'LIMITE_DE_DEBIT_ATTEINTE',
          'Trop de suggestions reçues : réessayez plus tard.',
        );
      }
    }
  }

  async suivi(codes: readonly string[]): Promise<SuiviSignalement[]> {
    const valides = [...new Set(codes.filter((c) => /^[0-9a-f]{32}$/.test(c)))].slice(0, 100);
    if (valides.length === 0) return [];
    const parEmpreinte = new Map(valides.map((c) => [empreinte(c), c]));
    const r = await this.base.avecEntites([], (client) =>
      client.query<{
        empreinte: string;
        numero: string;
        nature: NatureSignalement;
        etat: SuiviSignalement['etat'];
        cree_le: Date;
        libelle_bien: string | null;
        organisation: string;
      }>(`SELECT * FROM maintenance.signalement_suivi($1::text[])`, [[...parEmpreinte.keys()]]),
    );
    return r.rows.map((l) => ({
      suivi: parEmpreinte.get(l.empreinte.trim()) ?? '',
      numero: l.numero,
      nature: l.nature,
      etat: l.etat,
      creeLe: l.cree_le.toISOString(),
      bien: l.libelle_bien,
      organisation: l.organisation,
    }));
  }

  // ---------------------------------------------------------------------------------------------
  // Côté organisation (utilisateurs connectés)
  // ---------------------------------------------------------------------------------------------

  async lister(
    entiteId: string,
    page: number,
    taille: number,
    filtres: { type?: 'PROBLEMES' | 'SUGGESTIONS'; statut?: StatutSuggestion },
  ): Promise<PageSignalementsAgents> {
    return this.base.avecEntites([entiteId], async (client) => {
      const clauses = ['s.entite_id = $1'];
      const vals: unknown[] = [entiteId];
      if (filtres.type === 'SUGGESTIONS') clauses.push(`s.nature = 'SUGGESTION'`);
      if (filtres.type === 'PROBLEMES') clauses.push(`s.nature <> 'SUGGESTION'`);
      if (filtres.statut) {
        vals.push(filtres.statut);
        clauses.push(`s.statut = $${vals.length}`);
      }
      const where = clauses.join(' AND ');
      const total = await client.query<{ n: string; non_lus: string }>(
        `SELECT count(*)::text AS n,
                (SELECT count(*) FROM maintenance.signalement_agent x
                 WHERE x.entite_id = $1 AND x.nature = 'SUGGESTION' AND x.statut = 'RECU')::text AS non_lus
         FROM maintenance.signalement_agent s WHERE ${where}`,
        vals,
      );
      vals.push(taille, (page - 1) * taille);
      const r = await client.query<Record<string, unknown>>(
        `SELECT s.*, ${ETAT_SQL} AS etat, b.code_bien, b.libelle AS libelle_bien,
                di.numero AS numero_di, di.statut AS statut_di
         FROM maintenance.signalement_agent s
         LEFT JOIN patrimoine.bien b ON b.id = s.bien_id
         LEFT JOIN maintenance.demande_intervention di ON di.id = s.demande_intervention_id
         LEFT JOIN maintenance.ordre_travail ot ON ot.id = di.ordre_travail_id
         WHERE ${where}
         ORDER BY s.cree_le DESC
         LIMIT $${vals.length - 1} OFFSET $${vals.length}`,
        vals,
      );
      return {
        donnees: r.rows.map((l) => this.vue(l)),
        page,
        taille,
        total: Number(total.rows[0]!.n),
        nonLus: Number(total.rows[0]!.non_lus),
      };
    });
  }

  private vue(l: Record<string, unknown>): SignalementAgent {
    return {
      id: String(l['id']),
      numero: String(l['numero']),
      nature: l['nature'] as NatureSignalement,
      description: String(l['description']),
      urgence: l['urgence'] as 'NORMALE' | 'HAUTE',
      nomDeclarant: (l['nom_declarant'] as string | null) ?? null,
      contactDeclarant: (l['contact_declarant'] as string | null) ?? null,
      statut: l['statut'] as StatutSuggestion,
      etat: l['etat'] as SuiviSignalement['etat'],
      bien: l['bien_id']
        ? { id: String(l['bien_id']), code: String(l['code_bien']), libelle: String(l['libelle_bien']) }
        : null,
      demandeIntervention: l['demande_intervention_id']
        ? {
            id: String(l['demande_intervention_id']),
            numero: (l['numero_di'] as string | null) ?? null,
            statut: String(l['statut_di']),
          }
        : null,
      photoDocumentId: (l['photo_document_id'] as string | null) ?? null,
      creeLe: (l['cree_le'] as Date).toISOString(),
      version: Number(l['version']),
    };
  }

  async changerStatut(
    entiteId: string,
    id: string,
    statut: StatutSuggestion,
    version: number,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<SignalementAgent> {
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await client.query<{ nature: string; statut: string; version: number }>(
        `SELECT nature, statut, version FROM maintenance.signalement_agent WHERE entite_id = $1 AND id = $2`,
        [entiteId, id],
      );
      const a = avant.rows[0];
      if (!a) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Signalement introuvable.');
      if (a.nature !== 'SUGGESTION') {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          'Un problème se traite depuis sa demande d’intervention (Maintenance).',
        );
      }
      if (a.version !== version) {
        throw new ErreurMetier(
          'CONFLIT_DE_VERSION',
          'Cette suggestion a été modifiée entre-temps : rechargez.',
        );
      }
      await client.query(
        `UPDATE maintenance.signalement_agent
         SET statut = $3, version = version + 1, modifie_le = now(), modifie_par = $4
         WHERE entite_id = $1 AND id = $2`,
        [entiteId, id, statut, utilisateurId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'signalement-agent',
        id,
        { statut: a.statut },
        { statut },
        contexte,
      );
      const r = await client.query<Record<string, unknown>>(
        `SELECT s.*, ${ETAT_SQL} AS etat, b.code_bien, b.libelle AS libelle_bien,
                di.numero AS numero_di, di.statut AS statut_di
         FROM maintenance.signalement_agent s
         LEFT JOIN patrimoine.bien b ON b.id = s.bien_id
         LEFT JOIN maintenance.demande_intervention di ON di.id = s.demande_intervention_id
         LEFT JOIN maintenance.ordre_travail ot ON ot.id = di.ordre_travail_id
         WHERE s.id = $1`,
        [id],
      );
      return this.vue(r.rows[0]!);
    });
  }

  async reglage(entiteId: string): Promise<ReglageSignalement> {
    return this.base.avecEntites([entiteId], async (client) => {
      const r = await client.query<{
        signalement_public_actif: boolean;
        jeton_public: string;
        raison_sociale: string;
      }>(
        `SELECT signalement_public_actif, jeton_public, raison_sociale FROM referentiel.entite WHERE id = $1`,
        [entiteId],
      );
      const l = r.rows[0];
      if (!l) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Organisation introuvable.');
      return {
        actif: l.signalement_public_actif,
        lienAffiche: lienSignalementOrganisation(urlMobile(), l.jeton_public),
        organisation: l.raison_sociale,
      };
    });
  }

  async regler(
    entiteId: string,
    actif: boolean,
    utilisateurId: string,
    contexte: ContexteTrace,
  ): Promise<ReglageSignalement> {
    await this.base.avecEntites([entiteId], async (client) => {
      const avant = await client.query<{ actif: boolean }>(
        `SELECT signalement_public_actif AS actif FROM referentiel.entite WHERE id = $1`,
        [entiteId],
      );
      await client.query(
        `UPDATE referentiel.entite SET signalement_public_actif = $2, modifie_le = now(), modifie_par = $3
         WHERE id = $1`,
        [entiteId, actif, utilisateurId],
      );
      await this.journal.insererModification(
        client,
        entiteId,
        utilisateurId,
        'entite',
        entiteId,
        { signalementSansCompte: avant.rows[0]?.actif ?? null },
        { signalementSansCompte: actif },
        contexte,
      );
    });
    return this.reglage(entiteId);
  }
}
