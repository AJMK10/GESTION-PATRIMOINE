import { Inject, Injectable, Logger } from '@nestjs/common';
import type { CleApi, CleApiCreee, CreationCleApi, DroitCleApi } from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { type ContexteTrace, JournalService } from '../audit/journal.service.js';
import { SessionService } from '../authentification/session.service.js';
import { BaseDeDonnees } from '../base-de-donnees.service.js';
import { type Acteur, aLaPermission } from '../identite/acteur.js';
import { IdentiteService } from '../identite/identite.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { droitDeLecture, droitOuvertAuxCles } from './droits-cle.js';
import {
  adresseAutorisee,
  analyserCle,
  empreinteCle,
  genererCle,
  memeEmpreinte,
  normaliserPlage,
} from './format-cle.js';

export const PERMISSION_GERER_CLES = 'cle-api:gerer';
/** Durées proposées : une clé expire toujours, au plus tard un an après sa création. */
export const DUREES_CLE_JOURS = [30, 90, 180, 365] as const;
export const CLES_ACTIVES_MAX = 25;
const ADRESSES_MAX = 20;
/** Délai minimal entre deux enregistrements de l'usage d'une clé (limite les écritures). */
const INTERVALLE_USAGE_MS = 60_000;
/** Empreinte de comparaison quand le préfixe est inconnu : même travail, même durée. */
const EMPREINTE_LEURRE = Buffer.alloc(32);

type MotifRefus =
  'FORME' | 'INCONNUE' | 'REVOQUEE' | 'EXPIREE' | 'ADRESSE' | 'CREATEUR_INACTIF' | 'DROIT_RETIRE';

const MESSAGES_REFUS: Record<MotifRefus, string> = {
  FORME: 'Clé d’accès refusée.',
  INCONNUE: 'Clé d’accès refusée.',
  REVOQUEE: 'Cette clé d’accès a été révoquée : demandez-en une nouvelle à l’administrateur.',
  EXPIREE: 'Cette clé d’accès a expiré : demandez-en une nouvelle à l’administrateur.',
  ADRESSE: 'Cette clé d’accès ne peut pas être utilisée depuis cette adresse IP.',
  CREATEUR_INACTIF:
    'Cette clé d’accès ne fonctionne plus : le compte qui l’a créée n’est plus actif dans l’organisation.',
  DROIT_RETIRE:
    'Cette clé d’accès ne fonctionne plus : le compte qui l’a créée ne peut plus gérer les clés, ou l’offre ne comprend plus l’API.',
};

interface LigneVerification {
  id: string;
  entite_id: string;
  libelle: string;
  empreinte: Buffer;
  permissions: string[];
  adresses_autorisees: string[];
  expire_le: Date;
  revoquee_le: Date | null;
  createur_id: string;
  identifiant_createur: string | null;
}

interface LigneCle {
  id: string;
  libelle: string;
  prefixe: string;
  permissions: string[];
  adresses_autorisees: string[];
  expire_le: Date;
  cree_le: Date;
  cree_par: string;
  createur: string | null;
  revoquee_le: Date | null;
  revoquee_par: string | null;
  revocateur: string | null;
  motif_revocation: string | null;
  derniere_utilisation_le: Date | null;
  derniere_adresse_ip: string | null;
  nombre_utilisations: string;
}

const COLONNES_CLE = `
  c.id, c.libelle, c.prefixe, c.permissions, c.adresses_autorisees::text[] AS adresses_autorisees,
  c.expire_le, c.cree_le, c.cree_par, ac.prenoms || ' ' || ac.nom AS createur,
  c.revoquee_le, c.revoquee_par, ar.prenoms || ' ' || ar.nom AS revocateur, c.motif_revocation,
  c.derniere_utilisation_le, host(c.derniere_adresse_ip) AS derniere_adresse_ip,
  c.nombre_utilisations::text AS nombre_utilisations
  FROM identite.cle_api c
  LEFT JOIN identite.utilisateur uc ON uc.id = c.cree_par
  LEFT JOIN referentiel.agent ac ON ac.id = uc.agent_id
  LEFT JOIN identite.utilisateur ur ON ur.id = c.revoquee_par
  LEFT JOIN referentiel.agent ar ON ar.id = ur.agent_id`;

