import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { Inject, Injectable, Logger } from '@nestjs/common';
import type {
  AttributionProfil,
  CreationUtilisateur,
  DemandeAttributionProfil,
  PageUtilisateur,
  Utilisateur,
} from '@sigp/contracts';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { PoolClient } from 'pg';

import { courrielInvitation } from '../../saas/courriels.js';
import { genererJetonPremiereConnexion } from '../authentification/premiere-connexion.controller.js';
import { KeycloakAdminService } from '../authentification/keycloak-admin.service.js';
import { type ContexteTrace, JournalService } from '../audit/journal.service.js';
import { BaseDeDonnees } from '../base-de-donnees.service.js';
import { CourrielService } from '../courriel.service.js';

interface UserDb {
  id: string;
  agent_id: string;
  identifiant_externe: string | null;
  email: string;
  statut: string;
  mfa_force: boolean;
  derniere_connexion_le: Date | null;
  version: number;
  cree_le: Date;
  cree_par: string;
  modifie_le: Date | null;
  modifie_par: string | null;
  entite_rattachement_id: string;
  photo_profil_document_id: string | null;
  source: string | null;
  matricule: string | null;
  nom: string | null;
  prenoms: string | null;
}

const MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Approbateur technique (même convention que l'amorçage et les profils non sensibles). */
const APPROBATEUR_SYSTEME = '00000000-0000-0000-0000-000000000001';

/** Page publique où l'invité choisit son mot de passe (site vitrine). */
function urlActivation(identifiant: string, jeton: string, env: NodeJS.ProcessEnv = process.env): string {
  const site = (env['SAAS_URL_SITE'] ?? 'http://localhost:5174').replace(/\/$/, '');
  return `${site}/#/activation?${new URLSearchParams({ identifiant, jeton }).toString()}`;
}
const MAX_PHOTO = 2 * 1024 * 1024;

function statutApi(statut: string): Utilisateur['statut'] {
  if (statut === 'EXPIRE') return 'DESACTIVE';
  if (statut === 'ACTIF' || statut === 'SUSPENDU' || statut === 'VERROUILLE') return statut;
  return 'DESACTIVE';
}

/** Message précis selon l'unicité violée : l'administrateur sait quel champ corriger. */
export function messageDoublonCompte(contrainte: string | undefined): string {
  if (contrainte === 'ux_utilisateur_email')
    return 'Cette adresse e-mail est déjà utilisée par un autre compte SIGP. Saisissez une autre adresse.';
  if (contrainte === 'ux_utilisateur_identifiant_externe')
    return 'Cet identifiant de connexion est déjà pris. Choisissez-en un autre.';
  if (contrainte === 'ux_utilisateur_agent') return 'Cet agent possède déjà un compte.';
  return 'Un compte existe déjà pour cet agent, e-mail ou identifiant.';
}

function repertoireStockage(): string {
  return process.env['SIGP_STOCKAGE_LOCAL'] ?? join(process.cwd(), '.data', 'stockage');
}

/** Comptes utilisateurs (US-002) et attribution de profil (tranche US-003). */
@Injectable()
export class UtilisateursService {
  private readonly trace = new Logger('Utilisateurs');

  constructor(
    @Inject(BaseDeDonnees) private readonly base: BaseDeDonnees,
    @Inject(JournalService) private readonly journal: JournalService,
    @Inject(KeycloakAdminService) private readonly keycloak: KeycloakAdminService,
    @Inject(CourrielService) private readonly courriels: CourrielService,
  ) {}

  async lister(
    entiteIds: string[],
    filtres: { page: number; taille: number; q?: string; statut?: string[] },
  ): Promise<PageUtilisateur> {
    return this.base.avecEntites(entiteIds, async (client) => {
      const clauses = ['u.entite_rattachement_id = ANY($1::uuid[])'];
      const valeurs: unknown[] = [entiteIds];
      if (filtres.statut?.length) {
        const db = filtres.statut.map((s) => (s === 'DESACTIVE' ? 'EXPIRE' : s));
        valeurs.push(db);
        clauses.push(`u.statut = ANY($${valeurs.length}::text[])`);
      }
      if (filtres.q) {
        valeurs.push(`%${filtres.q}%`);
        clauses.push(
          `(u.email ILIKE $${valeurs.length} OR u.identifiant_externe ILIKE $${valeurs.length} OR a.nom ILIKE $${valeurs.length} OR a.prenoms ILIKE $${valeurs.length} OR a.matricule ILIKE $${valeurs.length})`,
        );
      }
      const where = clauses.join(' AND ');
      const total = await client.query<{ n: string }>(
        `SELECT count(*)::text AS n
         FROM identite.utilisateur u
         JOIN referentiel.agent a ON a.id = u.agent_id
         WHERE ${where}`,
        valeurs,
      );
      valeurs.push(filtres.taille, (filtres.page - 1) * filtres.taille);
      const rows = await client.query<{ id: string }>(
        `SELECT u.id FROM identite.utilisateur u
         JOIN referentiel.agent a ON a.id = u.agent_id
         WHERE ${where}
         ORDER BY a.nom, a.prenoms
         LIMIT $${valeurs.length - 1} OFFSET $${valeurs.length}`,
        valeurs,
      );
      const donnees: Utilisateur[] = [];
      for (const row of rows.rows) {
        donnees.push(await this.vue(client, row.id, false));
      }
      return { donnees, page: filtres.page, taille: filtres.taille, total: Number(total.rows[0]?.n ?? 0) };
    });
  }

  async lire(entiteIds: string[], id: string): Promise<Utilisateur> {
    return this.base.avecEntites(entiteIds, async (client) => {
      const u = await this.charger(client, id);
      if (!entiteIds.includes(u.entite_rattachement_id)) {
        throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Utilisateur introuvable.');
      }
      return this.vue(client, id, true);
    });
  }

  async creer(
    entiteIds: string[],
    utilisateurId: string,
    corps: CreationUtilisateur,
    contexte: ContexteTrace,
  ): Promise<Utilisateur & { jetonPremiereConnexion: string }> {
    const invitation = genererJetonPremiereConnexion();
    // Keycloak met les identifiants en minuscules et SIGP les compare tels quels à la connexion.
    const identifiant = corps.identifiant.trim().toLowerCase();
    const cree = await this.base.avecEntites(entiteIds, async (client) => {
      const agent = await client.query<{
        id: string;
        entite_id: string;
        email: string | null;
        nom: string;
        prenoms: string;
      }>(
        `SELECT id, entite_id, email_professionnel AS email, nom, prenoms
         FROM referentiel.agent WHERE id = $1`,
        [corps.agentId],
      );
      if (!agent.rows[0])
        throw new ErreurMetier('AGENT_OBLIGATOIRE', 'Agent introuvable.', { regle: 'RG-ADM-01' });
      if (!entiteIds.includes(agent.rows[0]!.entite_id)) {
        throw new ErreurMetier('ACCES_REFUSE', 'Agent hors du périmètre.');
      }
      const email = (corps.email ?? agent.rows[0]!.email)?.trim();
      if (!email) throw new ErreurMetier('REQUETE_INVALIDE', 'E-mail obligatoire.');
      try {
        const ins = await client.query<{ id: string }>(
          `INSERT INTO identite.utilisateur
             (agent_id, entite_rattachement_id, identifiant_externe, email, statut,
              photo_profil_document_id, mot_de_passe_a_definir,
              jeton_premiere_connexion_hash, jeton_premiere_connexion_expire_le, cree_par)
           VALUES ($1,$2,$3,$4,'ACTIF',$5,true,$6,$7,$8)
           RETURNING id`,
          [
            corps.agentId,
            agent.rows[0]!.entite_id,
            identifiant,
            email,
            corps.photoProfilDocumentId ?? null,
            invitation.hash,
            invitation.expireLe.toISOString(),
            utilisateurId,
          ],
        );
        const vue = await this.vue(client, ins.rows[0]!.id, true);
        await this.journal.insererCreation(
          client,
          agent.rows[0]!.entite_id,
          utilisateurId,
          'utilisateur',
          vue.id,
          vue,
          contexte,
        );
        const contexteInvitation = await client.query<{
          organisation: string | null;
          inviteur: string | null;
        }>(
          `SELECT (SELECT e.raison_sociale FROM referentiel.entite e WHERE e.id = $1) AS organisation,
                  (SELECT trim(concat_ws(' ', a.prenoms, a.nom))
                   FROM identite.utilisateur u JOIN referentiel.agent a ON a.id = u.agent_id
                   WHERE u.id = $2) AS inviteur`,
          [agent.rows[0]!.entite_id, utilisateurId],
        );
        return {
          utilisateur: vue,
          email,
          nom: agent.rows[0]!.nom,
          prenoms: agent.rows[0]!.prenoms,
          identifiant,
          organisation: contexteInvitation.rows[0]?.organisation ?? 'votre organisation',
          inviteur: contexteInvitation.rows[0]?.inviteur || 'Votre administrateur',
        };
      } catch (erreur) {
        if (erreur instanceof Error && 'code' in erreur && (erreur as { code: string }).code === '23505') {
          throw new ErreurMetier(
            'DOUBLON',
            messageDoublonCompte((erreur as { constraint?: string }).constraint),
          );
        }
        throw erreur;
      }
    });

    // Compte IdP sans mot de passe : l’agent le crée à la 1ʳᵉ connexion mobile.
    try {
      await this.keycloak.preparerPremiereConnexion({
        identifiant: cree.identifiant,
        email: cree.email,
        nom: cree.nom,
        prenom: cree.prenoms,
      });
    } catch (erreur) {
      // Le compte SIGP existe ; la définition du MDP tentera à nouveau la création Keycloak.
      this.trace.warn(
        `Compte Keycloak non préparé pour ${cree.utilisateur.id} (nouvel essai à l’activation) : ${erreur instanceof Error ? erreur.message : String(erreur)}`,
      );
    }
    // Invitation : l'invité choisit lui-même son mot de passe (aucun secret ne transite par l'administrateur).
    void this.courriels.envoyer(
      courrielInvitation({
        a: cree.email,
        prenom: cree.prenoms,
        organisation: cree.organisation,
        inviteur: cree.inviteur,
        identifiant: cree.identifiant,
        jeton: invitation.jeton,
        expireLe: invitation.expireLe.toISOString(),
        urlActivation: urlActivation(cree.identifiant, invitation.jeton),
      }),
    );
    return { ...cree.utilisateur, jetonPremiereConnexion: invitation.jeton };
  }

  async deposerPhoto(
    entiteIds: string[],
    id: string,
    acteurId: string,
    fichier: Buffer,
    nomFichier: string,
    typeMime: string,
  ): Promise<Utilisateur> {
    if (!MIMES.has(typeMime)) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Type d’image non supporté (JPEG, PNG ou WebP).');
    }
    if (fichier.length === 0 || fichier.length > MAX_PHOTO) {
      throw new ErreurMetier('REQUETE_INVALIDE', 'Photo absente ou trop volumineuse (max 2 Mo).');
    }
    return this.base.avecEntites(entiteIds, async (client) => {
      const u = await this.charger(client, id);
      if (!entiteIds.includes(u.entite_rattachement_id)) {
        throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Utilisateur introuvable.');
      }
      const documentId = randomUUID();
      const empreinte = createHash('sha256').update(fichier).digest('hex');
      const cle = `photos-profil/${u.entite_rattachement_id}/${documentId}`;
      const chemin = join(repertoireStockage(), cle);
      await mkdir(dirname(chemin), { recursive: true });
      await writeFile(chemin, fichier);

      await client.query(
        `INSERT INTO document.document
           (id, entite_id, titre, origine, objet_type, objet_id, confidentialite, cree_par)
         VALUES ($1,$2,$3,'TELEVERSE','UTILISATEUR',$4,'INTERNE',$5)`,
        [documentId, u.entite_rattachement_id, `Photo profil ${nomFichier}`.slice(0, 200), id, acteurId],
      );
      await client.query(
        `INSERT INTO document.version_document
           (entite_id, document_id, numero_version, cle_stockage, nom_fichier, type_mime, taille_octets, empreinte_sha256, analyse_antivirus, cree_par)
         VALUES ($1,$2,1,$3,$4,$5,$6,$7,'SAIN',$8)`,
        [
          u.entite_rattachement_id,
          documentId,
          cle,
          nomFichier.slice(0, 200) || 'photo.jpg',
          typeMime,
          fichier.length,
          empreinte,
          acteurId,
        ],
      );
      await client.query(
        `UPDATE identite.utilisateur
         SET photo_profil_document_id = $2, modifie_par = $3, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, documentId, acteurId],
      );
      return this.vue(client, id, true);
    });
  }

  async lirePhoto(
    entiteIds: string[],
    id: string,
    demandeurId: string,
    peutLireUtilisateurs: boolean,
  ): Promise<{ buffer: Buffer; typeMime: string }> {
    return this.base.avecEntites(entiteIds.length ? entiteIds : [], async (client) => {
      const u = await this.charger(client, id);
      if (demandeurId !== id && !peutLireUtilisateurs) {
        throw new ErreurMetier('ACCES_REFUSE', 'Lecture de la photo refusée.');
      }
      if (!u.photo_profil_document_id) {
        throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Aucune photo de profil.');
      }
      const v = await client.query<{ cle_stockage: string; type_mime: string }>(
        `SELECT cle_stockage, type_mime FROM document.version_document
         WHERE document_id = $1 ORDER BY numero_version DESC LIMIT 1`,
        [u.photo_profil_document_id],
      );
      if (!v.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Fichier photo introuvable.');
      const chemin = join(repertoireStockage(), v.rows[0]!.cle_stockage);
      try {
        const buffer = await readFile(chemin);
        return { buffer, typeMime: v.rows[0]!.type_mime };
      } catch {
        throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Fichier photo absent du stockage.');
      }
    });
  }

  async modifier(
    entiteIds: string[],
    id: string,
    versionAttendue: number,
    acteurId: string,
    corps: { email?: string; photoProfilDocumentId?: string | null },
    contexte: ContexteTrace,
  ): Promise<Utilisateur> {
    return this.base.avecEntites(entiteIds, async (client) => {
      const avant = await this.charger(client, id);
      if (!entiteIds.includes(avant.entite_rattachement_id)) {
        throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Utilisateur introuvable.');
      }
      if (avant.version + 1 !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (avant.statut === 'EXPIRE') {
        throw new ErreurMetier('TRANSITION_INTERDITE', 'Compte désactivé définitivement.');
      }
      const email = corps.email?.trim();
      if (email !== undefined) {
        if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
          throw new ErreurMetier('REQUETE_INVALIDE', 'E-mail invalide.');
        }
      }
      const photo = corps.photoProfilDocumentId === undefined ? undefined : corps.photoProfilDocumentId;
      if (email === undefined && photo === undefined) {
        return this.vue(client, id, true);
      }
      try {
        await client.query(
          `UPDATE identite.utilisateur
           SET email = COALESCE($2, email),
               photo_profil_document_id = CASE WHEN $3::boolean THEN $4::uuid ELSE photo_profil_document_id END,
               modifie_par = $5, modifie_le = now(), version = version + 1
           WHERE id = $1`,
          [id, email ?? null, photo !== undefined, photo ?? null, acteurId],
        );
      } catch (erreur) {
        if (erreur instanceof Error && 'code' in erreur && (erreur as { code: string }).code === '23505') {
          throw new ErreurMetier('DOUBLON', 'Cet e-mail est déjà utilisé.');
        }
        throw erreur;
      }
      const apres = await this.vue(client, id, true);
      await this.journal.insererModification(
        client,
        avant.entite_rattachement_id,
        acteurId,
        'utilisateur',
        id,
        { email: avant.email, photoProfilDocumentId: avant.photo_profil_document_id },
        { email: apres.email, photoProfilDocumentId: apres.photoProfilDocumentId ?? null },
        contexte,
      );
      return apres;
    });
  }

  async suspendre(
    entiteIds: string[],
    id: string,
    versionAttendue: number,
    acteurId: string,
    motif: string,
    contexte: ContexteTrace,
  ): Promise<Utilisateur> {
    return this.transitionStatut(entiteIds, id, versionAttendue, acteurId, motif, contexte, 'SUSPENDU', [
      'ACTIF',
    ]);
  }

  /** Soft-delete : le compte quitte la liste active et rejoint la corbeille (statut EXPIRE → DESACTIVE). */
  async mettreEnCorbeille(
    entiteIds: string[],
    id: string,
    versionAttendue: number,
    acteurId: string,
    motif: string,
    contexte: ContexteTrace,
  ): Promise<Utilisateur> {
    return this.transitionStatut(entiteIds, id, versionAttendue, acteurId, motif, contexte, 'EXPIRE', [
      'ACTIF',
      'SUSPENDU',
      'VERROUILLE',
    ]);
  }

  async reactiver(
    entiteIds: string[],
    id: string,
    versionAttendue: number,
    acteurId: string,
    motif: string,
    contexte: ContexteTrace,
  ): Promise<Utilisateur> {
    return this.transitionStatut(entiteIds, id, versionAttendue, acteurId, motif, contexte, 'ACTIF', [
      'SUSPENDU',
      'VERROUILLE',
      'EXPIRE',
    ]);
  }

  async attribuerProfil(
    entiteIds: string[],
    utilisateurCibleId: string,
    demandeurId: string,
    corps: DemandeAttributionProfil,
    contexte: ContexteTrace,
  ): Promise<AttributionProfil> {
    return this.base.avecEntites(entiteIds, async (client) => {
      const cible = await this.charger(client, utilisateurCibleId);
      if (!entiteIds.includes(cible.entite_rattachement_id)) {
        throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Utilisateur introuvable.');
      }
      if (demandeurId === utilisateurCibleId) {
        throw new ErreurMetier('AUTO_ATTRIBUTION_INTERDITE', 'Auto-attribution interdite.');
      }
      const profil = await client.query<{ id: string; code: string; sensible: boolean }>(
        `SELECT id, code, sensible FROM identite.profil WHERE id = $1 AND actif`,
        [corps.profilId],
      );
      if (!profil.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Profil introuvable.');
      const entitePerimetre = corps.perimetre.entiteIds?.[0] ?? cible.entite_rattachement_id;
      if (!entiteIds.includes(entitePerimetre)) {
        throw new ErreurMetier('ACCES_REFUSE', 'Périmètre hors entités autorisées.');
      }
      const statut = profil.rows[0]!.sensible ? 'EN_ATTENTE_APPROBATION' : 'ACTIVE';
      const approbateur = statut === 'ACTIVE' ? '00000000-0000-0000-0000-000000000001' : null;
      if (statut === 'ACTIVE' && approbateur === demandeurId) {
        throw new ErreurMetier('SEPARATION_DES_TACHES', 'Approbation distincte requise.');
      }
      const ins = await client.query<{ id: string }>(
        `INSERT INTO identite.attribution_profil
           (utilisateur_id, profil_id, date_debut, date_fin, statut, demande_par, approuve_par, approuve_le, motif, cree_par)
         VALUES ($1,$2,$3::date,$4::date,$5,$6,$7, CASE WHEN $5 = 'ACTIVE' THEN now() ELSE NULL END, $8, $6)
         RETURNING id`,
        [
          utilisateurCibleId,
          corps.profilId,
          corps.dateDebut,
          corps.dateFin ?? null,
          statut,
          demandeurId,
          approbateur,
          corps.motif,
        ],
      );
      await client.query(
        `INSERT INTO identite.perimetre_attribution (attribution_id, type_element, element_id, entite_id, cree_par)
         VALUES ($1,'ENTITE',$2,$2,$3)`,
        [ins.rows[0]!.id, entitePerimetre, demandeurId],
      );
      const attr = await this.vueAttribution(client, ins.rows[0]!.id);
      await this.journal.insererCreation(
        client,
        entitePerimetre,
        demandeurId,
        'attribution_profil',
        attr.id,
        attr,
        contexte,
      );
      return attr;
    });
  }

  /**
   * Approbation ou rejet d'une attribution de profil sensible (US-003, Q-46).
   * Règle : l'approbateur est une autre personne que le demandeur et que le bénéficiaire.
   * Amorçage : si le demandeur est le SEUL approbateur actif de l'entité (espace client qui
   * démarre), il peut approuver ; l'attribution porte alors l'approbateur technique et le
   * journal d'audit trace l'acteur réel avec le motif d'amorçage. Dès qu'un second approbateur
   * existe, la séparation des tâches s'applique sans exception.
   */
  async deciderAttribution(
    entiteIds: string[],
    attributionId: string,
    acteurId: string,
    decision: 'APPROUVER' | 'REJETER',
    commentaire: string | null,
    contexte: ContexteTrace,
  ): Promise<AttributionProfil> {
    return this.base.avecEntites(entiteIds, async (client) => {
      const r = await client.query<{
        utilisateur_id: string;
        statut: string;
        demande_par: string;
        entite_rattachement_id: string;
        entite_perimetre: string | null;
      }>(
        `SELECT a.utilisateur_id, a.statut, a.demande_par, u.entite_rattachement_id,
                (SELECT pa.entite_id::text FROM identite.perimetre_attribution pa
                 WHERE pa.attribution_id = a.id LIMIT 1) AS entite_perimetre
         FROM identite.attribution_profil a
         JOIN identite.utilisateur u ON u.id = a.utilisateur_id
         WHERE a.id = $1
         FOR UPDATE OF a`,
        [attributionId],
      );
      const ligne = r.rows[0];
      if (!ligne || !entiteIds.includes(ligne.entite_rattachement_id)) {
        throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Attribution introuvable.');
      }
      if (ligne.statut !== 'EN_ATTENTE_APPROBATION') {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          'Cette attribution n’est pas en attente d’approbation.',
        );
      }
      if (ligne.utilisateur_id === acteurId) {
        throw new ErreurMetier(
          'AUTO_ATTRIBUTION_INTERDITE',
          'Vous ne pouvez pas décider de vos propres profils.',
        );
      }
      const entite = ligne.entite_perimetre ?? ligne.entite_rattachement_id;
      let approbateur: string | null = null;
      let motifJournal = commentaire;
      if (decision === 'APPROUVER') {
        approbateur = acteurId;
        if (ligne.demande_par === acteurId) {
          const autres = await client.query<{ n: string }>(
            `SELECT count(DISTINCT u.id)::text AS n
             FROM identite.utilisateur u
             JOIN identite.attribution_profil a ON a.utilisateur_id = u.id AND a.statut = 'ACTIVE'
               AND a.date_debut <= current_date AND (a.date_fin IS NULL OR a.date_fin >= current_date)
             JOIN identite.perimetre_attribution pa ON pa.attribution_id = a.id AND pa.entite_id = $1
             JOIN identite.profil_permission pp ON pp.profil_id = a.profil_id
             JOIN identite.permission pe ON pe.id = pp.permission_id AND pe.code = 'attribution:approuver'
             WHERE u.statut = 'ACTIF' AND u.id <> $2 AND u.id <> $3`,
            [entite, acteurId, ligne.utilisateur_id],
          );
          if (Number(autres.rows[0]?.n ?? 0) > 0) {
            throw new ErreurMetier(
              'SEPARATION_DES_TACHES',
              'Vous avez demandé cette attribution : un autre approbateur de l’espace doit l’approuver.',
              { regle: 'RG-DRT-01' },
            );
          }
          approbateur = APPROBATEUR_SYSTEME;
          motifJournal = [
            'Approbation d’amorçage : le demandeur est le seul approbateur actif de l’espace (Q-46).',
            commentaire,
          ]
            .filter(Boolean)
            .join(' ');
        }
      } else if (!commentaire) {
        throw new ErreurMetier('REQUETE_INVALIDE', 'Le motif du rejet est obligatoire.');
      }
      const avant = await this.vueAttribution(client, attributionId);
      await client.query(
        `UPDATE identite.attribution_profil
         SET statut = $2, approuve_par = $3,
             approuve_le = CASE WHEN $2 = 'ACTIVE' THEN now() ELSE NULL END,
             modifie_par = $4, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [attributionId, decision === 'APPROUVER' ? 'ACTIVE' : 'REFUSEE', approbateur, acteurId],
      );
      const apres = await this.vueAttribution(client, attributionId);
      if (decision === 'APPROUVER') {
        // SEC-01 : un profil sensible actif impose la double authentification au titulaire.
        await client.query(
          `UPDATE identite.utilisateur u SET mfa_force = true
           FROM identite.attribution_profil a JOIN identite.profil p ON p.id = a.profil_id
           WHERE a.id = $1 AND u.id = a.utilisateur_id AND p.sensible AND NOT u.mfa_force`,
          [attributionId],
        );
      }
      await this.journal.insererModification(
        client,
        entite,
        acteurId,
        'attribution_profil',
        attributionId,
        { statut: avant.statut },
        { statut: apres.statut, approbateurId: apres.approbateurId },
        contexte,
        motifJournal,
      );
      return apres;
    });
  }

  async listerProfils(): Promise<{ id: string; code: string; libelle: string; sensible: boolean }[]> {
    return this.base.avecEntites([], async (client) => {
      const r = await client.query<{ id: string; code: string; libelle: string; sensible: boolean }>(
        `SELECT id, code, libelle, sensible FROM identite.profil WHERE actif ORDER BY code`,
      );
      return r.rows;
    });
  }

  private async transitionStatut(
    entiteIds: string[],
    id: string,
    versionAttendue: number,
    acteurId: string,
    motif: string,
    contexte: ContexteTrace,
    nouveau: string,
    depuis: string[],
  ): Promise<Utilisateur> {
    return this.base.avecEntites(entiteIds, async (client) => {
      if (acteurId === id) {
        throw new ErreurMetier(
          'AUTO_ATTRIBUTION_INTERDITE',
          'Vous ne pouvez pas modifier votre propre statut.',
        );
      }
      const avant = await this.charger(client, id);
      if (!entiteIds.includes(avant.entite_rattachement_id)) {
        throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Utilisateur introuvable.');
      }
      if (avant.version + 1 !== versionAttendue) {
        throw new ErreurMetier('CONFLIT_DE_VERSION', 'La version lue n’est plus à jour.');
      }
      if (!depuis.includes(avant.statut)) {
        throw new ErreurMetier(
          'TRANSITION_INTERDITE',
          `Passage de ${avant.statut} vers ${nouveau} interdit.`,
        );
      }
      await client.query(
        `UPDATE identite.utilisateur
         SET statut = $2, motif_statut = $3, modifie_par = $4, modifie_le = now(), version = version + 1
         WHERE id = $1`,
        [id, nouveau, motif, acteurId],
      );
      const apres = await this.vue(client, id, true);
      await this.journal.insererModification(
        client,
        avant.entite_rattachement_id,
        acteurId,
        'utilisateur',
        id,
        { statut: statutApi(avant.statut) },
        { statut: apres.statut },
        contexte,
        motif,
      );
      return apres;
    });
  }

  private async charger(client: PoolClient, id: string): Promise<UserDb> {
    const r = await client.query<UserDb>(
      `SELECT u.id, u.agent_id, u.identifiant_externe, u.email, u.statut, u.mfa_force, u.derniere_connexion_le,
              u.version, u.cree_le, u.cree_par, u.modifie_le, u.modifie_par, u.entite_rattachement_id,
              u.photo_profil_document_id, NULL::text AS source,
              a.matricule, a.nom, a.prenoms
       FROM identite.utilisateur u
       JOIN referentiel.agent a ON a.id = u.agent_id
       WHERE u.id = $1`,
      [id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Utilisateur introuvable.');
    return r.rows[0]!;
  }

  private async vue(client: PoolClient, id: string, avecAttributions: boolean): Promise<Utilisateur> {
    const u = await this.charger(client, id);
    let attributions: AttributionProfil[] | undefined;
    if (avecAttributions) {
      const ids = await client.query<{ id: string }>(
        `SELECT id FROM identite.attribution_profil WHERE utilisateur_id = $1 ORDER BY cree_le DESC`,
        [id],
      );
      attributions = [];
      for (const row of ids.rows) attributions.push(await this.vueAttribution(client, row.id));
    }
    const nomComplet = [u.prenoms, u.nom].filter(Boolean).join(' ').trim();
    return {
      id: u.id,
      agentId: u.agent_id,
      ...(u.matricule ? { matricule: u.matricule } : {}),
      ...(u.nom ? { nom: u.nom } : {}),
      ...(u.prenoms ? { prenoms: u.prenoms } : {}),
      ...(nomComplet ? { nomComplet } : {}),
      identifiant: u.identifiant_externe ?? u.email,
      email: u.email,
      source: 'ANNUAIRE_AD',
      statut: statutApi(u.statut),
      photoProfilDocumentId: u.photo_profil_document_id,
      photoProfilUrl: u.photo_profil_document_id ? `/api/v1/utilisateurs/${u.id}/photo-profil` : null,
      mfaActif: u.mfa_force,
      derniereConnexion: u.derniere_connexion_le ? u.derniere_connexion_le.toISOString() : null,
      ...(attributions ? { attributions } : {}),
      version: u.version + 1,
      creeLe: u.cree_le.toISOString(),
      creePar: u.cree_par,
      ...(u.modifie_le ? { modifieLe: u.modifie_le.toISOString() } : {}),
      ...(u.modifie_par ? { modifiePar: u.modifie_par } : {}),
    };
  }

  private async vueAttribution(client: PoolClient, id: string): Promise<AttributionProfil> {
    const r = await client.query<{
      id: string;
      utilisateur_id: string;
      profil_id: string;
      profil_code: string;
      date_debut: string;
      date_fin: string | null;
      statut: string;
      demande_par: string;
      approuve_par: string | null;
      entite_id: string | null;
    }>(
      `SELECT a.id, a.utilisateur_id, a.profil_id, p.code AS profil_code, a.date_debut::text, a.date_fin::text,
              a.statut, a.demande_par, a.approuve_par,
              (SELECT pa.element_id::text FROM identite.perimetre_attribution pa
               WHERE pa.attribution_id = a.id AND pa.type_element = 'ENTITE' LIMIT 1) AS entite_id
       FROM identite.attribution_profil a
       JOIN identite.profil p ON p.id = a.profil_id
       WHERE a.id = $1`,
      [id],
    );
    if (!r.rows[0]) throw new ErreurMetier('RESSOURCE_INTROUVABLE', 'Attribution introuvable.');
    const a = r.rows[0]!;
    const statutApiAttr = a.statut === 'REFUSEE' ? 'REJETEE' : (a.statut as AttributionProfil['statut']);
    return {
      id: a.id,
      utilisateurId: a.utilisateur_id,
      profilId: a.profil_id,
      profilCode: a.profil_code,
      perimetre: {
        entiteIds: a.entite_id ? [a.entite_id] : [],
        inclureSousStructures: true,
      },
      dateDebut: a.date_debut,
      dateFin: a.date_fin,
      statut: statutApiAttr,
      demandeurId: a.demande_par,
      approbateurId: a.approuve_par,
    };
  }
}
