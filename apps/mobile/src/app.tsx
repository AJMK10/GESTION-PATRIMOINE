import { useEffect, useMemo, useRef, useState } from 'react';

import { BandeauAbonnement } from './bandeau-abonnement.js';
import { bipScanDoublon, bipScanOk } from './bip-scan.js';
import { CameraScan } from './camera-scan.js';
import { codeDepuisScan } from './lien-signalement.js';
import { ETAT_PAR_DEFAUT, ETATS_PHYSIQUES } from './etats-physiques.js';
import { rechercherMiseAJour, VERSION_SIGP, type ResultatRecherche } from './mise-a-jour.js';
import {
  ajouterConstat,
  chercherBien,
  joindrePhoto,
  lirePaquet,
  listerConstats,
  marquerEchec,
  marquerEnvoyes,
  marquerPhoto,
  noterEtat,
  paquetExpire,
  paquetExpireBientot,
  photoAEnvoyer,
  retirerPhoto,
  sauverPaquet,
  type ConstatLocal,
  type PaquetLocal,
} from './offline.js';
import { dataUrlEnBlob, preparerPhotoComptage } from './photo.js';
import { estModeStandalone, obtenirInviteInstallation, surInstallationDisponible } from './pwa.js';
import { ErreurConnexion, fetchApi, jetonCourant, oublierJetons, ouvrirSession } from './session.js';
import { Trait } from './trait.js';

type Vue = 'accueil' | 'scan' | 'file' | 'ots' | 'compte';
type ModeScan = 'camera' | 'douchette' | 'saisie';

function vueInitiale(): Vue {
  const q = new URLSearchParams(window.location.search).get('vue');
  if (q === 'scan' || q === 'file' || q === 'ots' || q === 'compte' || q === 'accueil') return q;
  return 'accueil';
}

const TERMINAL_ID = (() => {
  const cle = 'sigp-terminal-id';
  const existant = localStorage.getItem(cle);
  if (existant) return existant;
  const id = crypto.randomUUID();
  localStorage.setItem(cle, id);
  return id;
})();

const CLE_IDENTIFIANT = 'sigp-mobile-identifiant';
const CLE_ENTITE = 'sigp-entite';
const CLE_AGENT = 'sigp-agent';
const UUID = /^[0-9a-f-]{36}$/i;

/** État d'abonnement SaaS de l'entité (null : espace sans abonnement, aucune restriction). */
export type AbonnementMoi = {
  etat: 'ESSAI' | 'ESSAI_EXPIRE' | 'ACTIF' | 'A_RENOUVELER' | 'IMPAYE' | 'SUSPENDU' | 'RESILIE';
  lectureSeule: boolean;
  joursRestants: number | null;
} | null;

type ProfilMoi = {
  utilisateurId: string;
  agentId: string;
  identifiant: string;
  nomComplet: string;
  email: string;
  profils: string[];
  entites?: { id: string; code: string; raisonSociale: string }[];
  derniereEntiteId?: string | null;
  abonnement?: AbonnementMoi;
};

/**
 * Entité de travail et agent : fournis par le profil de l'utilisateur connecté (/api/v1/moi),
 * mémorisés sur l'appareil pour le travail hors ligne. Aucune valeur par défaut : chaque client
 * SaaS a ses propres entités.
 */
const stockee = (cle: string) => {
  const v = localStorage.getItem(cle);
  return v && UUID.test(v) ? v : '';
};
let entiteCourante = stockee(CLE_ENTITE);
let agentCourant = stockee(CLE_AGENT);

function retenirProfil(p: ProfilMoi): void {
  const entite = p.derniereEntiteId ?? p.entites?.[0]?.id ?? '';
  if (UUID.test(entite)) {
    entiteCourante = entite;
    localStorage.setItem(CLE_ENTITE, entite);
  }
  if (UUID.test(p.agentId)) {
    agentCourant = p.agentId;
    localStorage.setItem(CLE_AGENT, p.agentId);
  }
}

function oublierProfil(): void {
  entiteCourante = '';
  agentCourant = '';
  localStorage.removeItem(CLE_ENTITE);
  localStorage.removeItem(CLE_AGENT);
}

type CampagneOption = {
  id: string;
  code: string;
  libelle: string;
  statut: string;
  nombreZones: number;
  nombreBiensAttendus: number;
};

type ZoneOption = {
  id: string;
  code: string;
  libelle: string;
  statut: string;
  campagneId: string;
  nombreBiensAttendus: number;
};

function cameraDisponible(): boolean {
  return Boolean(window.isSecureContext && navigator.mediaDevices?.getUserMedia);
}

function entetesApi(entiteId: string, extras: Record<string, string> = {}): HeadersInit {
  const jeton = jetonCourant();
  return {
    ...(entiteId ? { 'x-entite-id': entiteId } : {}),
    ...(jeton ? { authorization: `Bearer ${jeton}` } : {}),
    ...extras,
  };
}

async function messageErreurHttp(reponse: Response, fallback: string): Promise<string> {
  try {
    const corps = (await reponse.json()) as { detail?: string; code?: string; title?: string };
    if (corps.detail) return `${fallback} — ${corps.detail}${corps.code ? ` (${corps.code})` : ''}`;
  } catch {
    /* ignore */
  }
  return `${fallback} (HTTP ${reponse.status}).`;
}

/** Espace web SIGP (fiches GMAO, abonnement) : configuré au build, sinon même hôte port 5173. */
const URL_ESPACE_WEB = (
  (import.meta.env['VITE_URL_APPLICATION'] as string | undefined) ??
  `${window.location.protocol}//${window.location.hostname}:5173`
).replace(/\/$/, '');

