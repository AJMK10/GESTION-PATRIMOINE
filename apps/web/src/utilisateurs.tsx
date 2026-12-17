import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';

import {
  appeler,
  deposerFichier,
  ErreurApi,
  type Agent,
  type PageAgent,
  type PageStructure,
  type PageUtilisateur,
  type Structure,
  type Utilisateur,
} from './api.js';
import { Avatar } from './avatar.js';
import { useConfirmation } from './confirmation.js';
import { BoutonIcone } from './icones.js';
import { Modal } from './modal.js';
import { AlerteFlash } from './flash.js';
import { Picto } from './picto.js';

interface ProfilOption {
  id: string;
  code: string;
  libelle: string;
}

interface Proprietes {
  /** Espace d'un particulier : le rôle de comptable n'y a pas de sens. */
  particulier?: boolean;
  entiteId: string;
  peutCreer?: boolean;
  peutGererAgents?: boolean;
  /** Vrai : les profils détaillés sont proposés à la création ; sinon trois rôles simples. */
  modeAvance?: boolean;
  /** Permission attribution:approuver — décider des profils sensibles (Q-46). */
  peutApprouver?: boolean;
}

const STATUTS_ATTRIBUTION: Record<string, { libelle: string; ton: string }> = {
  ACTIVE: { libelle: 'Actif', ton: 'succes' },
  EN_ATTENTE_APPROBATION: { libelle: 'En attente d’approbation', ton: 'attente' },
  REJETEE: { libelle: 'Refusé', ton: 'erreur' },
  EXPIREE: { libelle: 'Expiré', ton: 'neutre' },
  RETIREE: { libelle: 'Retiré', ton: 'neutre' },
};

type RoleSimple = 'ADMINISTRATEUR' | 'GESTIONNAIRE' | 'COMPTABLE' | 'UTILISATEUR';

/** Les rôles de l'affichage simple et les profils détaillés qu'ils attribuent. */
const ROLES: {
  code: RoleSimple;
  libelle: string;
  picto: string;
  aide: string;
  profils: readonly string[];
}[] = [
  {
    code: 'ADMINISTRATEUR',
    libelle: 'Administrateur',
    picto: 'administrateur',
    aide: 'Gère les comptes et les réglages, et valide le travail des autres.',
    profils: ['ADMIN_SYSTEME', 'ADMIN_FONCTIONNEL', 'DIRECTEUR_PATRIMOINE'],
  },
  {
    code: 'GESTIONNAIRE',
    libelle: 'Gestionnaire',
    picto: 'campagnes',
    aide: 'Ajoute les biens, les affecte et fait les inventaires.',
    profils: ['GESTIONNAIRE_PATRIMOINE'],
  },
  {
    code: 'COMPTABLE',
    libelle: 'Comptable',
    picto: 'comptabilite',
    aide: 'Calcule les amortissements et prépare les écritures.',
    profils: ['COMPTABLE'],
  },
  {
    code: 'UTILISATEUR',
    libelle: 'Simple utilisateur',
    picto: 'personne',
    aide: 'Voit les biens, signe les remises et déclare une panne ou une perte.',
    profils: ['DETENTEUR'],
  },
];

type ModalMode = 'creer' | 'voir' | 'modifier' | null;
type OngletListe = 'actifs' | 'corbeille';