function versDto(l: LigneCle, maintenant = new Date()): CleApi {
  const statut: CleApi['statut'] = l.revoquee_le
    ? 'REVOQUEE'
    : l.expire_le.getTime() <= maintenant.getTime()
      ? 'EXPIREE'
      : 'ACTIVE';
  return {
    id: l.id,
    libelle: l.libelle,
    prefixe: l.prefixe,
    apercu: `sigp_${l.prefixe}_…`,
    permissions: [...l.permissions].sort(),
    adressesAutorisees: l.adresses_autorisees,
    statut,
    expireLe: l.expire_le.toISOString(),
    creeLe: l.cree_le.toISOString(),
    creePar: { id: l.cree_par, nomComplet: l.createur ?? '—' },
    revoqueeLe: l.revoquee_le?.toISOString() ?? null,
    revoqueePar: l.revoquee_par ? { id: l.revoquee_par, nomComplet: l.revocateur ?? '—' } : null,
    motifRevocation: l.motif_revocation,
    derniereUtilisationLe: l.derniere_utilisation_le?.toISOString() ?? null,
    derniereAdresseIp: l.derniere_adresse_ip,
    nombreUtilisations: Number(l.nombre_utilisations),
  };
}

/**
 * Clés d'accès à l'API (matrice n° 48) : création, révocation, et vérification à chaque appel
 * d'un logiciel tiers. La clé agit au nom de la personne qui l'a créée, sur une seule entité,
 * avec au plus les droits de la clé ET ceux que cette personne détient encore au moment de l'appel.
 */
@Injectable()
export class ClesApiService {
  private readonly traces = new Logger('ClesApi');
  /** Appels pas encore enregistrés, par clé (l'usage est écrit au plus une fois par minute). */
  private readonly usages = new Map<string, { appels: number; ecritLe: number }>();

  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(IdentiteService) private readonly identite: IdentiteService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  // —— Vérification d'une clé présentée ——

  async authentifier(cle: string, trace: ContexteTrace): Promise<Acteur> {
    const forme = analyserCle(cle);
    if (!forme) return this.refuser('FORME', null, null, trace);

    const ligne = (
      await this.base.avecEntites([], (client) =>
        client.query<LigneVerification>(
          `SELECT id, entite_id, libelle, empreinte, permissions, adresses_autorisees::text[] AS adresses_autorisees,
                  expire_le, revoquee_le, createur_id, identifiant_createur
           FROM identite.cle_api_a_verifier($1)`,
          [forme.prefixe],
        ),
      )
    ).rows[0];
    const recue = empreinteCle(cle);
    if (!memeEmpreinte(ligne?.empreinte ?? EMPREINTE_LEURRE, recue) || !ligne) {
      return this.refuser('INCONNUE', forme.prefixe, null, trace);
    }
    if (ligne.revoquee_le) return this.refuser('REVOQUEE', forme.prefixe, ligne, trace);
    if (ligne.expire_le.getTime() <= Date.now()) return this.refuser('EXPIREE', forme.prefixe, ligne, trace);
    if (!adresseAutorisee(trace.adresseIp, ligne.adresses_autorisees)) {
      return this.refuser('ADRESSE', forme.prefixe, ligne, trace);
    }

    let createur: Acteur;
    try {
      if (!ligne.identifiant_createur) throw new Error('identifiant absent');
      createur = await this.identite.resoudre(ligne.identifiant_createur);
    } catch {
      return this.refuser('CREATEUR_INACTIF', forme.prefixe, ligne, trace);
    }
    const entite = createur.entites.find((e) => e.id === ligne.entite_id);
    if (!entite) return this.refuser('CREATEUR_INACTIF', forme.prefixe, ligne, trace);
    // Le créateur rétrogradé, ou l'offre sans le module API : la clé cesse aussitôt de fonctionner.
    if (!aLaPermission(createur, PERMISSION_GERER_CLES, entite.id)) {
      return this.refuser('DROIT_RETIRE', forme.prefixe, ligne, trace);
    }

    const accordees = new Set(ligne.permissions);
    const acteur: Acteur = {
      utilisateurId: createur.utilisateurId,
      agentId: createur.agentId,
      identifiant: createur.identifiant,
      nomComplet: createur.nomComplet,
      email: createur.email,
      profils: createur.profils,
      entites: [entite],
      derniereEntiteId: entite.id,
      permissions: createur.permissions.filter(
        (p) => p.entiteId === entite.id && accordees.has(p.permission) && droitOuvertAuxCles(p.permission),
      ),
      mfaExigee: false,
      modulesParEntite: { [entite.id]: createur.modulesParEntite?.[entite.id] ?? null },
      offreParEntite: { [entite.id]: createur.offreParEntite?.[entite.id] ?? null },
      cleApi: { id: ligne.id, prefixe: forme.prefixe, libelle: ligne.libelle },
    };

    // Trace de connexion : une par clé et par heure, comme une session ouverte.
    if (await this.sessions.reserver(`cle-api:${ligne.id}`, 3600)) {
      await this.journal.tracerConnexion(
        'CONNEXION',
        `sigp_${forme.prefixe}`,
        createur.utilisateurId,
        entite.id,
        trace,
        false,
        { cleApi: ligne.id, libelle: ligne.libelle },
      );
    }
    this.noterUsage(ligne.id, entite.id, trace.adresseIp);
    return acteur;
  }