/** Logo SIGP (couches empilées), identique au site et à l'application web. */
function LogoSigp() {
  return (
    <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden>
      <rect width="32" height="32" rx="9" fill="#2563eb" />
      <path
        d="M8 12l8-4 8 4-8 4z M8 16l8 4 8-4 M8 20l8 4 8-4"
        fill="none"
        stroke="#fff"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** État vide explicite (aucune campagne, aucune zone, aucun constat). */
function EtatVide({
  titre,
  texte,
  icone = 'campagne',
  action,
}: {
  titre: string;
  texte: string;
  icone?: 'campagne' | 'scan' | 'liste';
  action?: { libelle: string; onClick: () => void } | undefined;
}) {
  return (
    <div className="etat-vide">
      <span className="etat-vide-icone" aria-hidden>
        <svg viewBox="0 0 24 24">
          {icone === 'scan' && <path d="M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3M7 12h10" />}
          {icone === 'liste' && <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />}
          {icone === 'campagne' && (
            <>
              <rect x="4" y="4" width="16" height="16" rx="3" />
              <path d="M8 9h8M8 13h5M8 17h3" />
            </>
          )}
        </svg>
      </span>
      <h2>{titre}</h2>
      <p>{texte}</p>
      {action && (
        <button type="button" className="plein secondaire" onClick={action.onClick}>
          {action.libelle}
        </button>
      )}
    </div>
  );
}

function messageEstErreur(texte: string): boolean {
  return /finaliser|incorrect|expirée|réessayez|refus|échec|impossible|introuvable|erreur|non authentifié|caméra|permission/i.test(
    texte,
  );
}

export function App({ onSignaler }: { onSignaler?: () => void } = {}) {
  const [vue, setVue] = useState<Vue>(vueInitiale);

  const [campagnes, setCampagnes] = useState<CampagneOption[]>([]);
  const [zones, setZones] = useState<ZoneOption[]>([]);
  const [campagneId, setCampagneId] = useState(localStorage.getItem('sigp-campagne') ?? '');
  const [zoneId, setZoneId] = useState(localStorage.getItem('sigp-zone') ?? '');

  const [paquet, setPaquet] = useState<PaquetLocal | null>(null);
  const [constats, setConstats] = useState<ConstatLocal[]>([]);
  const [scan, setScan] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [rechercheMaj, setRechercheMaj] = useState(false);
  const [enLigne, setEnLigne] = useState(navigator.onLine);
  const [connecte, setConnecte] = useState(() => Boolean(jetonCourant()));
  const [moi, setMoi] = useState<ProfilMoi | null>(null);
  const [identifiant, setIdentifiant] = useState(() => localStorage.getItem(CLE_IDENTIFIANT) ?? '');
  const [motDePasse, setMotDePasse] = useState('');
  const [confirmationMdp, setConfirmationMdp] = useState('');
  const [jetonInvitation, setJetonInvitation] = useState('');
  const [etapeConnexion, setEtapeConnexion] = useState<'identifiant' | 'mot-de-passe' | 'creer-mot-de-passe'>(
    'identifiant',
  );
  const [nomPremiereConnexion, setNomPremiereConnexion] = useState<string | null>(null);
  const [codeConnexion, setCodeConnexion] = useState('');
  const [codeDemande, setCodeDemande] = useState(false);
  const [chargement, setChargement] = useState(false);
  const [modeScan, setModeScan] = useState<ModeScan>(() => (cameraDisponible() ? 'camera' : 'saisie'));
  const [peutInstaller, setPeutInstaller] = useState(() => obtenirInviteInstallation().disponible);
  const [installee] = useState(() => estModeStandalone());
  const [masquerInstall, setMasquerInstall] = useState(
    () => localStorage.getItem('sigp-masquer-install') === '1',
  );
  const [modesAvances, setModesAvances] = useState(false);
  /** Dernier bien compté : la photo se prend juste après le scan. */
  const [dernierConstatId, setDernierConstatId] = useState<string | null>(null);
  /** Constat dont on prend la photo (le scanner caméra est mis en pause pendant ce temps). */
  const [prisePhoto, setPrisePhoto] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  /** Dernière position GPS du téléphone, jointe à chaque scan (matrice n° 26). */
  const positionRef = useRef<{ latitude: number; longitude: number; precision: number; le: number } | null>(
    null,
  );
  const [etatPosition, setEtatPosition] = useState<
    { etat: 'recherche' } | { etat: 'ok'; precision: number } | { etat: 'refusee' } | { etat: 'absente' }
  >({ etat: 'recherche' });
  const scanInputRef = useRef<HTMLInputElement | null>(null);
  const enregistrerScanRef = useRef<(code?: string) => Promise<void>>(async () => undefined);

  const campagne = campagnes.find((c) => c.id === campagneId) ?? null;
  const zone = zones.find((z) => z.id === zoneId) ?? null;
  const zonesUtiles = useMemo(() => zones.filter((z) => (z.nombreBiensAttendus ?? 0) > 0), [zones]);
  const nbBiensZone = zone?.nombreBiensAttendus ?? 0;
  const exempleScan = paquet?.biens[0]?.codeBien ?? 'PILOTE-PORT-2026-000028';

  const pending = useMemo(() => constats.filter((c) => c.sync === 'pending').length, [constats]);
  const envoyes = useMemo(() => constats.filter((c) => c.sync === 'sent').length, [constats]);
  const photosEnAttente = useMemo(() => constats.filter(photoAEnvoyer).length, [constats]);
  const dernierConstat = constats.find((c) => c.id === dernierConstatId) ?? null;
  const pretACompter = Boolean(paquet);
  const codesVus = useMemo(() => {
    const s = new Set<string>();
    for (const c of constats) {
      if (c.identifiantEtiquetteScanne) s.add(c.identifiantEtiquetteScanne.toLowerCase());
      if (c.bienId) s.add(c.bienId.toLowerCase());
    }
    return s;
  }, [constats]);
  const biensComptes = useMemo(() => {
    if (!paquet) return 0;
    return paquet.biens.filter(
      (b) =>
        codesVus.has(b.bienId.toLowerCase()) ||
        codesVus.has(b.codeBien.toLowerCase()) ||
        (b.identifiantEtiquette && codesVus.has(b.identifiantEtiquette.toLowerCase())),
    ).length;
  }, [paquet, codesVus]);

  async function rafraichir() {
    setPaquet(await lirePaquet());
    setConstats(await listerConstats());
  }

  useEffect(() => {
    void rafraichir();
    const on = () => setEnLigne(true);
    const off = () => setEnLigne(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    const stopInstall = surInstallationDisponible(() => {
      setPeutInstaller(obtenirInviteInstallation().disponible);
    });
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      stopInstall();
    };
  }, []);

  useEffect(() => {
    if (connecte && enLigne) {
      // Le profil fournit l'entité de travail : il doit être chargé avant les campagnes.
      void chargerProfil().then(() => chargerCampagnes({ silencieux: true }));
    }
  }, [connecte, enLigne]);

  useEffect(() => {
    if (!connecte) return undefined;
    const rafraichirSiVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void chargerCampagnes({ silencieux: true });
      }
    };
    document.addEventListener('visibilitychange', rafraichirSiVisible);
    window.addEventListener('focus', rafraichirSiVisible);
    return () => {
      document.removeEventListener('visibilitychange', rafraichirSiVisible);
      window.removeEventListener('focus', rafraichirSiVisible);
    };
  }, [connecte]);

  useEffect(() => {
    if (connecte && enLigne && campagneId) {
      void chargerZones(campagneId);
    }
  }, [campagneId, connecte, enLigne]);

  useEffect(() => {
    if (vue === 'scan' && (modeScan === 'douchette' || modeScan === 'saisie')) {
      const t = window.setTimeout(() => scanInputRef.current?.focus(), 80);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [vue, modeScan]);

  async function chargerCampagnes(opts?: { silencieux?: boolean }) {
    // Sans entité de travail (profil pas encore chargé), l'API refuserait la requête.
    if (!entiteCourante) return;
    try {
      if (!opts?.silencieux) setChargement(true);
      const qs = new URLSearchParams({ taille: '50' });
      qs.append('statut', 'OUVERTE');
      qs.append('statut', 'EN_COURS');
      const reponse = await fetchApi(`/api/v1/campagnes-inventaire?${qs}`, {
        headers: entetesApi(entiteCourante),
      });
      if (reponse.status === 401) {
        oublierJetons();
        setConnecte(false);
        throw new Error('Session expirée. Reconnectez-vous.');
      }
      if (reponse.status === 403) {
        throw new Error(
          'Votre compte n’a pas accès aux inventaires : demandez le rôle à votre administrateur. Accès refusé.',
        );
      }
      if (!reponse.ok) {
        throw new Error(await messageErreurHttp(reponse, 'Impossible de lister les campagnes'));
      }
      const page = (await reponse.json()) as { donnees?: CampagneOption[] };
      const liste = page.donnees ?? [];
      setCampagnes(liste);
      if (!liste.length) {
        setCampagneId('');
        setZones([]);
        setZoneId('');
        // Écran « Aucune campagne ouverte » affiché par la vue Mission (état vide explicite).
        setMessage(null);
        return;
      }
      const conservee = liste.find((c) => c.id === campagneId) ?? liste[0]!;
      setCampagneId(conservee.id);
      localStorage.setItem('sigp-campagne', conservee.id);
      if (!opts?.silencieux) {
        setMessage(
          liste.length === 1
            ? `1 campagne ouverte : ${conservee.code}.`
            : `${liste.length} campagnes ouvertes — sélection : ${conservee.code}.`,
        );
      }
    } catch (e: unknown) {
      setMessage(e instanceof Error ? e.message : 'Chargement des campagnes impossible.');
    } finally {
      if (!opts?.silencieux) setChargement(false);
    }
  }

  async function chargerZones(idCampagne: string) {
    try {
      const reponse = await fetchApi(`/api/v1/campagnes-inventaire/${idCampagne}/zones`, {
        headers: entetesApi(entiteCourante),
      });
      if (!reponse.ok) {
        throw new Error(await messageErreurHttp(reponse, 'Impossible de lister les zones de la campagne'));
      }
      const page = (await reponse.json()) as { donnees?: ZoneOption[] };
      const liste = (page.donnees ?? []).filter((z) => z.statut !== 'RETIREE' && z.statut !== 'VALIDEE');
      setZones(liste);
      if (!liste.length) {
        setZoneId('');
        setMessage('Aucune zone à compter sur cette campagne.');
        return;
      }
      const avecBiens = liste.filter((z) => (z.nombreBiensAttendus ?? 0) > 0);
      const conservee =
        liste.find((z) => z.id === zoneId && (z.nombreBiensAttendus ?? 0) > 0) ??
        avecBiens[0] ??
        liste.find((z) => z.id === zoneId) ??
        liste[0]!;
      setZoneId(conservee.id);
      localStorage.setItem('sigp-zone', conservee.id);
      if ((conservee.nombreBiensAttendus ?? 0) === 0) {
        setMessage(
          `Zone ${conservee.code} sans biens dans l’instantané. Choisissez une autre zone ou régénérez l’ouverture de campagne.`,
        );
      }
    } catch (e: unknown) {
      setMessage(e instanceof Error ? e.message : 'Chargement des zones impossible.');
    }
  }

  /** Faux si l'API refuse ce compte : l'application revient à la connexion en disant pourquoi. */
  async function chargerProfil(): Promise<boolean> {
    try {
      const reponse = await fetchApi('/api/v1/moi', { headers: entetesApi(entiteCourante) });
      if (reponse.status === 401 || reponse.status === 403) {
        const raison = await messageErreurHttp(reponse, 'Accès refusé');
        deconnexion(true);
        setMessage(raison);
        return false;
      }
      if (!reponse.ok) return true;
      const data = (await reponse.json()) as ProfilMoi;
      retenirProfil(data);
      setMoi(data);
      if (data.identifiant) localStorage.setItem(CLE_IDENTIFIANT, data.identifiant);
    } catch {
      /* hors ligne : on garde le jeton local */
    }
    return true;
  }

  function deconnexion(silencieux = false) {
    oublierJetons();
    oublierProfil();
    setConnecte(false);
    setMoi(null);
    setCampagnes([]);
    setZones([]);
    setEtapeConnexion('identifiant');
    setMotDePasse('');
    setConfirmationMdp('');
    setNomPremiereConnexion(null);
    if (!silencieux) {
      setMessage('Déconnecté.');
      setVue('accueil');
    }
  }

  async function verifierPremiereConnexion() {
    const user = identifiant.trim();
    if (!user) {
      setMessage('Saisissez votre identifiant.');
      return;
    }
    if (!enLigne) {
      setMessage('Connexion Internet requise pour la première étape.');
      return;
    }
    setMessage(null);
    setChargement(true);
    try {
      const reponse = await fetchApi('/api/v1/auth-mobile/statut-premiere-connexion', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ identifiant: user }),
      });
      if (!reponse.ok) {
        throw new Error(await messageErreurHttp(reponse, 'Impossible de vérifier le compte'));
      }
      const statut = (await reponse.json()) as {
        doitDefinirMotDePasse: boolean;
        identifiant: string;
      };
      localStorage.setItem(CLE_IDENTIFIANT, statut.identifiant);
      setIdentifiant(statut.identifiant);
      setNomPremiereConnexion(null);
      setMotDePasse('');
      setConfirmationMdp('');
      if (statut.doitDefinirMotDePasse) {
        setEtapeConnexion('creer-mot-de-passe');
        setMessage('Première connexion : saisissez le code d’invitation et créez votre mot de passe.');
      } else {
        setEtapeConnexion('mot-de-passe');
      }
    } catch (e: unknown) {
      setMessage(e instanceof Error ? e.message : 'Vérification impossible.');
    } finally {
      setChargement(false);
    }
  }

  async function definirMotDePassePremiereConnexion() {
    const user = identifiant.trim();
    const jeton = jetonInvitation.trim();
    if (!user || !jeton || !motDePasse || !confirmationMdp) {
      setMessage('Saisissez le code d’invitation et confirmez votre mot de passe.');
      return;
    }
    if (motDePasse !== confirmationMdp) {
      setMessage('La confirmation ne correspond pas au mot de passe.');
      return;
    }
    if (motDePasse.length < 12 || !/[A-Za-z]/.test(motDePasse) || !/[0-9]/.test(motDePasse)) {
      setMessage('Mot de passe : 12 caractères minimum, avec lettres et chiffres.');
      return;
    }
    setMessage(null);
    setChargement(true);
    try {
      const reponse = await fetchApi('/api/v1/auth-mobile/definir-mot-de-passe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          identifiant: user,
          jeton,
          motDePasse,
          confirmation: confirmationMdp,
        }),
      });
      if (!reponse.ok) {
        throw new Error(await messageErreurHttp(reponse, 'Impossible d’enregistrer le mot de passe'));
      }
      setConfirmationMdp('');
      setEtapeConnexion('mot-de-passe');
      setMessage('Mot de passe créé. Connexion…');
      await connexion({ silencieux: false, identifiantForce: user, motDePasseForce: motDePasse });
    } catch (e: unknown) {
      setMessage(e instanceof Error ? e.message : 'Création du mot de passe impossible.');
      setChargement(false);
    }
  }

  async function connexion(opts?: {
    silencieux?: boolean;
    identifiantForce?: string;
    motDePasseForce?: string;
  }) {
    const user = (opts?.identifiantForce ?? identifiant).trim();
    const pass = opts?.motDePasseForce ?? motDePasse;
    if (!user || !pass) {
      setMessage('Saisissez votre identifiant et votre mot de passe.');
      return;
    }
    if (!opts?.silencieux) setMessage(null);
    setChargement(true);
    try {
      await ouvrirSession(user, pass, codeConnexion.trim());
      if (!(await chargerProfil())) return;
      localStorage.setItem(CLE_IDENTIFIANT, user);

      setIdentifiant(user);
      setMotDePasse('');
      setConfirmationMdp('');
      setEtapeConnexion('identifiant');
      setNomPremiereConnexion(null);
      setCodeConnexion('');
      setCodeDemande(false);
      setConnecte(true);
    } catch (e: unknown) {
      if (e instanceof ErreurConnexion && e.codePossible) setCodeDemande(true);
      setConnecte(false);
      setMoi(null);
      setMessage(e instanceof Error ? e.message : 'Connexion impossible.');
    } finally {
      setChargement(false);
    }
  }

  async function chargerZone(opts?: { allerAuScan?: boolean }) {
    if (!zoneId) {
      setMessage('Sélectionnez d’abord une zone.');
      return;
    }
    if (nbBiensZone === 0) {
      setMessage('Cette zone n’a aucun bien attendu. Choisissez une autre zone.');
      return;
    }
    setMessage(null);
    setChargement(true);
    localStorage.setItem(CLE_ENTITE, entiteCourante);
    localStorage.setItem('sigp-campagne', campagneId);
    localStorage.setItem('sigp-zone', zoneId);
    try {
      if (!connecte || !jetonCourant()) {
        setMessage('Connectez-vous pour charger la zone.');
        return;
      }
      const reponse = await fetchApi(`/api/v1/zones-inventaire/${zoneId}/paquet-synchronisation`, {
        headers: entetesApi(entiteCourante),
      });
      if (reponse.status === 401) {
        oublierJetons();
        setConnecte(false);
        throw new Error('Session expirée. Reconnectez-vous.');
      }
      if (!reponse.ok) {
        throw new Error(await messageErreurHttp(reponse, 'Impossible de charger le paquet de la zone'));
      }
      const data = (await reponse.json()) as {
        campagneId: string;
        zoneId: string;
        versionPaquet: number;
        expireLe: string;
        biensAttendus?: {
          bienId: string;
          codeBien: string;
          libelle: string;
          identifiantEtiquette?: string;
          localisationId?: string | null;
          zoneId?: string;
          statut?: string;
        }[];
      };
      const biensAttendus = data.biensAttendus ?? [];
      if (biensAttendus.length === 0) {
        throw new Error(
          'Paquet vide (0 bien). Choisissez une zone avec des biens attendus (ex. Z-SIEGE-1 ou Z-SIEGE-3).',
        );
      }
      const local: PaquetLocal = {
        zoneId: data.zoneId,
        campagneId: data.campagneId,
        versionPaquet: data.versionPaquet,
        expireLe: data.expireLe,
        entiteId: entiteCourante,
        biens: biensAttendus.map((b) => ({
          bienId: b.bienId,
          codeBien: b.codeBien,
          libelle: b.libelle,
          identifiantEtiquette: b.identifiantEtiquette,
          localisationId: b.localisationId,
          zoneId: b.zoneId ?? data.zoneId,
          statut: b.statut,
        })),
      };
      await sauverPaquet(local);
      await rafraichir();
      setMessage(
        `${local.biens.length} biens prêts — ${zone?.code ?? 'zone'} (${campagne?.code ?? 'campagne'}).`,
      );
      if (opts?.allerAuScan !== false) setVue('scan');
    } catch (e: unknown) {
      setMessage(e instanceof Error ? e.message : 'Échec du chargement.');
    } finally {
      setChargement(false);
    }
  }

  async function enregistrerScan(codeForce?: string) {
    if (!paquet) {
      setMessage('Chargez d’abord une zone depuis Accueil.');
      setVue('accueil');
      return;
    }
    // Nouvelle étiquette : le QR est un lien de signalement qui contient le code (paramètre c).
    const code = codeDepuisScan(codeForce ?? scan);
    if (!code) return;
    let bien = chercherBien(paquet.biens, code);
    // Si absent du paquet zone mais connu au serveur : rattache en ligne
    if (!bien && enLigne && connecte) {
      try {
        const r = await fetchApi(`/api/v1/biens/par-etiquette/${encodeURIComponent(code)}`, {
          headers: entetesApi(entiteCourante),
        });
        if (r.ok) {
          const distant = (await r.json()) as {
            id: string;
            codeBien: string;
            libelle?: string;
            localisationId?: string | null;
          };
          bien = {
            bienId: distant.id,
            codeBien: distant.codeBien,
            libelle: distant.libelle ?? distant.codeBien,
            localisationId: distant.localisationId ?? paquet.biens[0]?.localisationId,
          };
        }
      } catch {
        /* hors ligne / introuvable → hors fichier */
      }
    }
    const localisationId = bien?.localisationId ?? paquet.biens[0]?.localisationId;
    if (!localisationId) {
      setMessage('Zone incomplète : relancez le chargement.');
      return;
    }
    const deja = constats.some(
      (c) =>
        c.identifiantEtiquetteScanne?.toLowerCase() === code.toLowerCase() ||
        (bien && c.bienId === bien.bienId),
    );
    if (deja) {
      bipScanDoublon();
      setMessage(`Déjà compté : ${bien?.codeBien ?? code}`);
      setScan('');
      return;
    }
    const horsFichier = !bien;
    const constat: ConstatLocal = {
      id: crypto.randomUUID(),
      zoneId: paquet.zoneId,
      localisationId,
      ...(bien ? { bienId: bien.bienId } : {}),
      identifiantEtiquetteScanne: code,
      observation: horsFichier ? 'Inconnu / hors fichier' : 'Présent',
      etatPhysique: ETAT_PAR_DEFAUT,
      horodatage: new Date().toISOString(),
      numeroComptage: 1,
      ...positionDuScan(),
      sync: 'pending',
    };
    await ajouterConstat(constat);
    setDernierConstatId(constat.id);
    bipScanOk();
    setScan('');
    await rafraichir();
    setMessage(
      bien
        ? `Présent : ${bien.codeBien}${bien.libelle ? ` — ${bien.libelle}` : ''}`
        : 'Hors fichier : sera envoyé comme fiche provisoire (à régulariser après rapprochement).',
    );
  }

  enregistrerScanRef.current = enregistrerScan;

  /** L'état est « Bon » par défaut ; on le change d'un geste pour un bien abîmé, avant l'envoi. */
  async function changerEtat(id: string, etat: string) {
    await noterEtat(id, etat);
    await rafraichir();
  }

  // Position GPS suivie seulement pendant le comptage ; seule celle du moment du scan est gardée.
  const suivrePosition = connecte && vue === 'scan' && pretACompter;
  useEffect(() => {
    if (!suivrePosition) return;
    if (!('geolocation' in navigator)) {
      setEtatPosition({ etat: 'absente' });
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (p) => {
        positionRef.current = {
          latitude: p.coords.latitude,
          longitude: p.coords.longitude,
          precision: p.coords.accuracy,
          le: Date.now(),
        };
        setEtatPosition({ etat: 'ok', precision: Math.round(p.coords.accuracy) });
      },
      (e) => setEtatPosition({ etat: e.code === e.PERMISSION_DENIED ? 'refusee' : 'absente' }),
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 60_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [suivrePosition]);

  /** Position à joindre au scan : seulement si elle date de moins de 2 minutes. */
  function positionDuScan(): Pick<ConstatLocal, 'latitude' | 'longitude' | 'precisionMetres'> {
    const p = positionRef.current;
    if (!p || Date.now() - p.le > 120_000) return {};
    const arrondi = (n: number) => Math.round(n * 1e6) / 1e6;
    return {
      latitude: arrondi(p.latitude),
      longitude: arrondi(p.longitude),
      precisionMetres: Math.round(p.precision),
    };
  }

  // Appareil photo fermé sans photo : le scanner reprend.
  useEffect(() => {
    const input = photoInputRef.current;
    if (!input) return;
    const annuler = () => setPrisePhoto(null);
    input.addEventListener('cancel', annuler);
    return () => input.removeEventListener('cancel', annuler);
  }, [connecte]);

  function prendrePhoto(constatId: string) {
    const input = photoInputRef.current;
    if (!input) return;
    setPrisePhoto(constatId);
    input.value = '';
    input.click();
  }

  async function photoPrise(fichier: File | undefined) {
    const id = prisePhoto;
    setPrisePhoto(null);
    if (!fichier || !id) return;
    try {
      await joindrePhoto(id, await preparerPhotoComptage(fichier));
      await rafraichir();
      setMessage('Photo enregistrée sur le téléphone : elle partira avec le constat.');
    } catch {
      setMessage('Photo impossible à enregistrer : réessayez.');
    }
  }

  async function enleverPhoto(constatId: string) {
    await retirerPhoto(constatId);
    await rafraichir();
  }

  /** Envoie les photos des constats déjà reçus par le serveur. */
  async function envoyerPhotos(entiteId: string): Promise<{ envoyees: number; restantes: number }> {
    const aEnvoyer = (await listerConstats({ sync: 'sent' })).filter(photoAEnvoyer);
    let envoyees = 0;
    let restantes = 0;
    for (const c of aEnvoyer) {
      try {
        const donnees = new FormData();
        donnees.set('fichier', await dataUrlEnBlob(c.photoDataUrl!), 'photo-inventaire.jpg');
        const r = await fetchApi(`/api/v1/constats/${c.id}/photos/${c.photoId}`, {
          method: 'PUT',
          headers: entetesApi(entiteId),
          body: donnees,
        });
        if (r.ok) {
          await marquerPhoto(c.id, 'ENVOYEE');
          envoyees += 1;
        } else if ([400, 403, 404, 422].includes(r.status)) {
          // Le serveur ne la prendra jamais (constat refusé…) : inutile de la renvoyer sans fin.
          await marquerPhoto(c.id, 'REFUSEE');
        } else {
          restantes += 1;
        }
      } catch {
        restantes += 1;
      }
    }
    return { envoyees, restantes };
  }

  function bilanPhotos({ envoyees, restantes }: { envoyees: number; restantes: number }): string {
    return (
      (envoyees > 0 ? ` ${envoyees} photo${envoyees > 1 ? 's envoyées' : ' envoyée'}.` : '') +
      (restantes > 0
        ? ` ${restantes} photo${restantes > 1 ? 's' : ''} à renvoyer : réessayez avec un meilleur réseau.`
        : '')
    );
  }

  async function synchroniser() {
    if (!paquet) return;
    setMessage(null);
    setChargement(true);
    if (paquetExpire(paquet)) {
      setMessage('Paquet zone expiré — retéléchargez avant de synchroniser.');
      setChargement(false);
      return;
    }
    const aEnvoyer = await listerConstats({ sync: ['pending', 'failed'] });
    if (aEnvoyer.length === 0) {
      const photos = await envoyerPhotos(paquet.entiteId);
      await rafraichir();
      setMessage(
        photos.envoyees + photos.restantes === 0
          ? 'Rien à envoyer pour le moment.'
          : bilanPhotos(photos).trim(),
      );
      setChargement(false);
      return;
    }
    if (!agentCourant) {
      setMessage('Profil agent inconnu : reconnectez-vous en ligne avant de synchroniser.');
      setChargement(false);
      return;
    }
    try {
      const lotId = crypto.randomUUID();
      const reponse = await fetchApi(`/api/v1/zones-inventaire/${paquet.zoneId}/constats:synchroniser`, {
        method: 'POST',
        headers: entetesApi(paquet.entiteId, {
          'content-type': 'application/json',
          'idempotency-key': lotId,
        }),
        body: JSON.stringify({
          lotId,
          terminalId: TERMINAL_ID,
          numeroComptage: 1,
          constats: aEnvoyer.map((c) => ({
            id: c.id,
            zoneId: c.zoneId,
            localisationId: c.localisationId,
            numeroComptage: c.numeroComptage,
            horodatage: c.horodatage,
            agentId: agentCourant,
            ...(c.bienId ? { bienId: c.bienId } : {}),
            ...(c.identifiantEtiquetteScanne
              ? { identifiantEtiquetteScanne: c.identifiantEtiquetteScanne }
              : {}),
            ...(c.observation ? { observation: c.observation } : {}),
            ...(c.etatPhysique ? { etatPhysique: c.etatPhysique } : {}),
            ...(c.photoId ? { photoIds: [c.photoId] } : {}),
            ...(c.latitude !== undefined && c.longitude !== undefined
              ? { latitude: c.latitude, longitude: c.longitude, precisionMetres: c.precisionMetres ?? null }
              : {}),
          })),
          // Fiches provisoires pour les vrais inconnus (le serveur rattache aussi les codes connus)
          fichesProvisoires: aEnvoyer
            .filter((c) => !c.bienId && c.identifiantEtiquetteScanne)
            .map((c) => ({
              id: crypto.randomUUID(),
              libelle: `Trouvé hors fichier : ${c.identifiantEtiquetteScanne}`,
              localisationId: c.localisationId,
            })),
        }),
      });
      if (!reponse.ok) {
        // 402 : essai terminé / impayé — motif explicite, les constats restent sur l'appareil.
        if (reponse.status === 402) {
          throw new Error(await messageErreurHttp(reponse, 'Envoi refusé'));
        }
        throw new Error('Envoi refusé. Réessayez quand le réseau est stable.');
      }
      await marquerEnvoyes(aEnvoyer.map((c) => c.id));
      const photos = await envoyerPhotos(paquet.entiteId);
      await rafraichir();
      const alerte = paquetExpireBientot(paquet) ? ' Paquet bientôt expiré — pensez à le renouveler.' : '';
      setMessage(
        (aEnvoyer.length === 1
          ? '1 constat envoyé au serveur.'
          : `${aEnvoyer.length} constats envoyés au serveur.`) +
          bilanPhotos(photos) +
          alerte,
      );
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Envoi impossible — les constats restent sur l’appareil.';
      await marquerEchec(
        aEnvoyer.map((c) => c.id),
        msg,
      );
      setMessage(msg);
    } finally {
      setChargement(false);
    }
  }

  const cameraDispo = cameraDisponible();
  const listeZonesSelect = zonesUtiles.length > 0 ? zonesUtiles : zones;
  const paquetPourZone = pretACompter && paquet?.zoneId === zoneId;

  const prenom = moi?.nomComplet.split(' ')[0] ?? '';
  const initiales = moi
    ? moi.nomComplet
        .split(' ')
        .filter(Boolean)
        .map((m) => m[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : '';
  const titres: Record<Vue, { titre: string; sous: string }> = {
    accueil: {
      titre: prenom ? `Bonjour, ${prenom}` : 'Mission',
      sous: 'Votre mission d’inventaire',
    },
    scan: {
      titre: 'Scanner',
      sous: pretACompter ? `${biensComptes}/${paquet!.biens.length} comptés` : 'Chargez d’abord une zone',
    },
    file: {
      titre: 'Envois',
      sous:
        pending > 0
          ? `${pending} à synchroniser`
          : photosEnAttente > 0
            ? `${photosEnAttente} photo${photosEnAttente > 1 ? 's' : ''} à envoyer`
            : 'Tout est à jour',
    },
    ots: { titre: 'Fiche d’un bien', sous: 'Recherche par code ou RFID' },
    compte: { titre: 'Mon compte', sous: moi?.identifiant ?? '' },
  };
  const enTete = titres[vue];
  const progression = pretACompter
    ? Math.min(100, (biensComptes / Math.max(1, paquet!.biens.length)) * 100)
    : 0;
  const choisirCampagne = (id: string) => {
    setCampagneId(id);
    localStorage.setItem('sigp-campagne', id);
    setZoneId('');
    setZones([]);
  };
  // Navigation par l'utilisateur : le message affiché ne le suit pas d'un onglet à l'autre.
  const naviguer = (v: Vue) => {
    setMessage(null);
    setVue(v);
  };
  const choisirZone = (id: string) => {
    setZoneId(id);
    localStorage.setItem('sigp-zone', id);
  };
  const etatReseau = (
    <span className={enLigne ? 'etat-reseau' : 'etat-reseau hors'} aria-live="polite">
      <i aria-hidden />
      {enLigne ? 'En ligne' : 'Hors ligne'}
    </span>
  );

  return (
    <div className={connecte ? 'ecran' : 'ecran ecran-connexion'}>
      {connecte && vue === 'accueil' ? (
        <header className="entete-app entete-accueil">
          <div className="entete-ligne">
            <span className="avatar" aria-hidden>
              {initiales || <LogoSigp />}
            </span>
            <p className="salutation">{prenom ? `Bonjour, ${prenom}` : 'Bonjour'}</p>
            {etatReseau}
          </div>
          <h1>Quelle zone inventorier aujourd’hui&nbsp;?</h1>
          <div className="entete-actions">
            <button
              type="button"
              className="bouton-rond"
              aria-label="Actualiser les campagnes"
              disabled={!enLigne || chargement}
              onClick={() => void chargerCampagnes()}
            >
              <svg viewBox="0 0 24 24" aria-hidden>
                <path d="M20 11a8 8 0 1 0-2.3 5.7" />
                <path d="M20 4v7h-7" />
              </svg>
            </button>
            <label className="sr-only" htmlFor="campagne">
              Campagne
            </label>
            <select
              id="campagne"
              className="select-pilule"
              value={campagneId}
              onChange={(e) => choisirCampagne(e.target.value)}
              disabled={chargement || campagnes.length === 0}
            >
              {campagnes.length === 0 ? (
                <option value="">{chargement ? 'Chargement…' : 'Aucune campagne'}</option>
              ) : (
                campagnes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.libelle}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              className="bouton-rond"
              aria-label="Rechercher un bien"
              onClick={() => naviguer('ots')}
            >
              <svg viewBox="0 0 24 24" aria-hidden>
                <circle cx="11" cy="11" r="6.5" />
                <path d="m16 16 4.5 4.5" />
              </svg>
            </button>
          </div>
        </header>
      ) : connecte ? (
        <header className="entete-app">
          <div className="entete-ligne">
            <button
              type="button"
              className="bouton-retour"
              aria-label="Retour à la mission"
              onClick={() => naviguer('accueil')}
            >
              <svg viewBox="0 0 24 24" aria-hidden>
                <path d="M15 5l-7 7 7 7" />
              </svg>
            </button>
            <div className="entete-textes">
              <h1>{enTete.titre}</h1>
              <p className="sous-titre">{enTete.sous}</p>
            </div>
            {etatReseau}
          </div>
          {vue === 'scan' && pretACompter && zone && (
            <div className="entete-pastilles">
              <span className="pastille-bleue">{zone.code}</span>
              <span className="entete-meta">
                {biensComptes}/{paquet!.biens.length} comptés
              </span>
            </div>
          )}
        </header>
      ) : (
        <header className="hero-connexion">
          {etatReseau}
          <span className="hero-logo" aria-hidden>
            <LogoSigp />
          </span>
          <p className="marque">SIGP Inventaire</p>
          <h1>L’inventaire terrain, simplement.</h1>
          <p className="sous-titre">Scannez, comptez et synchronisez vos biens — même sans réseau.</p>
        </header>
      )}

      <main className={connecte ? 'contenu' : 'feuille carte-connexion'} key={connecte ? vue : 'connexion'}>
        {connecte && <BandeauAbonnement abonnement={moi?.abonnement} />}
        {message && (
          <p className={messageEstErreur(message) ? 'toast alerte' : 'toast ok'} role="status">
            <span className="toast-icone" aria-hidden>
              {messageEstErreur(message) ? '!' : '✓'}
            </span>
            <span>{message}</span>
          </p>
        )}
        {connecte && (
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            aria-hidden="true"
            tabIndex={-1}
            onChange={(e) => void photoPrise(e.target.files?.[0])}
          />
        )}

        {!connecte && (
          <form
            className="form-login"
            onSubmit={(e) => {
              e.preventDefault();
              if (etapeConnexion === 'identifiant') void verifierPremiereConnexion();
              else if (etapeConnexion === 'creer-mot-de-passe') void definirMotDePassePremiereConnexion();
              else void connexion();
            }}
          >
            <p className="intro-courte">
              {etapeConnexion === 'creer-mot-de-passe'
                ? `Bienvenue${nomPremiereConnexion ? ` ${nomPremiereConnexion}` : ''}. Créez votre mot de passe pour activer le compte.`
                : etapeConnexion === 'mot-de-passe'
                  ? `Bonjour${nomPremiereConnexion ? ` ${nomPremiereConnexion}` : ''}. Saisissez votre mot de passe.`
                  : 'Connectez-vous avec votre identifiant SIGP pour accéder à vos missions d’inventaire.'}
            </p>
            <ol className="etapes-connexion" aria-label="Étapes de connexion">
              <li className={etapeConnexion === 'identifiant' ? 'courant' : 'fait'}>Identifiant</li>
              <li className={etapeConnexion === 'identifiant' ? '' : 'courant'}>
                {etapeConnexion === 'creer-mot-de-passe' ? 'Activation' : 'Mot de passe'}
              </li>
            </ol>

            {etapeConnexion === 'identifiant' && (
              <>
                <label htmlFor="identifiant">Identifiant</label>
                <input
                  id="identifiant"
                  value={identifiant}
                  onChange={(e) => setIdentifiant(e.target.value)}
                  autoComplete="username"
                  placeholder="Identifiant ou e-mail"
                  disabled={chargement}
                />
                <button
                  type="submit"
                  className="plein"
                  disabled={!enLigne || chargement || !identifiant.trim()}
                >
                  {chargement ? 'Vérification…' : 'Continuer'}
                </button>
                {/* Raccourcis vers les comptes de démonstration : développement uniquement. */}
                {import.meta.env.DEV && (
                  <p className="aide">
                    Démo :{' '}
                    <button
                      type="button"
                      className="lien"
                      onClick={() => {
                        setIdentifiant('a.bamba');
                        setEtapeConnexion('identifiant');
                        setMotDePasse('');
                        setConfirmationMdp('');
                        setNomPremiereConnexion(null);
                      }}
                    >
                      a.bamba
                    </button>
                  </p>
                )}
              </>
            )}

            {etapeConnexion === 'mot-de-passe' && (
              <>
                <p className="aide">
                  Compte : <strong>{identifiant}</strong>{' '}
                  <button
                    type="button"
                    className="lien"
                    onClick={() => {
                      setEtapeConnexion('identifiant');
                      setMotDePasse('');
                      setNomPremiereConnexion(null);
                      setMessage(null);
                    }}
                  >
                    Changer
                  </button>
                </p>
                <label htmlFor="mot-de-passe">Mot de passe</label>
                <input
                  id="mot-de-passe"
                  type="password"
                  value={motDePasse}
                  onChange={(e) => setMotDePasse(e.target.value)}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  disabled={chargement}
                  autoFocus
                />
                {codeDemande && (
                  <>
                    <label htmlFor="code-connexion">Code à 6 chiffres (si votre compte en utilise un)</label>
                    <input
                      id="code-connexion"
                      inputMode="numeric"
                      maxLength={6}
                      value={codeConnexion}
                      onChange={(e) => setCodeConnexion(e.target.value)}
                      autoComplete="one-time-code"
                      placeholder="Application d’authentification"
                      disabled={chargement}
                    />
                  </>
                )}
                <button type="submit" className="plein" disabled={!enLigne || chargement || !motDePasse}>
                  {chargement ? 'Connexion…' : 'Se connecter'}
                </button>
              </>
            )}

            {etapeConnexion === 'creer-mot-de-passe' && (
              <>
                <p className="aide">
                  Compte : <strong>{identifiant}</strong>{' '}
                  <button
                    type="button"
                    className="lien"
                    onClick={() => {
                      setEtapeConnexion('identifiant');
                      setMotDePasse('');
                      setConfirmationMdp('');
                      setJetonInvitation('');
                      setNomPremiereConnexion(null);
                      setMessage(null);
                    }}
                  >
                    Changer
                  </button>
                </p>
                <label htmlFor="jeton-invitation">Code d’invitation</label>
                <input
                  id="jeton-invitation"
                  type="text"
                  value={jetonInvitation}
                  onChange={(e) => setJetonInvitation(e.target.value)}
                  autoComplete="one-time-code"
                  placeholder="Fourni par votre administrateur"
                  disabled={chargement}
                  autoFocus
                />
                <label htmlFor="nouveau-mdp">Nouveau mot de passe</label>
                <input
                  id="nouveau-mdp"
                  type="password"
                  value={motDePasse}
                  onChange={(e) => setMotDePasse(e.target.value)}
                  autoComplete="new-password"
                  placeholder="12 caractères min., lettres et chiffres"
                  disabled={chargement}
                />
                <label htmlFor="confirm-mdp">Confirmer</label>
                <input
                  id="confirm-mdp"
                  type="password"
                  value={confirmationMdp}
                  onChange={(e) => setConfirmationMdp(e.target.value)}
                  autoComplete="new-password"
                  placeholder="Retapez le mot de passe"
                  disabled={chargement}
                />
                <button
                  type="submit"
                  className="plein"
                  disabled={!enLigne || chargement || !jetonInvitation || !motDePasse || !confirmationMdp}
                >
                  {chargement ? 'Enregistrement…' : 'Créer mon mot de passe'}
                </button>
              </>
            )}
            {onSignaler && (
              <p className="aide signalement-retour">
                Pas de compte ?{' '}
                <button type="button" className="lien" onClick={onSignaler}>
                  Signaler un problème sur un équipement
                </button>
              </p>
            )}
            <p className="signature-editeur">
              Une solution <strong>Burinfort SA</strong>
            </p>
          </form>
        )}

        {vue === 'accueil' && connecte && (
          <>
            {campagnes.length === 0 && !chargement && (
              <EtatVide
                titre="Aucune campagne d’inventaire ouverte"
                texte="Votre gestionnaire doit ouvrir une campagne depuis l’espace web SIGP. Elle apparaîtra ici automatiquement."
                action={
                  enLigne ? { libelle: 'Actualiser', onClick: () => void chargerCampagnes() } : undefined
                }
              />
            )}
            {campagnes.length > 0 && (
              <section className="section">
                <div className="section-tete">
                  <h2>Zones à inventorier</h2>
                  <p className="section-sous">
                    {campagne ? `${campagne.libelle} · ` : ''}
                    {listeZonesSelect.length} zone{listeZonesSelect.length > 1 ? 's' : ''}
                  </p>
                </div>
                {listeZonesSelect.length === 0 ? (
                  <p className="vide">Aucune zone dans cette campagne.</p>
                ) : (
                  <div className="liste-zones" aria-label="Zones de la campagne">
                    {listeZonesSelect.map((z) => (
                      <button
                        type="button"
                        key={z.id}
                        className={`carte-zone${z.id === zoneId ? ' choisie' : ''}${z.nombreBiensAttendus === 0 ? ' sans-bien' : ''}`}
                        aria-pressed={z.id === zoneId}
                        onClick={() => choisirZone(z.id)}
                      >
                        <span className="carte-zone-picto" aria-hidden>
                          <svg viewBox="0 0 24 24">
                            <path d="M4 20V8l8-4 8 4v12" />
                            <path d="M9 20v-5h6v5M8 10h.01M12 10h.01M16 10h.01" />
                          </svg>
                        </span>
                        <span className="carte-zone-texte">
                          <strong>{z.libelle}</strong>
                          <small>{z.code}</small>
                        </span>
                        <span className="carte-zone-nb">
                          {z.nombreBiensAttendus}
                          <small>bien{z.nombreBiensAttendus > 1 ? 's' : ''}</small>
                        </span>
                        <span className="carte-zone-choix" aria-hidden>
                          {z.id === zoneId && (
                            <svg viewBox="0 0 24 24">
                              <path d="M20 6 9 17l-5-5" />
                            </svg>
                          )}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}

            {zone && (
              <section className="section">
                <div className="section-tete">
                  <h2>Ma mission</h2>
                  <p className="section-sous">Zone sélectionnée</p>
                </div>
                <div className={`carte-mission${nbBiensZone === 0 ? ' sans-bien' : ''}`} aria-live="polite">
                  <div className="carte-mission-tete">
                    <div>
                      <strong>{zone.libelle}</strong>
                      <small>
                        {zone.code}
                        {campagne ? ` · ${campagne.code}` : ''}
                      </small>
                    </div>
                    <span className="carte-mission-nb">
                      {nbBiensZone}
                      <small>bien{nbBiensZone > 1 ? 's' : ''}</small>
                    </span>
                  </div>
                  {paquetPourZone ? (
                    <div className="jauge">
                      <div className="jauge-texte">
                        Déjà comptés :{' '}
                        <strong>
                          {biensComptes}/{paquet!.biens.length}
                        </strong>
                      </div>
                      <div className="jauge-barre">
                        <span style={{ width: `${progression}%` }} />
                      </div>
                    </div>
                  ) : (
                    <p className="carte-mission-texte">
                      {nbBiensZone === 0
                        ? 'Aucun bien attendu dans cette zone : choisissez-en une autre.'
                        : 'La liste des biens sera enregistrée sur le téléphone : vous pourrez compter même sans réseau.'}
                    </p>
                  )}
                  <button
                    type="button"
                    className="plein"
                    disabled={!enLigne || chargement || !zoneId || nbBiensZone === 0}
                    onClick={() => void chargerZone({ allerAuScan: true })}
                  >
                    {chargement
                      ? 'Préparation…'
                      : paquetPourZone
                        ? 'Continuer le scan'
                        : `Commencer · ${nbBiensZone} bien${nbBiensZone > 1 ? 's' : ''}`}
                  </button>
                </div>
              </section>
            )}

            {pending > 0 && (
              <button
                type="button"
                className="plein secondaire"
                disabled={!enLigne || chargement || !pretACompter}
                onClick={() => void synchroniser()}
              >
                Envoyer {pending} constat{pending > 1 ? 's' : ''}
              </button>
            )}

            <section className="section">
              <div className="section-tete">
                <h2>Raccourcis</h2>
                <p className="section-sous">Accès rapide</p>
              </div>
              <div className="raccourcis">
                <button type="button" className="raccourci" onClick={() => naviguer('scan')}>
                  <span className="raccourci-rond" aria-hidden>
                    <svg viewBox="0 0 24 24">
                      <path d="M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3M7 12h10" />
                    </svg>
                  </span>
                  <span className="raccourci-texte">
                    <strong>Scanner</strong>
                    <small>Compter un bien</small>
                  </span>
                </button>
                <button type="button" className="raccourci" onClick={() => naviguer('file')}>
                  <span className="raccourci-rond" aria-hidden>
                    <svg viewBox="0 0 24 24">
                      <path d="M12 16V4M7 9l5-5 5 5M5 20h14" />
                    </svg>
                    {pending > 0 && <i className="raccourci-badge">{pending > 9 ? '9+' : pending}</i>}
                  </span>
                  <span className="raccourci-texte">
                    <strong>Envois</strong>
                    <small>À synchroniser</small>
                  </span>
                </button>
                <button type="button" className="raccourci" onClick={() => naviguer('ots')}>
                  <span className="raccourci-rond" aria-hidden>
                    <svg viewBox="0 0 24 24">
                      <rect x="5" y="3" width="14" height="18" rx="2" />
                      <path d="M9 8h6M9 12h6M9 16h3" />
                    </svg>
                  </span>
                  <span className="raccourci-texte">
                    <strong>Fiche bien</strong>
                    <small>Chercher un bien</small>
                  </span>
                </button>
                <button
                  type="button"
                  className="raccourci"
                  disabled={!enLigne || chargement || !paquetPourZone}
                  onClick={() => void chargerZone({ allerAuScan: false })}
                >
                  <span className="raccourci-rond" aria-hidden>
                    <svg viewBox="0 0 24 24">
                      <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
                    </svg>
                  </span>
                  <span className="raccourci-texte">
                    <strong>Recharger</strong>
                    <small>Liste de la zone</small>
                  </span>
                </button>
              </div>
            </section>
          </>
        )}

        {connecte && vue === 'compte' && (
          <>
            <div className="carte-profil">
              <span className="avatar grand" aria-hidden>
                {initiales || <LogoSigp />}
              </span>
              <div>
                <strong>{moi?.nomComplet ?? identifiant}</strong>
                <small>
                  {moi?.identifiant}
                  {moi?.profils.includes('AGENT_INVENTAIRE') ? ' · Inventoriste' : ''}
                </small>
              </div>
            </div>

            <div className="section-tete">
              <h2>Application</h2>
              <p className="section-sous">Données et installation</p>
            </div>
            <div className="liste-options">
              <button type="button" disabled={!enLigne || chargement} onClick={() => void chargerCampagnes()}>
                <span className="option-icone" aria-hidden>
                  <svg viewBox="0 0 24 24">
                    <path d="M20 11a8 8 0 1 0-2.3 5.7" />
                    <path d="M20 4v7h-7" />
                  </svg>
                </span>
                <span className="option-texte">
                  Actualiser les campagnes
                  <small>Récupérer les dernières zones ouvertes</small>
                </span>
              </button>
              <button
                type="button"
                disabled={rechercheMaj}
                onClick={() => {
                  setRechercheMaj(true);
                  void rechercherMiseAJour()
                    .catch((): ResultatRecherche => 'impossible')
                    .then((r) => {
                      setRechercheMaj(false);
                      if (r === 'a-jour') setMessage('Vous avez la dernière version de SIGP.');
                      if (r === 'impossible')
                        setMessage('Vérification impossible : vérifiez votre connexion, puis réessayez.');
                    });
                }}
              >
                <span className="option-icone" aria-hidden>
                  <svg viewBox="0 0 24 24">
                    <path d="M12 3v12M7 8l5-5 5 5" />
                    <path d="M5 21h14" />
                  </svg>
                </span>
                <span className="option-texte">
                  {rechercheMaj ? 'Recherche d’une mise à jour…' : 'Rechercher une mise à jour'}
                  <small>Version installée : {VERSION_SIGP}</small>
                </span>
              </button>
              <a href={URL_ESPACE_WEB} target="_blank" rel="noreferrer">
                <span className="option-icone" aria-hidden>
                  <svg viewBox="0 0 24 24">
                    <rect x="3" y="4" width="18" height="13" rx="2" />
                    <path d="M8 21h8M12 17v4" />
                  </svg>
                </span>
                <span className="option-texte">
                  Ouvrir l’espace web
                  <small>Rapprochement, rapports et paramètres</small>
                </span>
              </a>
              {!installee && !masquerInstall && (
                <button
                  type="button"
                  onClick={() => {
                    if (!peutInstaller) {
                      setMessage('Android : menu ⋮ → Installer. iPhone : Partager → Sur l’écran d’accueil.');
                      return;
                    }
                    void obtenirInviteInstallation()
                      .installer()
                      .then((ok) => {
                        if (ok) setMessage('Application installée.');
                        setPeutInstaller(obtenirInviteInstallation().disponible);
                      });
                  }}
                >
                  <span className="option-icone" aria-hidden>
                    <svg viewBox="0 0 24 24">
                      <rect x="7" y="2" width="10" height="20" rx="2" />
                      <path d="M12 7v7M9 11l3 3 3-3" />
                    </svg>
                  </span>
                  <span className="option-texte">
                    Installer l’application
                    <small>Icône sur l’écran d’accueil, usage hors ligne</small>
                  </span>
                </button>
              )}
              <button type="button" className="danger" onClick={() => deconnexion()}>
                <span className="option-icone" aria-hidden>
                  <svg viewBox="0 0 24 24">
                    <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11" />
                  </svg>
                </span>
                <span className="option-texte">Se déconnecter</span>
              </button>
            </div>
            {!installee && !masquerInstall && (
              <button
                type="button"
                className="lien-plus"
                onClick={() => {
                  localStorage.setItem('sigp-masquer-install', '1');
                  setMasquerInstall(true);
                }}
              >
                Ne plus proposer l’installation
              </button>
            )}
            <p className="signature-editeur">
              SIGP Inventaire · une solution <strong>Burinfort SA</strong>
            </p>
          </>
        )}

        {connecte && vue === 'scan' && (
          <>
            {!pretACompter ? (
              <EtatVide
                icone="scan"
                titre="Aucune zone chargée"
                texte="Choisissez une campagne et une zone dans votre mission : la liste des biens à compter sera enregistrée sur le téléphone."
                action={{ libelle: 'Choisir une zone', onClick: () => setVue('accueil') }}
              />
            ) : (
              <>
                <div className="compteur-scan">
                  <div>
                    <span className="compteur-scan-nb">
                      {biensComptes}
                      <small>/{paquet!.biens.length}</small>
                    </span>
                    <span className="compteur-scan-label">comptés</span>
                    <span
                      className={`position-scan${etatPosition.etat === 'ok' ? ' ok' : ''}`}
                      title="La position du téléphone est notée à chaque bien scanné"
                    >
                      <Trait nom="map-pin" />{' '}
                      {etatPosition.etat === 'ok'
                        ? `Position ± ${etatPosition.precision} m`
                        : etatPosition.etat === 'recherche'
                          ? 'Recherche de la position…'
                          : etatPosition.etat === 'refusee'
                            ? 'Position refusée : le comptage continue sans elle'
                            : 'Position introuvable : le comptage continue sans elle'}
                    </span>
                  </div>
                  <div className="jauge-barre">
                    <span
                      style={{
                        width: `${Math.min(100, (biensComptes / Math.max(1, paquet!.biens.length)) * 100)}%`,
                      }}
                    />
                  </div>
                </div>

                {dernierConstat && (
                  <div className="dernier-compte">
                    <ApercuPhoto constat={dernierConstat} />
                    <span className="dernier-compte-texte">
                      <small>Dernier bien compté</small>
                      <strong>{dernierConstat.identifiantEtiquetteScanne ?? 'Sans code'}</strong>
                    </span>
                    {dernierConstat.sync !== 'sent' && (
                      <button
                        type="button"
                        className="bouton-photo"
                        onClick={() => prendrePhoto(dernierConstat.id)}
                      >
                        <Trait nom="camera" /> {dernierConstat.photoId ? 'Changer' : 'Photo'}
                      </button>
                    )}
                  </div>
                )}
                {dernierConstat && dernierConstat.bienId && dernierConstat.sync !== 'sent' && (
                  <div className="etat-dernier" role="group" aria-label="État du dernier bien compté">
                    <span>État du bien :</span>
                    {ETATS_PHYSIQUES.map((e) => (
                      <button
                        key={e.code}
                        type="button"
                        className={`etat-puce etat-${e.ton}${
                          (dernierConstat.etatPhysique ?? ETAT_PAR_DEFAUT) === e.code ? ' actif' : ''
                        }`}
                        aria-pressed={(dernierConstat.etatPhysique ?? ETAT_PAR_DEFAUT) === e.code}
                        onClick={() => void changerEtat(dernierConstat.id, e.code)}
                      >
                        {e.libelle}
                      </button>
                    ))}
                  </div>
                )}

                {modeScan === 'camera' && (
                  <CameraScan
                    actif={vue === 'scan' && modeScan === 'camera' && pretACompter && !prisePhoto}
                    onCode={(code) => void enregistrerScanRef.current(code)}
                    onInfo={(msg) => setMessage(msg)}
                    onErreur={(msg) => {
                      setMessage(msg);
                      setModeScan('saisie');
                      setModesAvances(true);
                    }}
                  />
                )}

                {modeScan === 'douchette' && (
                  <div>
                    <label htmlFor="scan">Douchette</label>
                    <input
                      id="scan"
                      ref={scanInputRef}
                      value={scan}
                      onChange={(e) => setScan(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void enregistrerScan();
                        }
                      }}
                      placeholder="Scannez ici…"
                      autoComplete="off"
                      inputMode="none"
                    />
                  </div>
                )}

                {modeScan === 'saisie' && (
                  <div>
                    <label htmlFor="scan">Code étiquette</label>
                    <input
                      id="scan"
                      ref={scanInputRef}
                      value={scan}
                      onChange={(e) => setScan(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void enregistrerScan();
                      }}
                      placeholder="Ex. PILOTE-PORT-2026-000028"
                      autoComplete="off"
                      inputMode="text"
                    />
                    <button
                      type="button"
                      className="plein"
                      disabled={!scan.trim()}
                      onClick={() => void enregistrerScan()}
                    >
                      Valider
                    </button>
                    {import.meta.env.DEV && (
                      <p className="exemple">
                        Essai :{' '}
                        <button type="button" className="lien" onClick={() => setScan(exempleScan)}>
                          {exempleScan}
                        </button>
                      </p>
                    )}
                  </div>
                )}

                <button type="button" className="lien-plus" onClick={() => setModesAvances((v) => !v)}>
                  {modesAvances ? 'Masquer les modes' : 'Changer de mode (douchette / saisie)'}
                </button>
                {modesAvances && (
                  <div className="modes" role="tablist" aria-label="Mode de scan">
                    <button
                      type="button"
                      role="tab"
                      className={modeScan === 'camera' ? 'actif' : ''}
                      disabled={!cameraDispo}
                      onClick={() => setModeScan('camera')}
                    >
                      Caméra
                    </button>
                    <button
                      type="button"
                      role="tab"
                      className={modeScan === 'douchette' ? 'actif' : ''}
                      onClick={() => setModeScan('douchette')}
                    >
                      Douchette
                    </button>
                    <button
                      type="button"
                      role="tab"
                      className={modeScan === 'saisie' ? 'actif' : ''}
                      onClick={() => setModeScan('saisie')}
                    >
                      Saisie
                    </button>
                  </div>
                )}

                {(pending > 0 || photosEnAttente > 0) && (
                  <button
                    type="button"
                    className="plein"
                    disabled={!enLigne || chargement}
                    onClick={() => void synchroniser()}
                  >
                    {pending > 0
                      ? `Envoyer ${pending} constat${pending > 1 ? 's' : ''}`
                      : `Envoyer ${photosEnAttente} photo${photosEnAttente > 1 ? 's' : ''}`}
                  </button>
                )}
              </>
            )}
          </>
        )}

        {connecte && vue === 'file' && (
          <>
            {(pending > 0 || photosEnAttente > 0) && (
              <button
                type="button"
                className="plein"
                disabled={!enLigne || chargement || !pretACompter}
                onClick={() => void synchroniser()}
              >
                {pending > 0
                  ? `Envoyer ${pending} en attente`
                  : `Envoyer ${photosEnAttente} photo${photosEnAttente > 1 ? 's' : ''}`}
              </button>
            )}
            <div className="resume-envois">
              <div className={pending > 0 ? 'attente' : ''}>
                <strong>{pending}</strong>
                <span>en attente</span>
              </div>
              <div>
                <strong>{envoyes}</strong>
                <span>envoyé{envoyes > 1 ? 's' : ''}</span>
              </div>
            </div>
            <ul className="liste">
              {constats.map((c) => (
                <li key={c.id} className={c.photoMiniature ? 'avec-photo' : undefined}>
                  {c.photoMiniature ? (
                    <ApercuPhoto constat={c} />
                  ) : (
                    <span className={`liste-puce${c.sync === 'pending' ? ' attente' : ''}`} aria-hidden>
                      <svg viewBox="0 0 24 24" width="18" height="18">
                        <rect x="6" y="6" width="12" height="12" rx="2" />
                        <path d="M9 3h6M9 21h6" />
                      </svg>
                    </span>
                  )}
                  <span className="liste-corps">
                    <strong>{c.identifiantEtiquetteScanne ?? 'Sans code'}</strong>
                    <small>
                      {c.observation}
                      {c.precisionMetres !== undefined ? (
                        <>
                          {' · '}
                          <Trait nom="map-pin" /> ± {c.precisionMetres} m
                        </>
                      ) : (
                        ''
                      )}
                      {photoAEnvoyer(c)
                        ? ' · photo à envoyer'
                        : c.photoEtat === 'REFUSEE'
                          ? ' · photo refusée'
                          : ''}
                    </small>
                    {c.sync !== 'sent' && (
                      <span className="liste-actions">
                        <button
                          type="button"
                          className="bouton-photo petit"
                          onClick={() => prendrePhoto(c.id)}
                        >
                          <Trait nom="camera" /> {c.photoId ? 'Changer la photo' : 'Photo'}
                        </button>
                        {c.photoId && (
                          <button type="button" className="lien" onClick={() => void enleverPhoto(c.id)}>
                            Retirer
                          </button>
                        )}
                      </span>
                    )}
                  </span>
                  <span className={c.sync === 'pending' ? 'statut attente' : 'statut sync'}>
                    {c.sync === 'pending' ? 'À envoyer' : 'Envoyé'}
                  </span>
                </li>
              ))}
            </ul>
            {constats.length === 0 && (
              <EtatVide
                icone="liste"
                titre="Aucun constat pour l’instant"
                texte="Chaque bien scanné est enregistré ici, puis envoyé au serveur dès que le réseau est disponible."
              />
            )}
          </>
        )}

        {connecte && vue === 'ots' && (
          <>
            <p className="intro-courte">Saisissez le code d’un bien pour ouvrir sa fiche GMAO.</p>
            <label htmlFor="scan-ot">Code / RFID</label>
            <input
              id="scan-ot"
              value={scan}
              onChange={(e) => setScan(e.target.value)}
              placeholder="Code du bien"
              autoComplete="off"
            />
            <button
              type="button"
              className="plein"
              disabled={!scan.trim() || !enLigne || chargement}
              onClick={() => {
                void fetchApi(`/api/v1/biens/par-etiquette/${encodeURIComponent(scan.trim())}`, {
                  headers: entetesApi(entiteCourante),
                })
                  .then(async (r) => {
                    if (!r.ok) throw new Error('Bien introuvable.');
                    const bien = (await r.json()) as { id: string; codeBien: string; libelle: string };
                    setMessage(`${bien.codeBien} — ${bien.libelle}`);
                    window.open(`${URL_ESPACE_WEB}/?vue=gmao&bien=${bien.id}`, '_blank');
                  })
                  .catch((e: unknown) => setMessage(e instanceof Error ? e.message : 'Lecture impossible.'));
              }}
            >
              Ouvrir la fiche
            </button>
          </>
        )}
      </main>

      {connecte && (
        <nav className="nav-bas" aria-label="Navigation principale">
          {(
            [
              { cle: 'accueil', libelle: 'Mission', trace: 'M3 10.5 12 3l9 7.5M5.5 9.5V21h13V9.5' },
              { cle: 'scan', libelle: 'Scanner', trace: 'M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3M7 12h10' },
              { cle: 'file', libelle: 'Envois', trace: 'M12 16V4M7 9l5-5 5 5M5 20h14' },
              {
                cle: 'compte',
                libelle: 'Compte',
                trace: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
              },
            ] as const
          ).map((o) => {
            const actif = vue === o.cle || (o.cle === 'accueil' && vue === 'ots');
            return (
              <button
                key={o.cle}
                type="button"
                className={actif ? 'actif' : ''}
                aria-current={actif ? 'page' : undefined}
                aria-label={
                  o.cle === 'file' && pending + photosEnAttente > 0
                    ? `Envois, ${pending + photosEnAttente} en attente`
                    : o.libelle
                }
                onClick={() => naviguer(o.cle)}
              >
                <svg viewBox="0 0 24 24" aria-hidden>
                  <path d={o.trace} />
                </svg>
                <span className="nav-libelle" aria-hidden>
                  {o.libelle}
                </span>
                {o.cle === 'file' && pending + photosEnAttente > 0 && (
                  <span className="nav-badge">
                    {pending + photosEnAttente > 9 ? '9+' : pending + photosEnAttente}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}

/** Aperçu de la photo d'un constat (ou une icône d'appareil photo s'il n'y en a pas). */
function ApercuPhoto({ constat }: { constat: ConstatLocal }) {
  return constat.photoMiniature ? (
    <img className="photo-miniature" src={constat.photoMiniature} alt="Photo du bien" />
  ) : (
    <span className="photo-miniature vide" aria-hidden>
      <Trait nom="camera" />
    </span>
  );
}
