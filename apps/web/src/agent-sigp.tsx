import type React from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  appeler,
  type BienResume,
  type Categorie,
  ErreurApi,
  type Localisation,
  type PageCategorie,
  type PageLocalisation,
} from './api.js';
import { ChoixBien } from './choix-bien.js';
import { AlerteFlash } from './flash.js';
import { BoutonIcone } from './icones.js';
import { Modal } from './modal.js';

// Types échangés avec l'API (apps/api/src/supervision/supervision.service.ts).
type EtatPoste = 'INCONNU' | 'BON' | 'ATTENTION' | 'PANNE';
type JetonInscription = {
  id: string;
  libelle: string;
  apercu: string;
  expireLe: string;
  nombreInscriptions: number;
  statut: 'ACTIF' | 'EXPIRE' | 'REVOQUE';
  creeLe: string;
  creePar: string;
};
type AlertePoste = {
  id: string;
  code: string;
  libelle: string;
  niveau: 'ATTENTION' | 'PANNE';
  message: string;
  apparueLe: string;
  derniereFoisLe: string;
  resolueLe: string | null;
  demandeInterventionNumero: string | null;
};
type PosteSupervise = {
  id: string;
  nomMachine: string;
  numeroSerie: string | null;
  fabricant: string | null;
  modele: string | null;
  systeme: string | null;
  versionAgent: string | null;
  etat: EtatPoste;
  bien: { id: string; code: string; libelle: string } | null;
  rattachement: 'AUTOMATIQUE' | 'MANUEL' | null;
  inscritLe: string;
  dernierReleveLe: string | null;
  derniereAdresseIp: string | null;
  silencieux: boolean;
  alertesOuvertes: number;
  retire: boolean;
  typeMateriel: string | null;
  /** Inventaire complet demandé, pas encore envoyé par la machine. */
  inventaireDemande: boolean;
  /** Laissé hors du patrimoine par une personne (machine personnelle, de prestataire, de test…). */
  horsPatrimoine: { motif: string; le: string } | null;
};
type Sante = {
  disques: {
    nom: string;
    type: string | null;
    tailleGo: number | null;
    sante: string | null;
    predictionPanne: boolean;
    usurePourcent: number | null;
    temperatureC: number | null;
  }[];
  volumes: { lettre: string; tailleGo: number; libreGo: number }[];
  batterie: { capaciteConcueMwh: number; capacitePleineMwh: number } | null;
  temperatureC: number | null;
  memoireGo: number | null;
  plantages7j: number;
  arretsBrutaux7j: number;
  erreursMemoire7j: number;
  demarreLe: string | null;
};
type Inventaire = {
  recuLe: string;
  materiel: {
    type: string | null;
    processeurs: {
      nom: string;
      coeurs: number | null;
      threads: number | null;
      frequenceMhz: number | null;
    }[];
    memoire: {
      totaleGo: number | null;
      emplacements: number | null;
      barrettes: {
        capaciteGo: number | null;
        vitesseMhz: number | null;
        fabricant: string | null;
        numeroSerie: string | null;
        emplacement: string | null;
      }[];
    };
    carteMere: { fabricant: string | null; modele: string | null; numeroSerie: string | null } | null;
    bios: { fabricant: string | null; version: string | null; date: string | null } | null;
    disques: {
      nom: string;
      type: string | null;
      tailleGo: number | null;
      numeroSerie: string | null;
      bus: string | null;
    }[];
    cartesGraphiques: { nom: string; memoireMo: number | null; versionPilote: string | null }[];
    reseau: { nom: string; mac: string | null; vitesseMbps: number | null }[];
    ecrans: {
      fabricant: string | null;
      modele: string | null;
      numeroSerie: string | null;
      annee: number | null;
    }[];
    imprimantes: { nom: string; pilote: string | null; port: string | null; reseau: boolean }[];
  };
  systeme: {
    nom: string | null;
    version: string | null;
    build: number | null;
    architecture: string | null;
    installeLe: string | null;
    domaine: string | null;
    active: boolean | null;
    adressesIp: string[];
  };
  securite: {
    antivirus: { nom: string; actif: boolean | null; aJour: boolean | null }[] | null;
    pareFeuActif: boolean | null;
    chiffrementDisque: boolean | null;
    derniereMiseAJourLe: string | null;
    redemarrageEnAttente: boolean | null;
  };
  logiciels: { nom: string; version: string | null; editeur: string | null; installeLe: string | null }[];
};
type Changement = {
  categorie: string;
  nature: 'AJOUT' | 'RETRAIT' | 'MODIFICATION';
  description: string;
  detecteLe: string;
};
type DetailPoste = PosteSupervise & {
  adressesMac: string[];
  sante: Sante | null;
  alertes: AlertePoste[];
  releves: { recuLe: string; etat: string }[];
  inventaire: Inventaire | null;
  changements: Changement[];
};
type SuiviInventaire = {
  campagneId: string;
  code: string | null;
  libelle: string;
  statut: string;
  ordinateursSuivis: number;
  ordinateursVus: number;
  autresBiensVus: number;
  nonVus: { posteId: string; nomMachine: string; codeBien: string; dernierReleveLe: string | null }[];
};

const TYPES_MATERIEL: Record<string, string> = {
  PORTABLE: 'Portable',
  FIXE: 'Ordinateur fixe',
  TOUT_EN_UN: 'Tout-en-un',
  SERVEUR: 'Serveur',
  TABLETTE: 'Tablette',
  AUTRE: 'Autre',
};

const ONGLETS_ORDINATEUR = [
  ['etat', 'État'],
  ['materiel', 'Matériel'],
  ['logiciels', 'Logiciels'],
  ['securite', 'Sécurité'],
  ['changements', 'Changements'],
] as const;
type OngletOrdinateur = (typeof ONGLETS_ORDINATEUR)[number][0];

const ETATS: Record<EtatPoste, { libelle: string; ton: string }> = {
  BON: { libelle: 'Bon état', ton: 'succes' },
  ATTENTION: { libelle: 'À surveiller', ton: 'attente' },
  PANNE: { libelle: 'En panne', ton: 'erreur' },
  INCONNU: { libelle: 'Pas encore relevé', ton: 'attente' },
};

const FILTRES = [
  ['tous', 'Toutes'],
  ['panne', 'En panne'],
  ['attention', 'À surveiller'],
  ['silencieux', 'Silencieuses'],
  ['libres', 'À décider'],
  ['hors', 'Hors patrimoine'],
] as const;
type Filtre = (typeof FILTRES)[number][0];

const DUREES = [
  { jours: 7, libelle: '7 jours (conseillé)' },
  { jours: 30, libelle: '30 jours' },
  { jours: 90, libelle: '90 jours (maximum)' },
] as const;

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '—');
const dateHeure = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : 'Jamais';
const SANTE_DISQUE: Record<string, string> = { healthy: 'Bon', warning: 'Fatigué', unhealthy: 'Défaillant' };
const santeDisque = (s: string | null) => (s ? (SANTE_DISQUE[s.toLowerCase()] ?? s) : null);
const nb = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
const go = (n: number | null) => (n == null ? '—' : `${n.toLocaleString('fr-FR')} Go`);

function erreur(e: unknown, defaut: string) {
  return e instanceof ErreurApi ? e.message : defaut;
}

/**
 * Agent SIGP (matrice comparative n° 31) : un petit programme installé sur chaque ordinateur le
 * reconnaît par son numéro de série (même si l'étiquette a été arrachée), le compte pendant les
 * inventaires et fait remonter ses pannes à la maintenance.
 */