  private async refuser(
    motif: MotifRefus,
    prefixe: string | null,
    ligne: LigneVerification | null,
    trace: ContexteTrace,
  ): Promise<never> {
    // Jamais la clé dans le journal : seulement son identifiant public.
    await this.journal
      .tracerConnexion(
        'ECHEC_CONNEXION',
        prefixe ? `sigp_${prefixe}` : 'clé d’accès mal formée',
        ligne?.createur_id ?? null,
        ligne?.entite_id ?? null,
        trace,
        false,
        { cleApi: ligne?.id ?? null, motif },
      )
      .catch((e: unknown) => this.traces.warn(`Refus de clé non journalisé : ${String(e)}`));
    throw new ErreurMetier('NON_AUTHENTIFIE', MESSAGES_REFUS[motif], {
      complements: { motifCle: motif },
    });
  }

  private noterUsage(id: string, entiteId: string, adresse: string | null): void {
    const usage = this.usages.get(id) ?? { appels: 0, ecritLe: 0 };
    usage.appels += 1;
    this.usages.set(id, usage);
    if (Date.now() - usage.ecritLe < INTERVALLE_USAGE_MS) return;
    const appels = usage.appels;
    usage.appels = 0;
    usage.ecritLe = Date.now();
    void this.base
      .avecEntites([entiteId], (client) =>
        client.query(
          `UPDATE identite.cle_api
           SET derniere_utilisation_le = now(), derniere_adresse_ip = $3::inet,
               nombre_utilisations = nombre_utilisations + $4
           WHERE id = $1 AND entite_id = $2`,
          [id, entiteId, adresse, appels],
        ),
      )
      .catch((e: unknown) => this.traces.warn(`Usage de la clé non enregistré : ${String(e)}`));
  }

  // —— Gestion par l'administrateur ——

  /** Droits que l'administrateur peut confier à une clé : les siens, hors décisions et administration. */
  async droitsPossibles(acteur: Acteur, entiteId: string): Promise<DroitCleApi[]> {
    const codes = [
      ...new Set(
        acteur.permissions
          .filter((p) => p.entiteId === entiteId && droitOuvertAuxCles(p.permission))
          .map((p) => p.permission),
      ),
    ];
    if (codes.length === 0) return [];
    const libelles = await this.base.avecEntites([entiteId], (client) =>
      client.query<{ code: string; libelle: string }>(
        `SELECT code, libelle FROM identite.permission WHERE code = ANY ($1::text[])`,
        [codes],
      ),
    );
    const parCode = new Map(libelles.rows.map((l) => [l.code, l.libelle]));
    return codes
      .map((code) => ({ code, libelle: parCode.get(code) ?? code, lecture: droitDeLecture(code) }))
      .sort((a, b) => a.code.localeCompare(b.code));
  }