/** Administration des utilisateurs — UI AdminKit (US-002). */
export function Utilisateurs({
  entiteId,
  peutCreer = false,
  peutGererAgents = false,
  peutApprouver = false,
  modeAvance = false,
  particulier = false,
}: Proprietes) {
  const { demander, dialogue } = useConfirmation();
  const roles = particulier ? ROLES.filter((r) => r.code !== 'COMPTABLE') : ROLES;
  const [page, setPage] = useState<PageUtilisateur | null>(null);
  const [profils, setProfils] = useState<ProfilOption[]>([]);
  const [agentsSansCompte, setAgentsSansCompte] = useState<Agent[]>([]);
  const [structures, setStructures] = useState<Structure[]>([]);
  const [selection, setSelection] = useState<Utilisateur | null>(null);
  const [filtre, setFiltre] = useState('');
  const [onglet, setOnglet] = useState<OngletListe>('actifs');
  const [message, setMessage] = useState<string | null>(null);
  const [profilId, setProfilId] = useState('');
  const [role, setRole] = useState<RoleSimple>('GESTIONNAIRE');
  const [modal, setModal] = useState<ModalMode>(null);
  const [modeAgent, setModeAgent] = useState<'existant' | 'nouveau'>('nouveau');

  const [agentId, setAgentId] = useState('');
  const [nom, setNom] = useState('');
  const [prenoms, setPrenoms] = useState('');
  const [structureId, setStructureId] = useState('');
  const [identifiant, setIdentifiant] = useState('');
  const [email, setEmail] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [apercuPhoto, setApercuPhoto] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const photoFicheRef = useRef<HTMLInputElement>(null);

  // Ne touche pas au message : rechargée après chaque action, elle effacerait sa confirmation.
  const charger = useCallback(async () => {
    try {
      const q = filtre.trim() ? `&q=${encodeURIComponent(filtre.trim())}` : '';
      const statuts =
        onglet === 'corbeille' ? '&statut=DESACTIVE' : '&statut=ACTIF&statut=SUSPENDU&statut=VERROUILLE';
      const data = await appeler<PageUtilisateur>(`/api/v1/utilisateurs?page=1&taille=50${statuts}${q}`, {
        entiteId,
      });
      setPage(data);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Chargement impossible.');
    }
  }, [entiteId, filtre, onglet]);

  useEffect(() => {
    void charger();
  }, [charger]);

  useEffect(() => {
    void appeler<ProfilOption[]>('/api/v1/profils', { entiteId })
      .then((liste) => {
        setProfils(liste);
        const det = liste.find((p) => p.code === 'DETENTEUR') ?? liste[0];
        if (det) setProfilId(det.id);
      })
      .catch(() => setProfils([]));
  }, [entiteId]);

  useEffect(() => {
    if (!peutCreer || modal !== 'creer') return;
    void Promise.all([
      appeler<PageAgent>('/api/v1/referentiels/agents?taille=200&statut=ACTIF&avecCompte=false', {
        entiteId,
      }),
      appeler<PageStructure>('/api/v1/referentiels/structures?taille=200&statut=ACTIF', { entiteId }),
    ])
      .then(([a, s]) => {
        setAgentsSansCompte((a.donnees ?? []) as Agent[]);
        const structs = (s.donnees ?? []) as Structure[];
        setStructures(structs);
        if (structs[0]) setStructureId(structs[0].id);
      })
      .catch(() => {
        setAgentsSansCompte([]);
        setStructures([]);
      });
  }, [entiteId, peutCreer, modal]);

  async function chargerFiche(id: string): Promise<Utilisateur | null> {
    try {
      const u = await appeler<Utilisateur>(`/api/v1/utilisateurs/${id}`, { entiteId });
      setSelection(u);
      return u;
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Lecture refusée.');
      return null;
    }
  }

  async function ouvrirVoir(id: string) {
    const u = await chargerFiche(id);
    if (u) setModal('voir');
  }

  async function ouvrirModifier(id: string) {
    const u = await chargerFiche(id);
    if (!u) return;
    setEmail(u.email ?? '');
    choisirPhoto(null);
    setModal('modifier');
  }

  function fermerModal() {
    setModal(null);
    setSelection(null);
    resetForm();
  }

  function suspendre(u: Utilisateur) {
    const libelle = u.nomComplet ?? u.identifiant;
    demander({
      titre: 'Suspendre le compte',
      message: `Suspendre « ${libelle} » ? Le compte reste dans la liste active mais ne pourra plus se connecter.`,
      libelleConfirmer: 'Suspendre',
      onConfirmer: async () => {
        setMessage(null);
        try {
          await appeler(`/api/v1/utilisateurs/${u.id}/suspension`, {
            entiteId,
            method: 'POST',
            ifMatch: `"${u.version}"`,
            corps: { motif: 'Suspension depuis l’administration SIGP' },
          });
          setMessage('Compte suspendu.');
          await charger();
          if (modal === 'voir' || modal === 'modifier') await chargerFiche(u.id);
          else setSelection(null);
        } catch (erreur: unknown) {
          setMessage(erreur instanceof ErreurApi ? erreur.message : 'Suspension refusée.');
        }
      },
    });
  }

  function mettreEnCorbeille(u: Utilisateur) {
    const libelle = u.nomComplet ?? u.identifiant;
    demander({
      titre: 'Mettre à la corbeille',
      message: `Retirer « ${libelle} » de la liste ? Le compte ira dans la corbeille et pourra être restauré.`,
      libelleConfirmer: 'Mettre à la corbeille',
      onConfirmer: async () => {
        setMessage(null);
        try {
          await appeler(`/api/v1/utilisateurs/${u.id}/corbeille`, {
            entiteId,
            method: 'POST',
            ifMatch: `"${u.version}"`,
            corps: { motif: 'Mise à la corbeille depuis l’administration SIGP' },
          });
          setMessage('Compte placé dans la corbeille.');
          fermerModal();
          await charger();
        } catch (erreur: unknown) {
          setMessage(erreur instanceof ErreurApi ? erreur.message : 'Mise à la corbeille refusée.');
        }
      },
    });
  }

  function reactiver(u: Utilisateur) {
    const libelle = u.nomComplet ?? u.identifiant;
    demander({
      titre: onglet === 'corbeille' ? 'Restaurer le compte' : 'Réactiver le compte',
      message:
        onglet === 'corbeille'
          ? `Restaurer « ${libelle} » depuis la corbeille ?`
          : `Réactiver « ${libelle} » ?`,
      libelleConfirmer: onglet === 'corbeille' ? 'Restaurer' : 'Réactiver',
      onConfirmer: async () => {
        setMessage(null);
        try {
          const maj = await appeler<Utilisateur>(`/api/v1/utilisateurs/${u.id}/reactivation`, {
            entiteId,
            method: 'POST',
            ifMatch: `"${u.version}"`,
            corps: { motif: 'Restauration / réactivation depuis l’administration SIGP' },
          });
          setMessage(onglet === 'corbeille' ? 'Compte restauré.' : 'Compte réactivé.');
          setSelection(maj);
          await charger();
          if (onglet === 'corbeille') {
            setOnglet('actifs');
            fermerModal();
          }
        } catch (erreur: unknown) {
          setMessage(erreur instanceof ErreurApi ? erreur.message : 'Réactivation refusée.');
        }
      },
    });
  }

  /** Profils à donner : celui choisi en affichage détaillé, sinon ceux du rôle simple non encore attribués. */
  function profilsAAttribuer(dejaAttribues: readonly (string | undefined)[] = []): string[] {
    if (modeAvance) return profilId ? [profilId] : [];
    return (ROLES.find((r) => r.code === role)?.profils ?? [])
      .filter((code) => !dejaAttribues.includes(code))
      .map((code) => {
        const profil = profils.find((p) => p.code === code);
        if (!profil) throw new Error('Profil absent du référentiel.');
        return profil.id;
      });
  }

  async function donnerProfils(utilisateurId: string, ids: readonly string[], motif: string) {
    for (const id of ids) {
      await appeler(`/api/v1/utilisateurs/${utilisateurId}/profils`, {
        entiteId,
        method: 'POST',
        corps: {
          profilId: id,
          perimetre: { entiteIds: [entiteId], inclureSousStructures: true },
          dateDebut: new Date().toISOString().slice(0, 10),
          motif,
        },
      });
    }
  }

  async function attribuerProfil(u: Utilisateur) {
    setMessage(null);
    try {
      const enCoursOuActifs = (u.attributions ?? [])
        .filter((a) => a.statut === 'ACTIVE' || a.statut === 'EN_ATTENTE_APPROBATION')
        .map((a) => a.profilCode);
      const ids = profilsAAttribuer(enCoursOuActifs);
      if (ids.length === 0) {
        if (!modeAvance) setMessage('Cette personne a déjà ce rôle.');
        return;
      }
      await donnerProfils(u.id, ids, 'Attribution depuis l’administration SIGP');
      setMessage(modeAvance ? 'Profil attribué.' : 'Rôle attribué.');
      await chargerFiche(u.id);
      await charger();
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Attribution refusée.');
    }
  }

  async function deciderAttribution(
    u: Utilisateur,
    attributionId: string,
    decision: 'approbation' | 'rejet',
  ) {
    let corps: Record<string, string> = {};
    if (decision === 'rejet') {
      const saisi = window.prompt('Motif du refus (obligatoire) :')?.trim();
      if (!saisi) return;
      corps = { motif: saisi };
    }
    setMessage(null);
    try {
      await appeler(`/api/v1/attributions/${attributionId}/${decision}`, { entiteId, method: 'POST', corps });
      setMessage(
        decision === 'approbation'
          ? 'Profil approuvé : il est actif dès maintenant.'
          : 'Attribution refusée.',
      );
      await chargerFiche(u.id);
      await charger();
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Décision impossible.');
    }
  }

  /** Mode simple : un rôle regroupe plusieurs profils, approuvés d'un seul geste. */
  async function approuverRole(u: Utilisateur) {
    setMessage(null);
    let bilan = 'Rôle approuvé : il est actif dès maintenant.';
    try {
      for (const a of u.attributions ?? []) {
        if (a.statut !== 'EN_ATTENTE_APPROBATION') continue;
        await appeler(`/api/v1/attributions/${a.id}/approbation`, { entiteId, method: 'POST', corps: {} });
      }
    } catch (erreur: unknown) {
      bilan = erreur instanceof ErreurApi ? erreur.message : 'Décision impossible.';
    }
    await chargerFiche(u.id);
    await charger();
    setMessage(bilan);
  }

  function choisirPhoto(fichier: File | null) {
    setPhoto(fichier);
    if (apercuPhoto) URL.revokeObjectURL(apercuPhoto);
    setApercuPhoto(fichier ? URL.createObjectURL(fichier) : null);
  }

  async function enregistrerModification(e: FormEvent) {
    e.preventDefault();
    if (!selection || !peutCreer) return;
    setEnCours(true);
    setMessage(null);
    try {
      let courant = selection;
      if ((email.trim() || '') !== (selection.email ?? '')) {
        courant = await appeler<Utilisateur>(`/api/v1/utilisateurs/${selection.id}`, {
          entiteId,
          method: 'PATCH',
          ifMatch: `"${courant.version}"`,
          contentType: 'application/merge-patch+json',
          corps: { email: email.trim() },
        });
      }
      if (photo) {
        courant = await deposerFichier<Utilisateur>(`/api/v1/utilisateurs/${courant.id}/photo-profil`, {
          entiteId,
          fichier: photo,
        });
      }
      setSelection(courant);
      choisirPhoto(null);
      setMessage('Compte mis à jour.');
      await charger();
      setModal('voir');
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Modification refusée.');
    } finally {
      setEnCours(false);
    }
  }

  async function creerCompte(e: FormEvent) {
    e.preventDefault();
    if (!peutCreer) return;
    setEnCours(true);
    setMessage(null);
    let agentCree: Agent | null = null;
    let agentCreeMatricule = '';
    try {
      let cibleAgentId = agentId;
      if (modeAgent === 'nouveau') {
        if (!peutGererAgents) throw new Error('Permission agent:gerer requise pour créer un agent.');
        const agent = await appeler<Agent>('/api/v1/referentiels/agents', {
          entiteId,
          method: 'POST',
          corps: {
            nom: nom.trim(),
            prenoms: prenoms.trim(),
            structureId,
            emailProfessionnel: email.trim() || undefined,
          },
        });
        cibleAgentId = agent.id;
        agentCree = agent;
        agentCreeMatricule = `, matricule ${agent.matricule}`;
      }
      if (!cibleAgentId) throw new Error('Sélectionnez un agent.');

      const user = await appeler<Utilisateur>('/api/v1/utilisateurs', {
        entiteId,
        method: 'POST',
        corps: {
          agentId: cibleAgentId,
          // En mode simple, on se connecte avec son e-mail.
          identifiant: (modeAvance ? identifiant : email).trim().toLowerCase(),
          email: email.trim() || undefined,
          source: 'LOCAL',
        },
      });

      // Le compte existe désormais : son agent ne doit plus être proposé, même si la suite échoue.
      agentCree = null;
      let avertissement = '';

      if (photo) {
        try {
          await deposerFichier<Utilisateur>(`/api/v1/utilisateurs/${user.id}/photo-profil`, {
            entiteId,
            fichier: photo,
          });
        } catch {
          avertissement += ' La photo n’a pas pu être enregistrée : ajoutez-la depuis la fiche.';
        }
      }

      try {
        await donnerProfils(user.id, profilsAAttribuer(), 'Attribution initiale à la création');
        if (!modeAvance && (role === 'ADMINISTRATEUR' || role === 'COMPTABLE')) {
          avertissement += peutApprouver
            ? ' Son rôle reste à approuver sur sa fiche, ci-dessous.'
            : ' Son rôle doit être approuvé par un autre administrateur.';
        }
      } catch {
        avertissement += ' Le profil n’a pas pu être attribué : attribuez-le depuis la fiche.';
      }

      resetForm();
      const confirmation = email.trim()
        ? `Compte créé${agentCreeMatricule} — invitation envoyée à ${email.trim()}.`
        : `Compte créé${agentCreeMatricule} — invitation envoyée par e-mail.`;
      await charger();
      await ouvrirVoir(user.id);
      setMessage(confirmation + avertissement);
    } catch (erreur: unknown) {
      const detail = erreur instanceof Error ? erreur.message : 'Création refusée.';
      if (agentCree) {
        // L'agent est enregistré mais pas le compte : on le présélectionne pour réessayer sans doublon.
        const agent: Agent = agentCree;
        setAgentsSansCompte((liste) => [agent, ...liste.filter((a) => a.id !== agent.id)]);
        setAgentId(agent.id);
        setModeAgent('existant');
        setMessage(
          `${detail} L’agent ${agent.matricule} est enregistré et déjà sélectionné : corrigez puis validez à nouveau.`,
        );
      } else {
        setMessage(detail);
      }
    } finally {
      setEnCours(false);
    }
  }

  function resetForm() {
    setModeAgent(peutGererAgents ? 'nouveau' : 'existant');
    setAgentId('');
    setNom('');
    setPrenoms('');
    setIdentifiant('');
    setEmail('');
    choisirPhoto(null);
  }

  const elements = (page?.donnees ?? []) as Utilisateur[];

  return (
    <div className="contenu">
      {dialogue}
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Comptes et accès</h1>
            <p>Créez un compte, donnez-lui un rôle, suspendez-le ou réactivez-le.</p>
          </div>
          {peutCreer && onglet === 'actifs' && (
            <BoutonIcone
              action="ajouter"
              avecLibelle
              libelle="Nouvel utilisateur"
              onClick={() => {
                resetForm();
                setSelection(null);
                setModal('creer');
              }}
            />
          )}
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />

          <div className="onglets" style={{ marginBottom: '1rem' }}>
            <button
              type="button"
              className={onglet === 'actifs' ? 'actif' : undefined}
              onClick={() => setOnglet('actifs')}
            >
              Comptes actifs
            </button>
            <button
              type="button"
              className={onglet === 'corbeille' ? 'actif' : undefined}
              onClick={() => setOnglet('corbeille')}
            >
              Corbeille
            </button>
          </div>

          <form
            className="toolbar-inline"
            style={{ marginBottom: '1rem' }}
            onSubmit={(e) => {
              e.preventDefault();
              void charger();
            }}
          >
            <input
              value={filtre}
              onChange={(e) => setFiltre(e.target.value)}
              placeholder="Matricule, nom, e-mail…"
            />
            <button type="submit" className="bouton bouton-secondaire">
              Filtrer
            </button>
          </form>

          {!page ? (
            <p className="etat">Chargement…</p>
          ) : elements.length === 0 ? (
            <div className="empty-state">
              <strong>{onglet === 'corbeille' ? 'Corbeille vide' : 'Aucun compte'}</strong>
              <span>
                {onglet === 'corbeille'
                  ? 'Les comptes retirés de la liste apparaîtront ici.'
                  : 'Créez un utilisateur rattaché à un agent.'}
              </span>
              {peutCreer && onglet === 'actifs' && (
                <BoutonIcone
                  action="ajouter"
                  avecLibelle
                  libelle="Nouvel utilisateur"
                  onClick={() => {
                    resetForm();
                    setModal('creer');
                  }}
                />
              )}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>Utilisateur</th>
                    <th>Matricule</th>
                    <th>E-mail</th>
                    <th>Statut</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {elements.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <div
                          className="lien-silencieux cell-user"
                          role="button"
                          tabIndex={0}
                          onClick={() => void ouvrirVoir(u.id)}
                          onKeyDown={(ev) => {
                            if (ev.key === 'Enter' || ev.key === ' ') {
                              ev.preventDefault();
                              void ouvrirVoir(u.id);
                            }
                          }}
                        >
                          <Avatar url={u.photoProfilUrl} nom={u.nomComplet ?? u.identifiant} taille={40} />
                          <div>
                            <strong className="org-libelle">{u.nomComplet ?? u.identifiant}</strong>
                            <div className="etat">{u.identifiant}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <code className="org-code">{u.matricule ?? '—'}</code>
                      </td>
                      <td>{u.email}</td>
                      <td>
                        <span className={u.statut === 'ACTIF' ? 'badge badge-ok' : 'badge badge-warn'}>
                          {u.statut}
                        </span>
                      </td>
                      <td className="col-actions">
                        <div
                          className="org-actions"
                          role="group"
                          aria-label={`Actions ${u.nomComplet ?? u.identifiant}`}
                        >
                          <BoutonIcone
                            action="voir"
                            title="Voir la fiche"
                            onClick={() => void ouvrirVoir(u.id)}
                          />
                          {peutCreer && onglet === 'actifs' && (
                            <BoutonIcone
                              action="modifier"
                              title="Modifier"
                              onClick={() => void ouvrirModifier(u.id)}
                            />
                          )}
                          {peutCreer && onglet === 'actifs' && u.statut === 'ACTIF' && (
                            <BoutonIcone
                              action="suspendre"
                              title="Suspendre le compte"
                              onClick={() => suspendre(u)}
                            />
                          )}
                          {peutCreer && onglet === 'actifs' && u.statut === 'SUSPENDU' && (
                            <BoutonIcone action="reactiver" title="Réactiver" onClick={() => reactiver(u)} />
                          )}
                          {peutCreer && onglet === 'actifs' && (
                            <BoutonIcone
                              action="supprimer"
                              title="Mettre à la corbeille"
                              onClick={() => mettreEnCorbeille(u)}
                            />
                          )}
                          {peutCreer && onglet === 'corbeille' && (
                            <BoutonIcone
                              action="reactiver"
                              title="Restaurer"
                              libelle="Restaurer"
                              avecLibelle
                              onClick={() => reactiver(u)}
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <Modal
        ouvert={modal === 'voir' && selection !== null}
        onFermer={fermerModal}
        titre="Fiche utilisateur"
        sousTitre="Identité, profils et statut du compte"
        largeur="lg"
      >
        {selection && (
          <div className="fiche-utilisateur">
            <div className="fiche-utilisateur-hero">
              <Avatar
                url={selection.photoProfilUrl}
                nom={selection.nomComplet ?? selection.identifiant}
                taille={96}
                className="avatar-circle avatar-lg"
              />
              <div className="fiche-utilisateur-identite">
                <div className="fiche-utilisateur-titre">
                  <h3>{selection.nomComplet ?? selection.identifiant}</h3>
                  <span className={selection.statut === 'ACTIF' ? 'badge badge-ok' : 'badge badge-warn'}>
                    {selection.statut}
                  </span>
                </div>
                <p className="etat">@{selection.identifiant}</p>
                <div className="fiche-utilisateur-actions">
                  {peutCreer && selection.statut !== 'DESACTIVE' && (
                    <BoutonIcone
                      action="modifier"
                      avecLibelle
                      onClick={() => {
                        setEmail(selection.email ?? '');
                        choisirPhoto(null);
                        setModal('modifier');
                      }}
                    />
                  )}
                  {peutCreer && selection.statut === 'ACTIF' && (
                    <BoutonIcone action="suspendre" avecLibelle onClick={() => suspendre(selection)} />
                  )}
                  {peutCreer && selection.statut === 'SUSPENDU' && (
                    <BoutonIcone action="reactiver" avecLibelle onClick={() => reactiver(selection)} />
                  )}
                  {peutCreer && selection.statut !== 'DESACTIVE' && (
                    <BoutonIcone
                      action="supprimer"
                      avecLibelle
                      libelle="Corbeille"
                      onClick={() => mettreEnCorbeille(selection)}
                    />
                  )}
                  {peutCreer && selection.statut === 'DESACTIVE' && (
                    <BoutonIcone
                      action="reactiver"
                      avecLibelle
                      libelle="Restaurer"
                      onClick={() => reactiver(selection)}
                    />
                  )}
                  <input
                    ref={photoFicheRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    hidden
                    onChange={(ev) => {
                      const f = ev.target.files?.[0];
                      if (!f) return;
                      void deposerFichier<Utilisateur>(`/api/v1/utilisateurs/${selection.id}/photo-profil`, {
                        entiteId,
                        fichier: f,
                      })
                        .then((u) => {
                          setSelection(u);
                          void charger();
                          setMessage('Photo mise à jour.');
                        })
                        .catch((erreur: unknown) => {
                          setMessage(erreur instanceof ErreurApi ? erreur.message : 'Upload refusé.');
                        });
                      ev.target.value = '';
                    }}
                  />
                  <BoutonIcone
                    action="photo"
                    avecLibelle
                    libelle="Photo"
                    onClick={() => photoFicheRef.current?.click()}
                  />
                </div>
              </div>
            </div>

            <dl className="fiche-dl fiche-utilisateur-meta">
              <div>
                <dt>Matricule</dt>
                <dd>
                  <code>{selection.matricule ?? '—'}</code>
                </dd>
              </div>
              <div>
                <dt>E-mail</dt>
                <dd>{selection.email || '—'}</dd>
              </div>
              <div>
                <dt>Dernière connexion</dt>
                <dd>
                  {selection.derniereConnexion
                    ? new Date(selection.derniereConnexion).toLocaleString('fr-FR')
                    : 'Jamais'}
                </dd>
              </div>
              <div>
                <dt>Créé le</dt>
                <dd>{selection.creeLe ? new Date(selection.creeLe).toLocaleDateString('fr-FR') : '—'}</dd>
              </div>
            </dl>

            <section className="fiche-utilisateur-profils">
              <h4>{modeAvance ? 'Profils attribués' : 'Rôle'}</h4>
              {(selection.attributions ?? []).length === 0 ? (
                <p className="etat">{modeAvance ? 'Aucun profil' : 'Aucun rôle'} pour le moment.</p>
              ) : (
                <ul className="chips-profils">
                  {(selection.attributions ?? []).map((a) => {
                    const statut = STATUTS_ATTRIBUTION[a.statut] ?? { libelle: a.statut, ton: 'neutre' };
                    const profil = profils.find((p) => p.id === a.profilId || p.code === a.profilCode);
                    return (
                      <li key={a.id} className={`attribution-${statut.ton}`}>
                        <span className="chip">{profil?.libelle ?? a.profilCode ?? a.profilId}</span>
                        <span className={`badge-attribution badge-attribution-${statut.ton}`}>
                          {statut.libelle}
                        </span>
                        {modeAvance && peutApprouver && a.statut === 'EN_ATTENTE_APPROBATION' && (
                          <span className="attribution-actions">
                            <button
                              type="button"
                              className="bouton bouton-petit"
                              onClick={() => void deciderAttribution(selection, a.id, 'approbation')}
                            >
                              Approuver
                            </button>
                            <button
                              type="button"
                              className="bouton bouton-secondaire bouton-petit"
                              onClick={() => void deciderAttribution(selection, a.id, 'rejet')}
                            >
                              Refuser
                            </button>
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {!modeAvance &&
                peutApprouver &&
                (selection.attributions ?? []).some((a) => a.statut === 'EN_ATTENTE_APPROBATION') && (
                  <button type="button" className="bouton" onClick={() => void approuverRole(selection)}>
                    Approuver ce rôle
                  </button>
                )}
              {peutCreer && (
                <form
                  className="formulaire formulaire-inline"
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    void attribuerProfil(selection);
                  }}
                >
                  <label>
                    {modeAvance ? 'Attribuer un profil' : 'Donner un autre rôle'}
                    {modeAvance ? (
                      <select value={profilId} onChange={(ev) => setProfilId(ev.target.value)}>
                        {profils.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.libelle ?? p.code}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <select value={role} onChange={(ev) => setRole(ev.target.value as RoleSimple)}>
                        {roles.map((r) => (
                          <option key={r.code} value={r.code}>
                            {r.libelle}
                          </option>
                        ))}
                      </select>
                    )}
                  </label>
                  <button type="submit" className="bouton" disabled={modeAvance && !profilId}>
                    {modeAvance ? 'Attribuer' : 'Donner'}
                  </button>
                </form>
              )}
            </section>
          </div>
        )}
      </Modal>

      <Modal
        ouvert={modal === 'modifier' && selection !== null}
        onFermer={fermerModal}
        titre="Modifier le compte"
        sousTitre={
          selection
            ? `${selection.nomComplet ?? selection.identifiant} · @${selection.identifiant}`
            : undefined
        }
        largeur="lg"
      >
        {selection && (
          <form className="formulaire" onSubmit={(ev) => void enregistrerModification(ev)}>
            <div className="photo-upload">
              {apercuPhoto ? (
                <img src={apercuPhoto} alt="" className="avatar-circle avatar-lg" />
              ) : (
                <Avatar
                  url={selection.photoProfilUrl}
                  nom={selection.nomComplet ?? selection.identifiant}
                  taille={88}
                  className="avatar-circle avatar-lg"
                />
              )}
              <label className="bouton bouton-secondaire">
                Nouvelle photo
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  hidden
                  onChange={(ev) => choisirPhoto(ev.target.files?.[0] ?? null)}
                />
              </label>
            </div>
            <label>
              Identifiant
              <input value={selection.identifiant} disabled />
            </label>
            <label>
              E-mail
              <input type="email" value={email} onChange={(ev) => setEmail(ev.target.value)} required />
            </label>
            <div className="org-actions org-actions-modal">
              <button type="button" className="bouton bouton-secondaire" onClick={() => setModal('voir')}>
                Annuler
              </button>
              <BoutonIcone
                action="modifier"
                avecLibelle
                libelle={enCours ? 'Enregistrement…' : 'Enregistrer'}
                type="submit"
              />
            </div>
          </form>
        )}
      </Modal>

      <Modal
        ouvert={modal === 'creer'}
        onFermer={fermerModal}
        titre="Nouvel utilisateur"
        sousTitre={
          modeAvance
            ? 'Agent + compte LOCAL + profil initial'
            : 'La personne recevra un e-mail pour choisir son mot de passe.'
        }
        largeur="lg"
      >
        <form className="formulaire" onSubmit={(ev) => void creerCompte(ev)}>
          <div className="photo-upload">
            {apercuPhoto ? (
              <img src={apercuPhoto} alt="" className="avatar-circle avatar-lg" />
            ) : (
              <span className="avatar-circle avatar-lg">?</span>
            )}
            <label className="bouton bouton-secondaire">
              Photo de profil
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                hidden
                onChange={(ev) => choisirPhoto(ev.target.files?.[0] ?? null)}
              />
            </label>
          </div>

          {peutGererAgents && (
            <div className="onglets">
              <button
                type="button"
                className={modeAgent === 'nouveau' ? 'actif' : undefined}
                onClick={() => setModeAgent('nouveau')}
              >
                {modeAvance ? 'Nouvel agent' : 'Nouvelle personne'}
              </button>
              <button
                type="button"
                className={modeAgent === 'existant' ? 'actif' : undefined}
                onClick={() => setModeAgent('existant')}
              >
                {modeAvance ? 'Agent existant' : 'Personne déjà enregistrée'}
              </button>
            </div>
          )}

          {modeAgent === 'existant' ? (
            <label>
              {modeAvance ? 'Agent sans compte' : 'Personne sans compte'}
              <select value={agentId} onChange={(ev) => setAgentId(ev.target.value)} required>
                <option value="">Choisir…</option>
                {agentsSansCompte.map((a) => (
                  <option key={a.id} value={a.id}>
                    {modeAvance ? `${a.matricule} — ` : ''}
                    {a.prenoms} {a.nom}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <>
              <p className="etat">Le matricule de la personne est créé automatiquement.</p>
              <label>
                Nom
                <input value={nom} onChange={(ev) => setNom(ev.target.value)} maxLength={100} required />
              </label>
              <label>
                Prénoms
                <input
                  value={prenoms}
                  onChange={(ev) => setPrenoms(ev.target.value)}
                  maxLength={150}
                  required
                />
              </label>
              {(modeAvance || structures.length > 1) && (
                <label>
                  {modeAvance ? 'Structure' : 'Service'}
                  <select value={structureId} onChange={(ev) => setStructureId(ev.target.value)} required>
                    {structures.map((s) => (
                      <option key={s.id} value={s.id}>
                        {modeAvance ? `${s.code} — ${s.libelle}` : s.libelle}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          )}

          {modeAvance && (
            <>
              <label>
                Identifiant de connexion
                <input
                  value={identifiant}
                  onChange={(ev) => setIdentifiant(ev.target.value)}
                  maxLength={100}
                  required
                />
              </label>
              <p className="etat">
                Un e-mail d’invitation permettra à la personne de choisir elle-même son mot de passe (aucun
                mot de passe n’est attribué ici).
              </p>
            </>
          )}
          <label>
            E-mail
            <input
              type="email"
              value={email}
              onChange={(ev) => setEmail(ev.target.value)}
              required={modeAgent === 'nouveau' || !modeAvance}
            />
          </label>
          {modeAvance ? (
            <label>
              Profil initial
              <select value={profilId} onChange={(ev) => setProfilId(ev.target.value)}>
                {profils.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.libelle ?? p.code}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <fieldset className="simple-choix">
              <legend>Rôle</legend>
              {roles.map((r) => (
                <label key={r.code} className={role === r.code ? 'actif' : undefined}>
                  <input
                    type="radio"
                    name="role-simple"
                    checked={role === r.code}
                    onChange={() => setRole(r.code)}
                  />
                  <Picto vue={r.picto} />
                  <span>
                    <strong>{r.libelle}</strong>
                    <small>{r.aide}</small>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          <button
            type="submit"
            className="bouton"
            // Le service est choisi d'office : attendre qu'il soit chargé.
            disabled={enCours || (modeAgent === 'nouveau' && !structureId)}
          >
            {enCours ? 'Création…' : 'Créer le compte'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