export function AgentSigp({
  entiteId,
  peutGerer,
  peutAjouterBien,
  peutModifierBien = false,
  posteInitial,
}: {
  entiteId: string;
  peutGerer: boolean;
  /** Droit de créer des entrées : nécessaire pour ajouter une machine aux biens. */
  peutAjouterBien: boolean;
  /** Droit de modifier les biens : reprendre le relevé dans la description du bien. */
  peutModifierBien?: boolean;
  /** Ouvert depuis une notification. */
  posteInitial?: string | undefined;
}) {
  const [postes, setPostes] = useState<PosteSupervise[]>([]);
  const [jetons, setJetons] = useState<JetonInscription[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [filtre, setFiltre] = useState<Filtre>('tous');
  const [nouveauJeton, setNouveauJeton] = useState<{ libelle: string; dureeJours: number } | null>(null);
  const [jetonCree, setJetonCree] = useState<string | null>(null);
  const [copie, setCopie] = useState<string | null>(null);
  const [detail, setDetail] = useState<DetailPoste | null>(null);
  const [bienChoisi, setBienChoisi] = useState<BienResume | null>(null);
  const [motifRetrait, setMotifRetrait] = useState<string | null>(null);
  const [ongletDetail, setOngletDetail] = useState<OngletOrdinateur>('etat');
  const [inventaires, setInventaires] = useState<SuiviInventaire[]>([]);

  const charger = useCallback(async () => {
    try {
      const [p, j, i] = await Promise.all([
        appeler<PosteSupervise[]>('/api/v1/agent-sigp/gestion/postes', { entiteId }),
        peutGerer
          ? appeler<JetonInscription[]>('/api/v1/agent-sigp/gestion/jetons', { entiteId })
          : Promise.resolve([]),
        appeler<SuiviInventaire[]>('/api/v1/agent-sigp/gestion/inventaires', { entiteId }).catch(() => []),
      ]);
      setPostes(p);
      setJetons(j);
      setInventaires(i);
    } catch (e) {
      setMessage(erreur(e, 'Chargement impossible.'));
    }
  }, [entiteId, peutGerer]);

  const ouvrir = useCallback(
    async (id: string) => {
      try {
        setBienChoisi(null);
        setMotifRetrait(null);
        setOngletDetail('etat');
        setDetail(await appeler<DetailPoste>(`/api/v1/agent-sigp/gestion/postes/${id}`, { entiteId }));
      } catch (e) {
        setMessage(erreur(e, 'Machine introuvable.'));
      }
    },
    [entiteId],
  );

  useEffect(() => {
    void charger();
  }, [charger]);
  useEffect(() => {
    if (posteInitial) void ouvrir(posteInitial);
  }, [posteInitial, ouvrir]);

  const actifs = useMemo(() => postes.filter((p) => !p.retire), [postes]);
  const compte = useMemo(
    () => ({
      tous: actifs.length,
      panne: actifs.filter((p) => p.etat === 'PANNE').length,
      attention: actifs.filter((p) => p.etat === 'ATTENTION').length,
      silencieux: actifs.filter((p) => p.silencieux).length,
      libres: actifs.filter((p) => !p.bien && !p.horsPatrimoine).length,
      hors: actifs.filter((p) => !p.bien && p.horsPatrimoine).length,
    }),
    [actifs],
  );
  const affiches = actifs.filter((p) =>
    filtre === 'panne'
      ? p.etat === 'PANNE'
      : filtre === 'attention'
        ? p.etat === 'ATTENTION'
        : filtre === 'silencieux'
          ? p.silencieux
          : filtre === 'libres'
            ? !p.bien && !p.horsPatrimoine
            : filtre === 'hors'
              ? !p.bien && !!p.horsPatrimoine
              : true,
  );
  const origine = typeof window === 'undefined' ? 'https://sigp-web.onrender.com' : window.location.origin;

  async function creerJeton(f: { libelle: string; dureeJours: number }) {
    setEnCours(true);
    setMessage(null);
    try {
      const r = await appeler<{ jeton: string }>('/api/v1/agent-sigp/gestion/jetons', {
        entiteId,
        method: 'POST',
        corps: { libelle: f.libelle.trim(), dureeJours: f.dureeJours },
      });
      setNouveauJeton(null);
      setCopie(null);
      setJetonCree(r.jeton);
      await charger();
    } catch (e) {
      setMessage(erreur(e, 'Création refusée.'));
    } finally {
      setEnCours(false);
    }
  }

  async function revoquerJeton(j: JetonInscription) {
    setEnCours(true);
    try {
      await appeler(`/api/v1/agent-sigp/gestion/jetons/${j.id}/revocation`, {
        entiteId,
        method: 'POST',
        corps: {},
      });
      setMessage(
        `✓ Jeton « ${j.libelle} » révoqué : il n’inscrit plus de machine. Les machines déjà inscrites continuent.`,
      );
      await charger();
    } catch (e) {
      setMessage(erreur(e, 'Révocation refusée.'));
    } finally {
      setEnCours(false);
    }
  }

  async function rattacher(poste: DetailPoste, bienId: string | null) {
    setEnCours(true);
    try {
      const d = await appeler<DetailPoste>(`/api/v1/agent-sigp/gestion/postes/${poste.id}/rattachement`, {
        entiteId,
        method: 'POST',
        corps: { bienId },
      });
      setDetail(d);
      setBienChoisi(null);
      await charger();
    } catch (e) {
      setMessage(erreur(e, 'Rattachement refusé.'));
    } finally {
      setEnCours(false);
    }
  }

  /** Demande l'inventaire complet d'une machine, ou de toutes : chacune l'envoie à son prochain passage. */
  async function demanderInventaire(poste: DetailPoste | null) {
    setEnCours(true);
    try {
      const r = await appeler<{ machines: number }>('/api/v1/agent-sigp/gestion/demandes-inventaire', {
        entiteId,
        method: 'POST',
        corps: poste ? { posteId: poste.id } : {},
      });
      if (poste) {
        setDetail(await appeler<DetailPoste>(`/api/v1/agent-sigp/gestion/postes/${poste.id}`, { entiteId }));
      } else {
        setMessage(
          r.machines === 0
            ? 'Aucun ordinateur suivi pour l’instant.'
            : `✓ Inventaire demandé à ${r.machines} ordinateur${r.machines > 1 ? 's' : ''} : chacun l’enverra dans l’heure, dès qu’il est allumé.`,
        );
      }
      await charger();
    } catch (e) {
      setMessage(erreur(e, 'Demande refusée.'));
    } finally {
      setEnCours(false);
    }
  }

  async function retirer(poste: DetailPoste, motif: string) {
    setEnCours(true);
    try {
      await appeler(`/api/v1/agent-sigp/gestion/postes/${poste.id}/retrait`, {
        entiteId,
        method: 'POST',
        corps: { motif: motif.trim() },
      });
      setDetail(null);
      setMessage(`✓ « ${poste.nomMachine} » retirée : sa clé ne fonctionne plus.`);
      await charger();
    } catch (e) {
      setMessage(erreur(e, 'Retrait refusé.'));
    } finally {
      setEnCours(false);
    }
  }

  async function copier(texte: string, quoi: string) {
    try {
      await navigator.clipboard.writeText(texte);
      setCopie(quoi);
    } catch {
      setMessage('Copie impossible : sélectionnez le texte et copiez-le à la main.');
    }
  }

  // Déploiement sur tout un parc (stratégie de groupe, Intune) : l'assistant sans fenêtre.
  const commande = jetonCree ? `Installer-Agent-SIGP.exe /S /SERVEUR=${origine} /JETON=${jetonCree}` : '';

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Agent SIGP sur les ordinateurs</h1>
            <p>
              Un petit programme installé sur chaque ordinateur Windows le reconnaît par son numéro de série,
              même sans étiquette, relève tout son matériel et ses logiciels, surveille sa sécurité, le compte
              pendant les inventaires et signale ses pannes à la maintenance.
            </p>
          </div>
          {peutGerer && (
            <div className="agent-sigp-actions">
              {postes.some((p) => !p.retire) && (
                <button
                  type="button"
                  className="bouton"
                  disabled={enCours}
                  title="Chaque ordinateur envoie son matériel, ses logiciels et sa sécurité dans l’heure"
                  onClick={() => void demanderInventaire(null)}
                >
                  Relever l’inventaire de tous les ordinateurs
                </button>
              )}
              <BoutonIcone
                action="cle"
                avecLibelle
                libelle="Créer un jeton d’installation"
                onClick={() => setNouveauJeton({ libelle: '', dureeJours: 7 })}
              />
            </div>
          )}
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />
          <div className="agent-sigp-resume">
            {FILTRES.map(([cle, libelle]) => (
              <button
                key={cle}
                type="button"
                className={`agent-sigp-filtre${filtre === cle ? ' actif' : ''}${cle === 'panne' && compte.panne > 0 ? ' alerte' : ''}`}
                aria-pressed={filtre === cle}
                onClick={() => setFiltre(cle)}
              >
                <strong>{compte[cle]}</strong>
                <span>{libelle}</span>
              </button>
            ))}
          </div>
          <div className="table-wrap">
            <table
              className="tableau tableau-hover org-table"
              aria-label="Ordinateurs suivis par l’agent SIGP"
            >
              <thead>
                <tr>
                  <th>Ordinateur</th>
                  <th>Bien dans SIGP</th>
                  <th>État</th>
                  <th>Dernier relevé</th>
                  <th className="col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {affiches.length === 0 && (
                  <tr>
                    <td colSpan={5}>
                      {actifs.length === 0
                        ? 'Aucun ordinateur pour l’instant : installez l’agent (explications ci-dessous).'
                        : 'Aucun ordinateur dans ce filtre.'}
                    </td>
                  </tr>
                )}
                {affiches.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.nomMachine}</strong>
                      <br />
                      <small className="muted">
                        {p.typeMateriel ? `${TYPES_MATERIEL[p.typeMateriel] ?? p.typeMateriel} · ` : ''}
                        {[p.fabricant, p.modele].filter(Boolean).join(' ') || 'Modèle inconnu'}
                        {p.numeroSerie ? ` · n° ${p.numeroSerie}` : ''}
                        {p.inventaireDemande ? ' · inventaire demandé' : ''}
                      </small>
                    </td>
                    <td>
                      {p.bien ? (
                        <>
                          <strong>{p.bien.code}</strong>
                          <br />
                          <small className="muted">
                            {p.bien.libelle}
                            {p.rattachement === 'AUTOMATIQUE' ? ' · reconnu par son n° de série' : ''}
                          </small>
                        </>
                      ) : p.horsPatrimoine ? (
                        <>
                          <span className="badge-attribution">Hors patrimoine</span>
                          <br />
                          <small className="muted">{p.horsPatrimoine.motif}</small>
                        </>
                      ) : (
                        <span className="badge-attribution badge-attribution-attente">À décider</span>
                      )}
                    </td>
                    <td>
                      <span className={`badge-attribution badge-attribution-${ETATS[p.etat].ton}`}>
                        {ETATS[p.etat].libelle}
                      </span>
                      {p.alertesOuvertes > 0 && (
                        <>
                          <br />
                          <small className="muted">
                            {p.alertesOuvertes} alerte{p.alertesOuvertes > 1 ? 's' : ''}
                          </small>
                        </>
                      )}
                    </td>
                    <td>
                      {dateHeure(p.dernierReleveLe)}
                      {p.silencieux && (
                        <>
                          <br />
                          <span className="badge-attribution badge-attribution-attente">
                            Silencieuse depuis 7 jours
                          </span>
                        </>
                      )}
                    </td>
                    <td className="col-actions">
                      <BoutonIcone
                        action="voir"
                        libelle="Voir la machine"
                        onClick={() => void ouvrir(p.id)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {inventaires.map((c) => (
            <section
              key={c.campagneId}
              className="agent-sigp-inventaire"
              aria-label={`Inventaire ${c.libelle}`}
            >
              <h2>
                Inventaire en cours : {c.libelle}
                {c.code ? <small className="muted"> ({c.code})</small> : null}
              </h2>
              {c.ordinateursSuivis === 0 ? (
                <p className="muted">
                  Aucun ordinateur suivi par l’agent n’est dans cet inventaire : rattachez les machines à
                  leurs biens pour qu’elles se comptent seules.
                </p>
              ) : (
                <>
                  <div className="agent-sigp-jauge" aria-hidden>
                    <span
                      style={{ width: `${Math.round((c.ordinateursVus / c.ordinateursSuivis) * 100)}%` }}
                    />
                  </div>
                  <p>
                    <strong>
                      {c.ordinateursVus} ordinateur{c.ordinateursVus > 1 ? 's' : ''} sur {c.ordinateursSuivis}
                    </strong>{' '}
                    déjà compté{c.ordinateursVus > 1 ? 's' : ''} par l’agent, sans scanner d’étiquette
                    {c.autresBiensVus > 0
                      ? `, et ${c.autresBiensVus} écran${c.autresBiensVus > 1 ? 's' : ''} reconnu${c.autresBiensVus > 1 ? 's' : ''} par son numéro de série`
                      : ''}
                    .
                  </p>
                  {c.nonVus.length > 0 && (
                    <details>
                      <summary>
                        {c.nonVus.length} ordinateur{c.nonVus.length > 1 ? 's' : ''} pas encore vu
                        {c.nonVus.length > 1 ? 's' : ''} : à allumer ou à chercher sur place
                      </summary>
                      <ul>
                        {c.nonVus.map((n) => (
                          <li key={n.posteId}>
                            <button
                              type="button"
                              className="lien-action"
                              onClick={() => void ouvrir(n.posteId)}
                            >
                              {n.nomMachine}
                            </button>{' '}
                            — bien {n.codeBien} · dernier signe de vie : {dateHeure(n.dernierReleveLe)}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </>
              )}
            </section>
          ))}

          <details className="agent-sigp-aide" open={actifs.length === 0}>
            <summary>Installer l’agent sur les ordinateurs</summary>
            <ol>
              <li>
                Téléchargez l’installation :{' '}
                <a href="/telechargements/Installer-Agent-SIGP.exe" download>
                  Installer-Agent-SIGP.exe
                </a>{' '}
                (Windows 10 et 11, tous processeurs : Intel, AMD ou ARM).
              </li>
              <li>
                {peutGerer
                  ? 'Créez un jeton d’installation (bouton en haut).'
                  : 'Demandez un jeton d’installation à votre administrateur SIGP.'}
              </li>
              <li>
                Sur chaque ordinateur, double-cliquez sur le fichier, acceptez la demande de Windows et collez
                le jeton. L’icône <strong>Agent SIGP</strong> apparaît sur le bureau et dans le menu Démarrer
                : elle montre l’état de l’agent et permet d’envoyer l’inventaire tout de suite. Le service
                informatique peut aussi installer tout le parc sans fenêtre :{' '}
                <code>Installer-Agent-SIGP.exe /S /SERVEUR=… /JETON=…</code> (stratégie de groupe, Intune).
              </li>
              <li>
                L’ordinateur apparaît ici aussitôt. S’il a le même numéro de série qu’un bien de SIGP, il y
                est rattaché tout seul ; sinon il est « À décider » : ouvrez-le et choisissez de l’ajouter aux
                biens (fiche pré-remplie), de le relier à un bien existant ou de ne pas l’ajouter.
              </li>
            </ol>
            <ul>
              <li>
                L’agent relève l’état de la machine, son matériel et les logiciels installés pour tous. Il ne
                lit jamais les fichiers, les documents, la navigation, l’écran ou le clavier. La commande{' '}
                <code>sigp-agent.exe apercu</code> montre exactement ce qui est envoyé.
              </li>
              <li>
                Il envoie un relevé chaque heure, en HTTPS, avec une clé propre à la machine, chiffrée par
                Windows.
              </li>
              <li>
                Tant que l’installation n’est pas signée numériquement, Windows peut afficher « Windows a
                protégé votre ordinateur » quand on la lance à la main : cliquez sur « Informations
                complémentaires » puis « Exécuter quand même ». Un déploiement par le service informatique
                n’affiche pas ce message.
              </li>
              <li>
                Pendant un inventaire ouvert, un ordinateur vu en marche compte comme trouvé à son lieu prévu,
                avec la mention « Vu en marche par l’agent SIGP ».
              </li>
              <li>
                Pour retirer l’agent d’une machine : Paramètres Windows › Applications installées › Agent SIGP
                › Désinstaller.
              </li>
              <li>
                Fichiers seuls, sans assistant (usage avancé) :{' '}
                <a href="/telechargements/sigp-agent.exe" download>
                  sigp-agent.exe
                </a>{' '}
                ou{' '}
                <a href="/telechargements/sigp-agent-arm64.exe" download>
                  sigp-agent-arm64.exe
                </a>
                .
              </li>
            </ul>
          </details>
        </div>
      </div>

      {peutGerer && (
        <div className="ak-card">
          <div className="ak-card-header">
            <div>
              <h2>Jetons d’installation</h2>
              <p>Un jeton sert à inscrire des machines pendant sa durée. Il n’ouvre aucun accès aux biens.</p>
            </div>
          </div>
          <div className="ak-card-body">
            <div className="table-wrap">
              <table className="tableau org-table" aria-label="Jetons d’installation">
                <thead>
                  <tr>
                    <th>Nom</th>
                    <th>Jeton</th>
                    <th>Valable jusqu’au</th>
                    <th>Machines inscrites</th>
                    <th>Statut</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {jetons.length === 0 && (
                    <tr>
                      <td colSpan={6}>Aucun jeton pour l’instant.</td>
                    </tr>
                  )}
                  {jetons.map((j) => (
                    <tr key={j.id}>
                      <td>
                        <strong>{j.libelle}</strong>
                        <br />
                        <small className="muted">
                          Créé le {date(j.creeLe)} par {j.creePar}
                        </small>
                      </td>
                      <td>
                        <code>{j.apercu}</code>
                      </td>
                      <td>{date(j.expireLe)}</td>
                      <td>{j.nombreInscriptions}</td>
                      <td>
                        <span
                          className={`badge-attribution badge-attribution-${j.statut === 'ACTIF' ? 'succes' : j.statut === 'EXPIRE' ? 'attente' : 'erreur'}`}
                        >
                          {j.statut === 'ACTIF' ? 'Actif' : j.statut === 'EXPIRE' ? 'Expiré' : 'Révoqué'}
                        </span>
                      </td>
                      <td className="col-actions">
                        {j.statut === 'ACTIF' && (
                          <BoutonIcone
                            action="supprimer"
                            libelle="Révoquer le jeton"
                            disabled={enCours}
                            onClick={() => void revoquerJeton(j)}
                          />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <Modal
        ouvert={nouveauJeton != null}
        onFermer={() => setNouveauJeton(null)}
        titre="Créer un jeton d’installation"
        sousTitre="Choisissez la durée la plus courte possible : le temps d’équiper les machines."
      >
        {nouveauJeton && (
          <form
            className="formulaire"
            onSubmit={(e) => {
              e.preventDefault();
              void creerJeton(nouveauJeton);
            }}
          >
            <label>
              Nom du jeton
              <input
                required
                minLength={3}
                maxLength={80}
                placeholder="Ex. Ordinateurs du siège, décembre"
                value={nouveauJeton.libelle}
                onChange={(e) => setNouveauJeton({ ...nouveauJeton, libelle: e.target.value })}
              />
            </label>
            <label>
              Durée de validité
              <select
                value={nouveauJeton.dureeJours}
                onChange={(e) => setNouveauJeton({ ...nouveauJeton, dureeJours: Number(e.target.value) })}
              >
                {DUREES.map((d) => (
                  <option key={d.jours} value={d.jours}>
                    {d.libelle}
                  </option>
                ))}
              </select>
            </label>
            <div className="agent-sigp-actions">
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => setNouveauJeton(null)}
              >
                Annuler
              </button>
              <button type="submit" className="bouton" disabled={enCours}>
                Créer le jeton
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        ouvert={jetonCree != null}
        onFermer={() => setJetonCree(null)}
        titre="Jeton créé : copiez-le maintenant"
        sousTitre="Il ne sera plus jamais affiché. Ne l’envoyez pas par e-mail ; donnez-le au service informatique de vive voix ou dans son coffre à secrets."
        largeur="lg"
      >
        {jetonCree && (
          <div className="agent-sigp-jeton">
            <p>
              Sur chaque ordinateur, lancez{' '}
              <a href="/telechargements/Installer-Agent-SIGP.exe" download>
                Installer-Agent-SIGP.exe
              </a>{' '}
              et collez ce jeton quand l’assistant le demande :
            </p>
            <pre className="cles-api-exemple">{jetonCree}</pre>
            <details>
              <summary>Pour le service informatique : installer sur tout le parc sans fenêtre</summary>
              <pre className="cles-api-exemple">{commande}</pre>
            </details>
            <div className="agent-sigp-actions">
              <button
                type="button"
                className="bouton bouton-secondaire"
                onClick={() => void copier(commande, 'commande')}
              >
                {copie === 'commande' ? '✓ Commande copiée' : 'Copier la commande du parc'}
              </button>
              <button type="button" className="bouton" onClick={() => void copier(jetonCree, 'jeton')}>
                {copie === 'jeton' ? '✓ Jeton copié' : 'Copier le jeton'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        ouvert={detail != null}
        onFermer={() => setDetail(null)}
        titre={detail?.nomMachine ?? ''}
        sousTitre={
          detail
            ? `${[detail.fabricant, detail.modele].filter(Boolean).join(' ')}${detail.numeroSerie ? ` · n° de série ${detail.numeroSerie}` : ''}`
            : ''
        }
        largeur="lg"
      >
        {detail && (
          <div className="agent-sigp-detail">
            {detail.inventaireDemande ? (
              <p className="agent-sigp-demande">
                Inventaire demandé : l’ordinateur l’enverra dans l’heure, dès qu’il est allumé.
              </p>
            ) : (
              peutGerer &&
              !detail.retire && (
                <p className="agent-sigp-demande">
                  <button
                    type="button"
                    className="bouton"
                    disabled={enCours}
                    onClick={() => void demanderInventaire(detail)}
                  >
                    Relever l’inventaire de cet ordinateur
                  </button>{' '}
                  <small className="muted">Matériel, logiciels et sécurité à jour, reçus dans l’heure.</small>
                </p>
              )
            )}
            <div className="agent-sigp-onglets" role="tablist">
              {ONGLETS_ORDINATEUR.map(([cle, libelle]) => (
                <button
                  key={cle}
                  type="button"
                  role="tab"
                  aria-selected={ongletDetail === cle}
                  className={ongletDetail === cle ? 'actif' : undefined}
                  onClick={() => setOngletDetail(cle)}
                >
                  {libelle}
                  {cle === 'logiciels' && detail.inventaire ? ` (${detail.inventaire.logiciels.length})` : ''}
                </button>
              ))}
            </div>
            {ongletDetail !== 'etat' ? (
              <InventaireOrdinateur detail={detail} onglet={ongletDetail} />
            ) : (
              <>
                <EtatOrdinateur detail={detail} />

                <h3>Bien dans SIGP</h3>
                {detail.bien ? (
                  <p>
                    <strong>{detail.bien.code}</strong> — {detail.bien.libelle}
                    {detail.rattachement === 'AUTOMATIQUE'
                      ? ' (reconnu par son numéro de série)'
                      : ' (rattaché à la main)'}
                    {peutGerer && !detail.retire && (
                      <>
                        {' '}
                        <button
                          type="button"
                          className="lien-action"
                          disabled={enCours}
                          onClick={() => void rattacher(detail, null)}
                        >
                          Détacher
                        </button>
                      </>
                    )}
                  </p>
                ) : peutGerer && !detail.retire ? (
                  <DecisionPatrimoine
                    entiteId={entiteId}
                    detail={detail}
                    peutAjouterBien={peutAjouterBien}
                    onDetail={(d, texte) => {
                      setDetail(d);
                      if (texte) setMessage(texte);
                      void charger();
                    }}
                    relier={
                      <div className="agent-sigp-rattacher">
                        <ChoixBien
                          entiteId={entiteId}
                          statuts={['EN_SERVICE', 'EN_STOCK', 'EN_PRET']}
                          bien={bienChoisi}
                          onChoisir={setBienChoisi}
                        />
                        {bienChoisi && (
                          <button
                            type="button"
                            className="bouton"
                            disabled={enCours}
                            onClick={() => void rattacher(detail, bienChoisi.id)}
                          >
                            Relier à ce bien
                          </button>
                        )}
                      </div>
                    }
                  />
                ) : detail.horsPatrimoine ? (
                  <p className="muted">Laissé hors du patrimoine : {detail.horsPatrimoine.motif}</p>
                ) : (
                  <p className="muted">Aucun bien rattaché.</p>
                )}
                {detail.bien && peutGerer && peutModifierBien && !detail.retire && (
                  <CompleterDescription entiteId={entiteId} posteId={detail.id} />
                )}

                {peutGerer && !detail.retire && (
                  <div className="agent-sigp-retrait">
                    {motifRetrait == null ? (
                      <button
                        type="button"
                        className="bouton bouton-secondaire"
                        onClick={() => setMotifRetrait('')}
                      >
                        Retirer cette machine
                      </button>
                    ) : (
                      <form
                        className="formulaire"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void retirer(detail, motifRetrait);
                        }}
                      >
                        <label>
                          Pourquoi la retirer ? (sa clé cessera de fonctionner)
                          <input
                            required
                            minLength={3}
                            maxLength={300}
                            placeholder="Ex. machine sortie du parc, volée, réinstallée"
                            value={motifRetrait}
                            onChange={(e) => setMotifRetrait(e.target.value)}
                          />
                        </label>
                        <div className="agent-sigp-actions">
                          <button
                            type="button"
                            className="bouton bouton-secondaire"
                            onClick={() => setMotifRetrait(null)}
                          >
                            Annuler
                          </button>
                          <button type="submit" className="bouton bouton-danger" disabled={enCours}>
                            Retirer
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

/** Pannes, alertes et état du matériel d'un ordinateur suivi. */
export function EtatOrdinateur({ detail }: { detail: DetailPoste }) {
  return (
    <>
      <p>
        <span className={`badge-attribution badge-attribution-${ETATS[detail.etat].ton}`}>
          {ETATS[detail.etat].libelle}
        </span>{' '}
        <small className="muted">
          Dernier relevé : {dateHeure(detail.dernierReleveLe)}
          {detail.derniereAdresseIp ? ` depuis ${detail.derniereAdresseIp}` : ''} ·{' '}
          {detail.systeme ?? 'Windows'} · agent {detail.versionAgent ?? '?'}
        </small>
      </p>

      <h3>Pannes et alertes</h3>
      {detail.alertes.length === 0 ? (
        <p className="muted">Aucune alerte.</p>
      ) : (
        <ul className="agent-sigp-alertes">
          {detail.alertes.map((a) => (
            <li key={a.id} className={a.resolueLe ? 'resolue' : a.niveau === 'PANNE' ? 'panne' : 'attention'}>
              <strong>{a.libelle}</strong> — {a.message}
              <br />
              <small className="muted">
                Depuis le {dateHeure(a.apparueLe)}
                {a.resolueLe ? ` · résolue le ${dateHeure(a.resolueLe)}` : ''}
                {a.demandeInterventionNumero
                  ? ` · demande d’intervention ${a.demandeInterventionNumero}`
                  : ''}
              </small>
            </li>
          ))}
        </ul>
      )}

      {detail.sante && (
        <>
          <h3>État du matériel</h3>
          <table className="tableau agent-sigp-sante">
            <tbody>
              {detail.sante.disques.map((d, i) => (
                <tr key={`d${i}`}>
                  <th>Disque {d.nom}</th>
                  <td>
                    {[
                      d.type,
                      go(d.tailleGo),
                      santeDisque(d.sante),
                      d.usurePourcent != null ? `usure ${nb(d.usurePourcent)} %` : null,
                      d.temperatureC != null ? `${nb(d.temperatureC)} °C` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    {d.predictionPanne ? ' · panne annoncée' : ''}
                  </td>
                </tr>
              ))}
              {detail.sante.volumes.map((v) => (
                <tr key={v.lettre}>
                  <th>Lecteur {v.lettre}</th>
                  <td>
                    {go(v.libreGo)} libres sur {go(v.tailleGo)}
                  </td>
                </tr>
              ))}
              {detail.sante.batterie && (
                <tr>
                  <th>Batterie</th>
                  <td>
                    {Math.round(
                      (detail.sante.batterie.capacitePleineMwh / detail.sante.batterie.capaciteConcueMwh) *
                        100,
                    )}{' '}
                    % de sa charge d’origine
                  </td>
                </tr>
              )}
              <tr>
                <th>Mémoire</th>
                <td>{go(detail.sante.memoireGo)}</td>
              </tr>
              {detail.sante.temperatureC != null && (
                <tr>
                  <th>Température</th>
                  <td>{nb(detail.sante.temperatureC)} °C</td>
                </tr>
              )}
              <tr>
                <th>Sur 7 jours</th>
                <td>
                  {detail.sante.plantages7j} plantage(s), {detail.sante.arretsBrutaux7j} arrêt(s) brutal(aux),{' '}
                  {detail.sante.erreursMemoire7j} erreur(s) matérielle(s) grave(s)
                </td>
              </tr>
              {detail.sante.demarreLe && (
                <tr>
                  <th>Démarrée le</th>
                  <td>{dateHeure(detail.sante.demarreLe)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}

const oui = (v: boolean | null, vrai: string, faux: string) => (v === null ? 'Inconnu' : v ? vrai : faux);
const jour = (d: string | null) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('fr-FR') : '—');

function Lignes({ lignes }: { lignes: (readonly [string, React.ReactNode] | false | null)[] }) {
  return (
    <table className="tableau agent-sigp-sante">
      <tbody>
        {lignes
          .filter((l): l is readonly [string, React.ReactNode] => !!l)
          .map(([titre, valeur], i) => (
            <tr key={`${titre}${i}`}>
              <th>{titre}</th>
              <td>{valeur}</td>
            </tr>
          ))}
      </tbody>
    </table>
  );
}

/** Inventaire complet d'un ordinateur : matériel, logiciels, sécurité et changements. */
export function InventaireOrdinateur({
  detail,
  onglet,
}: {
  detail: DetailPoste;
  onglet: Exclude<OngletOrdinateur, 'etat'>;
}) {
  const [recherche, setRecherche] = useState('');
  const inv = detail.inventaire;
  if (onglet === 'changements') {
    return detail.changements.length === 0 ? (
      <p className="muted">
        Aucun changement constaté. À chaque inventaire, SIGP compare la machine à l’inventaire précédent :
        pièce retirée ou ajoutée, écran ou imprimante, logiciel installé ou désinstallé.
      </p>
    ) : (
      <ul className="agent-sigp-changements">
        {detail.changements.map((c, i) => (
          <li
            key={i}
            className={c.nature === 'RETRAIT' ? 'retrait' : c.nature === 'AJOUT' ? 'ajout' : 'modification'}
          >
            <small className="muted">{dateHeure(c.detecteLe)}</small> {c.description}
          </li>
        ))}
      </ul>
    );
  }
  if (!inv) {
    return (
      <p className="muted">
        Inventaire pas encore reçu. L’agent l’envoie à son installation, quand un inventaire est lancé, ou
        quand on clique « Relever l’inventaire ». Sur la machine : icône « Agent SIGP », bouton « Relever
        l’inventaire ».
      </p>
    );
  }
  const m = inv.materiel;
  const recu = <p className="muted">Inventaire du {dateHeure(inv.recuLe)}.</p>;
  if (onglet === 'materiel') {
    return (
      <>
        {recu}
        <Lignes
          lignes={[
            ['Type', m.type ? (TYPES_MATERIEL[m.type] ?? m.type) : '—'],
            ['Fabricant et modèle', [detail.fabricant, detail.modele].filter(Boolean).join(' ') || '—'],
            ['Numéro de série', detail.numeroSerie ?? '—'],
            ...m.processeurs.map(
              (p) =>
                [
                  'Processeur',
                  [
                    p.nom,
                    p.coeurs ? `${p.coeurs} cœurs` : null,
                    p.frequenceMhz ? `${nb(p.frequenceMhz / 1000)} GHz` : null,
                  ]
                    .filter(Boolean)
                    .join(' · '),
                ] as const,
            ),
            [
              'Mémoire',
              `${go(m.memoire.totaleGo)}${m.memoire.emplacements ? ` · ${m.memoire.barrettes.length} barrette(s) sur ${m.memoire.emplacements} emplacement(s)` : ''}`,
            ],
            ...m.memoire.barrettes.map(
              (b) =>
                [
                  `  Barrette ${b.emplacement ?? ''}`.trim(),
                  [
                    go(b.capaciteGo),
                    b.vitesseMhz ? `${b.vitesseMhz} MHz` : null,
                    b.fabricant,
                    b.numeroSerie ? `n° ${b.numeroSerie}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · '),
                ] as const,
            ),
            ...m.disques.map(
              (d) =>
                [
                  `Disque ${d.nom}`,
                  [d.type, go(d.tailleGo), d.bus, d.numeroSerie ? `n° ${d.numeroSerie}` : null]
                    .filter(Boolean)
                    .join(' · '),
                ] as const,
            ),
            ...m.cartesGraphiques.map(
              (g) =>
                [
                  'Carte graphique',
                  [
                    g.nom,
                    g.memoireMo ? `${nb(g.memoireMo / 1024)} Go` : null,
                    g.versionPilote ? `pilote ${g.versionPilote}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · '),
                ] as const,
            ),
            m.carteMere && [
              'Carte mère',
              [
                m.carteMere.fabricant,
                m.carteMere.modele,
                m.carteMere.numeroSerie ? `n° ${m.carteMere.numeroSerie}` : null,
              ]
                .filter(Boolean)
                .join(' · '),
            ],
            m.bios && [
              'BIOS',
              [m.bios.fabricant, m.bios.version, m.bios.date ? `du ${jour(m.bios.date)}` : null]
                .filter(Boolean)
                .join(' · '),
            ],
            ...m.reseau.map(
              (r) =>
                [
                  'Carte réseau',
                  [r.nom, r.mac, r.vitesseMbps ? `${r.vitesseMbps} Mbit/s` : null]
                    .filter(Boolean)
                    .join(' · '),
                ] as const,
            ),
            ...m.ecrans.map(
              (e) =>
                [
                  'Écran',
                  [
                    [e.fabricant, e.modele].filter(Boolean).join(' ') || 'Écran',
                    e.numeroSerie ? `n° ${e.numeroSerie}` : null,
                    e.annee ? `fabriqué en ${e.annee}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · '),
                ] as const,
            ),
            ...m.imprimantes.map(
              (i) => ['Imprimante', [i.nom, i.reseau ? 'réseau' : null].filter(Boolean).join(' · ')] as const,
            ),
            [
              'Système',
              [inv.systeme.nom, inv.systeme.version, inv.systeme.architecture].filter(Boolean).join(' · '),
            ],
            ['Windows installé le', jour(inv.systeme.installeLe)],
            ['Domaine ou groupe de travail', inv.systeme.domaine ?? '—'],
            ['Adresses IP', inv.systeme.adressesIp.join(', ') || '—'],
          ]}
        />
      </>
    );
  }
  if (onglet === 'securite') {
    const s = inv.securite;
    return (
      <>
        {recu}
        <Lignes
          lignes={[
            [
              'Antivirus',
              s.antivirus === null
                ? 'Non renseigné par Windows'
                : s.antivirus.length === 0
                  ? 'Aucun'
                  : s.antivirus
                      .map(
                        (a) =>
                          `${a.nom} : ${oui(a.actif, 'actif', s.antivirus?.some((b) => b.actif) ? 'en veille (un autre antivirus protège)' : 'désactivé')}${a.actif ? `, ${oui(a.aJour, 'à jour', 'pas à jour')}` : ''}`,
                      )
                      .join(' · '),
            ],
            ['Pare-feu', oui(s.pareFeuActif, 'Actif', 'Désactivé')],
            ['Licence Windows', oui(inv.systeme.active, 'Activée', 'Non activée')],
            ['Dernière mise à jour Windows', jour(s.derniereMiseAJourLe)],
            [
              'Redémarrage en attente',
              oui(s.redemarrageEnAttente, 'Oui, pour finir des mises à jour', 'Non'),
            ],
            ['Disque chiffré (BitLocker)', oui(s.chiffrementDisque, 'Oui', 'Non')],
          ]}
        />
      </>
    );
  }
  const q = recherche.trim().toLowerCase();
  const logiciels = q
    ? inv.logiciels.filter((l) => `${l.nom} ${l.editeur ?? ''}`.toLowerCase().includes(q))
    : inv.logiciels;
  return (
    <>
      {recu}
      <input
        className="agent-sigp-recherche"
        type="search"
        placeholder="Chercher un logiciel ou un éditeur"
        aria-label="Chercher un logiciel"
        value={recherche}
        onChange={(e) => setRecherche(e.target.value)}
      />
      <div className="table-wrap">
        <table className="tableau org-table" aria-label="Logiciels installés">
          <thead>
            <tr>
              <th>Logiciel</th>
              <th>Version</th>
              <th>Éditeur</th>
              <th>Installé le</th>
            </tr>
          </thead>
          <tbody>
            {logiciels.length === 0 && (
              <tr>
                <td colSpan={4}>Aucun logiciel.</td>
              </tr>
            )}
            {logiciels.map((l) => (
              <tr key={l.nom}>
                <td>{l.nom}</td>
                <td>{l.version ?? '—'}</td>
                <td>{l.editeur ?? '—'}</td>
                <td>{jour(l.installeLe)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const MOTIFS_HORS_PATRIMOINE = [
  'Ordinateur personnel',
  'Ordinateur d’un prestataire ou d’un partenaire',
  'Machine de test ou machine virtuelle',
];

/** Une catégorie sans règles d'amortissement validées ne peut pas encore recevoir de bien. */
const utilisable = (c: Categorie) => c.parametresComptables != null;

const TYPES_LIBELLE: Record<string, string> = {
  PORTABLE: 'Ordinateur portable',
  FIXE: 'Ordinateur de bureau',
  TOUT_EN_UN: 'Ordinateur tout-en-un',
  SERVEUR: 'Serveur',
  TABLETTE: 'Tablette',
};

/**
 * Machine trouvée par l'agent et reliée à aucun bien : une personne décide de l'ajouter aux biens
 * (fiche pré-remplie), de la relier à un bien existant, ou de la laisser hors du patrimoine.
 */
function DecisionPatrimoine({
  entiteId,
  detail,
  peutAjouterBien,
  onDetail,
  relier,
}: {
  entiteId: string;
  detail: DetailPoste;
  peutAjouterBien: boolean;
  onDetail: (d: DetailPoste, message?: string) => void;
  relier: React.ReactNode;
}) {
  const [choix, setChoix] = useState<'ajouter' | 'relier' | 'ecarter' | null>(null);
  const [categories, setCategories] = useState<Categorie[] | null>(null);
  const [lieux, setLieux] = useState<Localisation[] | null>(null);
  const libelleParDefaut = [
    detail.typeMateriel ? TYPES_LIBELLE[detail.typeMateriel] : 'Ordinateur',
    detail.fabricant,
    detail.modele,
  ]
    .filter(Boolean)
    .join(' ')
    .slice(0, 150);
  const [fiche, setFiche] = useState({
    libelle: libelleParDefaut,
    categorieId: '',
    localisationId: '',
    valeur: '',
    date: new Date().toLocaleDateString('fr-CA'),
    codeBien: '',
  });
  const [motif, setMotif] = useState(MOTIFS_HORS_PATRIMOINE[0]!);
  const [autreMotif, setAutreMotif] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [erreurLocale, setErreurLocale] = useState<string | null>(null);

  useEffect(() => {
    if (choix !== 'ajouter' || categories) return;
    let actif = true;
    void Promise.all([
      appeler<PageCategorie>('/api/v1/referentiels/categories?taille=200&statut=ACTIF', { entiteId }),
      appeler<PageLocalisation>('/api/v1/referentiels/localisations?taille=200&niveau=LOCAL&statut=ACTIF', {
        entiteId,
      }),
    ])
      .then(([cats, locs]) => {
        if (!actif) return;
        const c = ((cats.donnees ?? []) as Categorie[]).filter((x) => x.niveau === 'CATEGORIE');
        const l = (locs.donnees ?? []) as Localisation[];
        setCategories(c);
        setLieux(l);
        // Catégorie informatique utilisable (règles d'amortissement validées) proposée d'office.
        const info = c.find(
          (x) => utilisable(x) && (x.typeBien === 'INFORMATIQUE' || /informati|ordinat/i.test(x.libelle)),
        );
        setFiche((f) => ({
          ...f,
          categorieId: f.categorieId || info?.id || '',
          localisationId: f.localisationId || l[0]?.id || '',
        }));
      })
      .catch((e) => actif && setErreurLocale(erreur(e, 'Chargement impossible.')));
    return () => {
      actif = false;
    };
  }, [choix, categories, entiteId]);

  async function envoyer(chemin: string, corps: Record<string, unknown>, succes: (r: unknown) => string) {
    setEnCours(true);
    setErreurLocale(null);
    try {
      const r = await appeler<unknown>(`/api/v1/agent-sigp/gestion/postes/${detail.id}/${chemin}`, {
        entiteId,
        method: 'POST',
        corps,
      });
      const poste = (r as { poste?: DetailPoste }).poste ?? (r as DetailPoste);
      setChoix(null);
      onDetail(poste, succes(r));
    } catch (e) {
      setErreurLocale(erreur(e, 'Enregistrement refusé.'));
    } finally {
      setEnCours(false);
    }
  }

  if (detail.horsPatrimoine) {
    return (
      <div className="agent-sigp-decision">
        <p>
          Laissé <strong>hors du patrimoine</strong> le {date(detail.horsPatrimoine.le)} :{' '}
          {detail.horsPatrimoine.motif}. L’agent continue de signaler ses pannes.
        </p>
        <button
          type="button"
          className="bouton bouton-secondaire"
          disabled={enCours}
          onClick={() =>
            void envoyer('hors-patrimoine', { motif: null }, () => '✓ Ordinateur de nouveau à décider.')
          }
        >
          Revenir sur ce choix
        </button>
        <AlerteFlash message={erreurLocale} />
      </div>
    );
  }

  return (
    <div className="agent-sigp-decision">
      <p>
        Cet ordinateur n’est relié à <strong>aucun bien</strong>. Que voulez-vous en faire ?
      </p>
      <div className="agent-sigp-actions agent-sigp-choix" role="group" aria-label="Décision">
        <button
          type="button"
          className={choix === 'ajouter' ? 'bouton' : 'bouton bouton-secondaire'}
          aria-pressed={choix === 'ajouter'}
          onClick={() => setChoix('ajouter')}
        >
          Ajouter aux biens
        </button>
        <button
          type="button"
          className={choix === 'relier' ? 'bouton' : 'bouton bouton-secondaire'}
          aria-pressed={choix === 'relier'}
          onClick={() => setChoix('relier')}
        >
          Relier à un bien existant
        </button>
        <button
          type="button"
          className={choix === 'ecarter' ? 'bouton' : 'bouton bouton-secondaire'}
          aria-pressed={choix === 'ecarter'}
          onClick={() => setChoix('ecarter')}
        >
          Ne pas ajouter
        </button>
      </div>

      {choix === 'relier' && relier}

      {choix === 'ajouter' &&
        (!peutAjouterBien ? (
          <p className="muted">
            Ajouter un bien demande le droit de créer des entrées : demandez-le au gestionnaire du patrimoine.
          </p>
        ) : !categories || !lieux ? (
          <p className="muted">Chargement du formulaire…</p>
        ) : (
          <form
            className="formulaire agent-sigp-fiche"
            onSubmit={(e) => {
              e.preventDefault();
              const montant = fiche.valeur.replace(/\s/g, '').replace(',', '.');
              void envoyer(
                'ajout-patrimoine',
                {
                  libelle: fiche.libelle.trim(),
                  categorieId: fiche.categorieId,
                  localisationId: fiche.localisationId,
                  date: fiche.date,
                  ...(montant ? { valeur: montant } : {}),
                  ...(fiche.codeBien.trim() ? { codeBien: fiche.codeBien.trim() } : {}),
                },
                (r) => {
                  const b = (r as { bien: { codeBien: string } }).bien;
                  return `✓ Bien ${b.codeBien} ajouté et relié à « ${detail.nomMachine} ». Imprimez son étiquette dans Étiquetage.`;
                },
              );
            }}
          >
            <p className="muted">
              Repris de l’agent : numéro de série {detail.numeroSerie ?? '—'}, modèle et caractéristiques.
              Complétez le reste.
            </p>
            <label>
              Nom du bien
              <input
                id="ajout-libelle"
                required
                maxLength={150}
                value={fiche.libelle}
                onChange={(e) => setFiche({ ...fiche, libelle: e.target.value })}
              />
            </label>
            <label>
              Catégorie
              <select
                id="ajout-categorie"
                required
                value={fiche.categorieId}
                onChange={(e) => setFiche({ ...fiche, categorieId: e.target.value })}
              >
                <option value="">Choisir…</option>
                {[...categories]
                  .sort((a, b) => Number(utilisable(b)) - Number(utilisable(a)))
                  .map((c) => (
                    <option key={c.id} value={c.id} disabled={!utilisable(c)}>
                      {c.libelle}
                      {utilisable(c) ? '' : ' (règles d’amortissement à valider)'}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Lieu
              <select
                id="ajout-lieu"
                required
                value={fiche.localisationId}
                onChange={(e) => setFiche({ ...fiche, localisationId: e.target.value })}
              >
                <option value="">Choisir…</option>
                {lieux.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.libelle}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Valeur d’achat (facultatif)
              <input
                id="ajout-valeur"
                inputMode="decimal"
                placeholder="Vide si inconnue : le bien sera à valoriser"
                value={fiche.valeur}
                onChange={(e) => setFiche({ ...fiche, valeur: e.target.value })}
              />
            </label>
            <label>
              Date d’achat ou de mise en service
              <input
                id="ajout-date"
                type="date"
                required
                max={new Date().toLocaleDateString('fr-CA')}
                value={fiche.date}
                onChange={(e) => setFiche({ ...fiche, date: e.target.value })}
              />
            </label>
            <label>
              Code déjà porté par le bien (facultatif)
              <input
                id="ajout-code"
                maxLength={60}
                placeholder="Vide : SIGP crée le code"
                value={fiche.codeBien}
                onChange={(e) => setFiche({ ...fiche, codeBien: e.target.value })}
              />
            </label>
            <div className="agent-sigp-actions">
              <button type="button" className="bouton bouton-secondaire" onClick={() => setChoix(null)}>
                Annuler
              </button>
              <button type="submit" className="bouton" disabled={enCours}>
                Ajouter aux biens
              </button>
            </div>
          </form>
        ))}

      {choix === 'ecarter' && (
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            const m = motif === 'autre' ? autreMotif.trim() : motif;
            void envoyer(
              'hors-patrimoine',
              { motif: m },
              () => `✓ « ${detail.nomMachine} » laissé hors du patrimoine.`,
            );
          }}
        >
          <p className="muted">
            L’ordinateur ne sera pas ajouté aux biens. L’agent continue de signaler ses pannes, et vous
            pourrez revenir sur ce choix.
          </p>
          <fieldset className="agent-sigp-motifs">
            <legend>Pourquoi ?</legend>
            {[...MOTIFS_HORS_PATRIMOINE, 'autre'].map((m) => (
              <label key={m}>
                <input type="radio" name="motif-hors" checked={motif === m} onChange={() => setMotif(m)} />{' '}
                {m === 'autre' ? 'Autre raison' : m}
              </label>
            ))}
          </fieldset>
          {motif === 'autre' && (
            <label>
              Précisez
              <input
                id="motif-autre"
                required
                minLength={3}
                maxLength={300}
                value={autreMotif}
                onChange={(e) => setAutreMotif(e.target.value)}
              />
            </label>
          )}
          <div className="agent-sigp-actions">
            <button type="button" className="bouton bouton-secondaire" onClick={() => setChoix(null)}>
              Annuler
            </button>
            <button type="submit" className="bouton" disabled={enCours}>
              Ne pas ajouter
            </button>
          </div>
        </form>
      )}
      <AlerteFlash message={erreurLocale} />
    </div>
  );
}

/** Onglet « Ordinateur » de la fiche d'un bien suivi par l'agent SIGP (lecture seule). */
/**
 * Reprend ce que l'agent a relevé dans la description du bien relié : une personne le décide, le
 * texte déjà écrit est gardé et l'ancien relevé de l'agent est remplacé.
 */
export function CompleterDescription({
  entiteId,
  posteId,
  onFait,
}: {
  entiteId: string;
  posteId: string;
  onFait?: () => void;
}) {
  const [enCours, setEnCours] = useState(false);
  const [retour, setRetour] = useState<{ ok: boolean; texte: string } | null>(null);
  async function completer() {
    setEnCours(true);
    setRetour(null);
    try {
      await appeler<{ bienId: string; description: string }>(
        `/api/v1/agent-sigp/gestion/postes/${posteId}/description-bien`,
        { entiteId, method: 'POST', corps: {} },
      );
      setRetour({ ok: true, texte: 'Description du bien mise à jour avec ces informations.' });
      onFait?.();
    } catch (e) {
      setRetour({ ok: false, texte: erreur(e, 'Mise à jour impossible.') });
    } finally {
      setEnCours(false);
    }
  }
  return (
    <div className="agent-sigp-description">
      <button
        type="button"
        className="bouton bouton-secondaire"
        disabled={enCours}
        onClick={() => void completer()}
      >
        {enCours ? 'Mise à jour…' : 'Mettre ces informations dans la description du bien'}
      </button>
      <small className="muted">
        Modèle, numéro de série, système, processeur, mémoire, disques, batterie… Le texte déjà écrit dans la
        description est gardé ; un ancien relevé de l’agent est remplacé.
      </small>
      {retour && (
        <p className={retour.ok ? 'agent-sigp-description-ok' : 'agent-sigp-description-erreur'}>
          {retour.texte}
        </p>
      )}
    </div>
  );
}

export function FicheOrdinateur({
  entiteId,
  posteId,
  peutCompleterDescription = false,
  onDescription,
}: {
  entiteId: string;
  posteId: string;
  /** Droits « gérer l'agent » et « modifier les biens » : reprendre le relevé dans la description. */
  peutCompleterDescription?: boolean;
  onDescription?: () => void;
}) {
  const [detail, setDetail] = useState<DetailPoste | null>(null);
  const [onglet, setOnglet] = useState<OngletOrdinateur>('etat');
  const [erreurChargement, setErreurChargement] = useState<string | null>(null);
  useEffect(() => {
    let actif = true;
    appeler<DetailPoste>(`/api/v1/agent-sigp/gestion/postes/${posteId}`, { entiteId })
      .then((d) => actif && setDetail(d))
      .catch((e) => actif && setErreurChargement(erreur(e, 'Chargement impossible.')));
    return () => {
      actif = false;
    };
  }, [entiteId, posteId]);
  if (erreurChargement) return <p className="muted">{erreurChargement}</p>;
  if (!detail) return <p className="muted">Chargement…</p>;
  return (
    <div className="agent-sigp-detail">
      <p className="muted">
        Informations relevées par l’agent SIGP installé sur <strong>{detail.nomMachine}</strong>.
      </p>
      {peutCompleterDescription && detail.bien && !detail.retire && (
        <CompleterDescription
          entiteId={entiteId}
          posteId={posteId}
          {...(onDescription ? { onFait: onDescription } : {})}
        />
      )}
      <div className="agent-sigp-onglets" role="tablist">
        {ONGLETS_ORDINATEUR.map(([cle, libelle]) => (
          <button
            key={cle}
            type="button"
            role="tab"
            aria-selected={onglet === cle}
            className={onglet === cle ? 'actif' : undefined}
            onClick={() => setOnglet(cle)}
          >
            {libelle}
            {cle === 'logiciels' && detail.inventaire ? ` (${detail.inventaire.logiciels.length})` : ''}
          </button>
        ))}
      </div>
      {onglet === 'etat' ? (
        <EtatOrdinateur detail={detail} />
      ) : (
        <InventaireOrdinateur detail={detail} onglet={onglet} />
      )}
    </div>
  );
}