  async lister(entiteId: string): Promise<CleApi[]> {
    const lignes = await this.base.avecEntites([entiteId], (client) =>
      client.query<LigneCle>(
        `SELECT ${COLONNES_CLE}
         WHERE c.entite_id = $1
         ORDER BY (c.revoquee_le IS NULL AND c.expire_le > now()) DESC, c.cree_le DESC`,
        [entiteId],
      ),
    );
    const maintenant = new Date();
    return lignes.rows.map((l) => versDto(l, maintenant));
  }

  async creer(
    acteur: Acteur,
    entiteId: string,
    demande: CreationCleApi,
    contexte: ContexteTrace,
  ): Promise<CleApiCreee> {
    const libelle = typeof demande.libelle === 'string' ? demande.libelle.trim() : '';
    if (libelle.length < 3 || libelle.length > 80) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'Donnez à la clé un nom de 3 à 80 caractères (ex. « ERP Sage »).',
      );
    }
    if (!DUREES_CLE_JOURS.includes(demande.dureeJours as (typeof DUREES_CLE_JOURS)[number])) {
      throw new ErreurMetier(
        'REQUETE_INVALIDE',
        'Durée de validité à choisir parmi 30, 90, 180 ou 365 jours.',
      );
    }
    const demandees = Array.isArray(demande.permissions) ? [...new Set(demande.permissions)] : [];
    if (demandees.length === 0) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Cochez au moins un droit pour la clé.');
    }
    const possibles = new Set((await this.droitsPossibles(acteur, entiteId)).map((d) => d.code));
    const refuses = demandees.filter((p) => typeof p !== 'string' || !possibles.has(p));
    if (refuses.length > 0) {
      throw new ErreurMetier(
        'ACCES_REFUSE',
        `Droits impossibles à confier à une clé : ${refuses.join(', ')}. Une clé n’a jamais plus de droits que vous, ni de droit de validation ou d’administration.`,
      );
    }
    const brutes = Array.isArray(demande.adressesAutorisees) ? demande.adressesAutorisees : [];
    if (brutes.length > ADRESSES_MAX) {
      throw new ErreurMetier('REQUETE_INVALIDE', `${ADRESSES_MAX} adresses IP au plus par clé.`);
    }
    const adresses: string[] = [];
    for (const brute of brutes) {
      const plage = typeof brute === 'string' ? normaliserPlage(brute) : null;
      if (!plage) {
        throw new ErreurMetier(
          'REQUETE_INVALIDE',
          `Adresse IP non reconnue : « ${String(brute)} » (ex. 41.207.12.5 ou 41.207.12.0/24).`,
        );
      }
      adresses.push(plage);
    }

    const generee = genererCle();
    const dto = await this.base.avecEntites([entiteId], async (client) => {
      // Verrou par entité : deux créations simultanées ne dépassent pas la limite.
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('cle-api:' || $1))`, [entiteId]);
      const actives = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM identite.cle_api
         WHERE entite_id = $1 AND revoquee_le IS NULL AND expire_le > now()`,
        [entiteId],
      );
      if (Number(actives.rows[0]?.n ?? 0) >= CLES_ACTIVES_MAX) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          `${CLES_ACTIVES_MAX} clés actives au plus : révoquez celles qui ne servent plus.`,
        );
      }
      const insere = await client.query<{ id: string }>(
        `INSERT INTO identite.cle_api
           (entite_id, libelle, prefixe, empreinte, permissions, adresses_autorisees, expire_le, cree_par)
         VALUES ($1, $2, $3, $4, $5::text[],
                 (SELECT coalesce(array_agg(network(a::inet)), '{}') FROM unnest($6::text[]) AS a),
                 now() + make_interval(days => $7), $8)
         RETURNING id`,
        [
          entiteId,
          libelle,
          generee.prefixe,
          generee.empreinte,
          demandees.sort(),
          adresses,
          demande.dureeJours,
          acteur.utilisateurId,
        ],
      );
      const cree = await this.lire(client, entiteId, insere.rows[0]!.id);
      await this.journal.insererCreation(
        client,
        entiteId,
        acteur.utilisateurId,
        'cle-api',
        cree.id,
        sansUsage(cree),
        contexte,
      );
      await this.prevenirAdministrateurs(client, acteur, entiteId, cree, 'CLE_API_CREEE');
      return cree;
    });
    return { cleApi: dto, cle: generee.cle };
  }

  async revoquer(
    acteur: Acteur,
    entiteId: string,
    id: string,
    motif: string | null,
    contexte: ContexteTrace,
  ): Promise<CleApi> {
    const texte = motif?.trim() ? motif.trim().slice(0, 300) : null;
    return this.base.avecEntites([entiteId], async (client) => {
      const avant = await this.lire(client, entiteId, id, true);
      if (avant.statut === 'REVOQUEE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Cette clé est déjà révoquée.');
      }
      await client.query(
        `UPDATE identite.cle_api
         SET revoquee_le = now(), revoquee_par = $3, motif_revocation = $4
         WHERE id = $1 AND entite_id = $2 AND revoquee_le IS NULL`,
        [id, entiteId, acteur.utilisateurId, texte],
      );
      const apres = await this.lire(client, entiteId, id);
      await this.journal.insererModification(
        client,
        entiteId,
        acteur.utilisateurId,
        'cle-api',
        id,
        { statut: avant.statut },
        { statut: apres.statut, revoqueeLe: apres.revoqueeLe },
        contexte,
        texte ?? 'Clé révoquée',
      );
      await this.prevenirAdministrateurs(client, acteur, entiteId, apres, 'CLE_API_REVOQUEE');
      return apres;
    });
  }

  private async lire(client: PoolClient, entiteId: string, id: string, verrou = false): Promise<CleApi> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Clé d’accès introuvable.');
    }
    if (verrou) {
      await client.query(`SELECT 1 FROM identite.cle_api WHERE id = $1 AND entite_id = $2 FOR UPDATE`, [
        id,
        entiteId,
      ]);
    }
    const r = await client.query<LigneCle>(`SELECT ${COLONNES_CLE} WHERE c.id = $1 AND c.entite_id = $2`, [
      id,
      entiteId,
    ]);
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Clé d’accès introuvable.');
    return versDto(r.rows[0]);
  }

  /** Toute création ou révocation de clé est signalée aux autres administrateurs (détection d'abus). */
  private async prevenirAdministrateurs(
    client: PoolClient,
    acteur: Acteur,
    entiteId: string,
    cle: CleApi,
    evenement: 'CLE_API_CREEE' | 'CLE_API_REVOQUEE',
  ): Promise<void> {
    const creee = evenement === 'CLE_API_CREEE';
    await this.notifications.notifierPermission(client, {
      entiteId,
      permissionCode: PERMISSION_GERER_CLES,
      exclusIds: [acteur.utilisateurId],
      typeEvenement: evenement,
      titre: creee ? 'Nouvelle clé d’accès à l’API' : 'Clé d’accès à l’API révoquée',
      message: creee
        ? `${acteur.nomComplet} a créé la clé « ${cle.libelle} » (${cle.apercu}), valable jusqu’au ${new Date(cle.expireLe).toLocaleDateString('fr-FR')}. Si vous ne l’attendiez pas, révoquez-la.`
        : `${acteur.nomComplet} a révoqué la clé « ${cle.libelle} » (${cle.apercu}).`,
      objetType: 'cle-api',
      objetId: cle.id,
      priorite: creee ? 'HAUTE' : 'NORMALE',
      creePar: acteur.utilisateurId,
    });
  }
}

/** Ce que la piste d'audit garde d'une clé : ni secret ni empreinte, ni compteurs d'usage. */
function sansUsage(
  cle: CleApi,
): Omit<CleApi, 'derniereUtilisationLe' | 'derniereAdresseIp' | 'nombreUtilisations'> {
  const { derniereUtilisationLe: _d, derniereAdresseIp: _a, nombreUtilisations: _n, ...reste } = cle;
  return reste;
}
