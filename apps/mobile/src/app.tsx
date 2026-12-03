import { useEffect, useMemo, useRef, useState } from 'react';

import { bipScanDoublon, bipScanOk } from './bip-scan.js';
import { CameraScan } from './camera-scan.js';
import {
  ajouterConstat,
  chercherBien,
  lirePaquet,
  listerConstats,
  marquerEchec,
  marquerEnvoyes,
  paquetExpire,
  paquetExpireBientot,
  sauverPaquet,
  type ConstatLocal,
  type PaquetLocal,
} from './offline.js';
import { estModeStandalone, obtenirInviteInstallation, surInstallationDisponible } from './pwa.js';

type Vue = 'accueil' | 'scan' | 'file' | 'ots';
type ModeScan = 'camera' | 'douchette' | 'saisie';

function vueInitiale(): Vue {
  const q = new URLSearchParams(window.location.search).get('vue');
  if (q === 'scan' || q === 'file' || q === 'ots' || q === 'accueil') return q;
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

const CLE_JETON = 'sigp-mobile-jeton';
const CLE_IDENTIFIANT = 'sigp-mobile-identifiant';
const ENTITE_PILOTE = '20000000-0000-0000-0000-000000000001';
const _MDP_DEMO = 'Patrimoine-Dev-2026';

type ProfilMoi = {
  utilisateurId: string;
  agentId: string;
  identifiant: string;
  nomComplet: string;
  email: string;
  profils: string[];
};
/** Entité de travail (démo PILOTE). En production : fournie par le profil agent. */
const ENTITE_ID = (() => {
  const stockee = localStorage.getItem('sigp-entite');
  if (stockee && /^[0-9a-f-]{36}$/i.test(stockee)) return stockee;
  localStorage.setItem('sigp-entite', ENTITE_PILOTE);
  return ENTITE_PILOTE;
})();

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
  const jeton = localStorage.getItem(CLE_JETON);
  return {
    'x-entite-id': entiteId || ENTITE_PILOTE,
    ...(jeton ? { authorization: `Bearer ${jeton}` } : {}),
    ...extras,
  };
}

/** Appels API authentifiés : pas de cookie BFF web (évite 403 sur localhost). */
function fetchApi(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, { ...init, credentials: 'omit' });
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

function messageEstErreur(texte: string): boolean {
  return /refus|échec|impossible|introuvable|erreur|non authentifié|caméra|permission/i.test(texte);
}

export function App() {
  const [vue, setVue] = useState<Vue>(vueInitiale);
  const entiteId = ENTITE_ID;

  const [campagnes, setCampagnes] = useState<CampagneOption[]>([]);
  const [zones, setZones] = useState<ZoneOption[]>([]);
  const [campagneId, setCampagneId] = useState(localStorage.getItem('sigp-campagne') ?? '');
  const [zoneId, setZoneId] = useState(localStorage.getItem('sigp-zone') ?? '');

  const [paquet, setPaquet] = useState<PaquetLocal | null>(null);
  const [constats, setConstats] = useState<ConstatLocal[]>([]);
  const [scan, setScan] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [enLigne, setEnLigne] = useState(navigator.onLine);
  const [connecte, setConnecte] = useState(() => Boolean(localStorage.getItem(CLE_JETON)));
  const [moi, setMoi] = useState<ProfilMoi | null>(null);
  const [identifiant, setIdentifiant] = useState(() => localStorage.getItem(CLE_IDENTIFIANT) ?? 'j.ahoulou');
  const [motDePasse, setMotDePasse] = useState('');
  const [confirmationMdp, setConfirmationMdp] = useState('');
  const [jetonInvitation, setJetonInvitation] = useState('');
  const [etapeConnexion, setEtapeConnexion] = useState<'identifiant' | 'mot-de-passe' | 'creer-mot-de-passe'>(
    'identifiant',
  );
  const [nomPremiereConnexion, setNomPremiereConnexion] = useState<string | null>(null);
  const [chargement, setChargement] = useState(false);
  const [modeScan, setModeScan] = useState<ModeScan>(() => (cameraDisponible() ? 'camera' : 'saisie'));
  const [peutInstaller, setPeutInstaller] = useState(() => obtenirInviteInstallation().disponible);
  const [installee] = useState(() => estModeStandalone());
  const [masquerInstall, setMasquerInstall] = useState(
    () => localStorage.getItem('sigp-masquer-install') === '1',
  );
  const [plusOuvert, setPlusOuvert] = useState(false);
  const [modesAvances, setModesAvances] = useState(false);
  const scanInputRef = useRef<HTMLInputElement | null>(null);
  const enregistrerScanRef = useRef<(code?: string) => Promise<void>>(async () => undefined);

  const campagne = campagnes.find((c) => c.id === campagneId) ?? null;
  const zone = zones.find((z) => z.id === zoneId) ?? null;
  const zonesUtiles = useMemo(() => zones.filter((z) => (z.nombreBiensAttendus ?? 0) > 0), [zones]);
  const nbBiensZone = zone?.nombreBiensAttendus ?? 0;
  const exempleScan = paquet?.biens[0]?.codeBien ?? 'PILOTE-PORT-2026-000028';

  const pending = useMemo(() => constats.filter((c) => c.sync === 'pending').length, [constats]);
  const envoyes = useMemo(() => constats.filter((c) => c.sync === 'sent').length, [constats]);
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
      void chargerProfil();
      void chargerCampagnes({ silencieux: true });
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
    try {
      if (!opts?.silencieux) setChargement(true);
      const qs = new URLSearchParams({ taille: '50' });
      qs.append('statut', 'OUVERTE');
      qs.append('statut', 'EN_COURS');
      const reponse = await fetchApi(`/api/v1/campagnes-inventaire?${qs}`, {
        headers: entetesApi(entiteId),
      });
      if (reponse.status === 401 || reponse.status === 403) {
        localStorage.removeItem(CLE_JETON);
        setConnecte(false);
        throw new Error(
          await messageErreurHttp(
            reponse,
            reponse.status === 401
              ? 'Session expirée. Reconnectez-vous'
              : 'Accès refusé aux campagnes. Reconnectez-vous',
          ),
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
        setMessage(
          'Aucune campagne ouverte (statut OUVERTE / EN_COURS). Sur le web : commission + « Ouvrir », ou rouvrez une campagne annulée / clôturée.',
        );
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
        headers: entetesApi(entiteId),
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

  async function chargerProfil() {
    try {
      const reponse = await fetchApi('/api/v1/moi', { headers: entetesApi(entiteId) });
      if (reponse.status === 401 || reponse.status === 403) {
        deconnexion(true);
        return;
      }
      if (!reponse.ok) return;
      const data = (await reponse.json()) as ProfilMoi;
      setMoi(data);
      if (data.identifiant) localStorage.setItem(CLE_IDENTIFIANT, data.identifiant);
    } catch {
      /* hors ligne : on garde le jeton local */
    }
  }

  function deconnexion(silencieux = false) {
    localStorage.removeItem(CLE_JETON);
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
      const corps = new URLSearchParams({
        grant_type: 'password',
        client_id: 'sigp-test',
        username: user,
        password: pass,
      });
      const reponse = await fetch('/realms/sigp/protocol/openid-connect/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: corps,
      });
      if (!reponse.ok) throw new Error('Identifiant ou mot de passe incorrect.');
      const data = (await reponse.json()) as { access_token: string };
      localStorage.setItem(CLE_JETON, data.access_token);
      localStorage.setItem(CLE_IDENTIFIANT, user);
      localStorage.setItem('sigp-entite', ENTITE_PILOTE);
      setIdentifiant(user);
      setMotDePasse('');
      setConfirmationMdp('');
      setEtapeConnexion('identifiant');
      setNomPremiereConnexion(null);
      setConnecte(true);
      if (!opts?.silencieux) setMessage(`Connecté : ${user}`);
      await chargerProfil();
      await chargerCampagnes({ silencieux: opts?.silencieux });
    } catch (e: unknown) {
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
    localStorage.setItem('sigp-entite', entiteId);
    localStorage.setItem('sigp-campagne', campagneId);
    localStorage.setItem('sigp-zone', zoneId);
    try {
      if (!connecte || !localStorage.getItem(CLE_JETON)) {
        setMessage('Connectez-vous pour charger la zone.');
        return;
      }
      const reponse = await fetchApi(`/api/v1/zones-inventaire/${zoneId}/paquet-synchronisation`, {
        headers: entetesApi(entiteId),
      });
      if (reponse.status === 401) {
        localStorage.removeItem(CLE_JETON);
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
        entiteId,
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
    const code = (codeForce ?? scan).trim();
    if (!code) return;
    let bien = chercherBien(paquet.biens, code);
    // Si absent du paquet zone mais connu au serveur : rattache en ligne
    if (!bien && enLigne && connecte) {
      try {
        const r = await fetchApi(`/api/v1/biens/par-etiquette/${encodeURIComponent(code)}`, {
          headers: entetesApi(entiteId),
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
      horodatage: new Date().toISOString(),
      numeroComptage: 1,
      sync: 'pending',
    };
    await ajouterConstat(constat);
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
      setMessage('Rien à envoyer pour le moment.');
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
            agentId: '40000000-0000-0000-0000-000000000002',
            ...(c.bienId ? { bienId: c.bienId } : {}),
            ...(c.identifiantEtiquetteScanne
              ? { identifiantEtiquetteScanne: c.identifiantEtiquetteScanne }
              : {}),
            ...(c.observation ? { observation: c.observation } : {}),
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
        throw new Error('Envoi refusé. Réessayez quand le réseau est stable.');
      }
      await marquerEnvoyes(aEnvoyer.map((c) => c.id));
      await rafraichir();
      const alerte = paquetExpireBientot(paquet) ? ' Paquet bientôt expiré — pensez à le renouveler.' : '';
      setMessage(
        (aEnvoyer.length === 1
          ? '1 constat envoyé au serveur.'
          : `${aEnvoyer.length} constats envoyés au serveur.`) + alerte,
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

  const titres: Record<Vue, { titre: string; sous: string }> = {
    accueil: {
      titre: connecte ? 'Mission' : 'Connexion',
      sous: connecte
        ? moi
          ? moi.nomComplet
          : 'Choisissez la zone à compter'
        : 'Identifiant agent inventaire',
    },
    scan: {
      titre: 'Scanner',
      sous: pretACompter ? `${biensComptes}/${paquet!.biens.length} comptés` : 'Chargez d’abord une zone',
    },
    file: {
      titre: 'Envois',
      sous: pending > 0 ? `${pending} à synchroniser` : 'Tout est à jour',
    },
    ots: { titre: 'GMAO', sous: 'Fiche d’un bien' },
  };
  const enTete = titres[vue];

  return (
    <div className="ecran">
      <header className="bandeau-vue">
        <div className="bandeau-haut">
          <div>
            <p className="marque">SIGP Inventaire</p>
            <h1>{enTete.titre}</h1>
            <p className="sous-titre">{enTete.sous}</p>
          </div>
          <div className="pilules-statut" aria-live="polite">
            <span className={enLigne ? 'pilule' : 'pilule warn'}>{enLigne ? 'En ligne' : 'Hors ligne'}</span>
            {pending > 0 && <span className="pilule accent">{pending}</span>}
          </div>
        </div>
      </header>

      <main className="feuille" key={vue}>
        {message && (
          <p className={messageEstErreur(message) ? 'toast alerte' : 'toast ok'} role="status">
            {message}
          </p>
        )}

        {vue === 'accueil' && !connecte && (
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
                  : 'Saisissez votre identifiant agent pour accéder aux missions d’inventaire.'}
            </p>

            {etapeConnexion === 'identifiant' && (
              <>
                <label htmlFor="identifiant">Identifiant</label>
                <input
                  id="identifiant"
                  value={identifiant}
                  onChange={(e) => setIdentifiant(e.target.value)}
                  autoComplete="username"
                  placeholder="ex. j.ahoulou"
                  disabled={chargement}
                />
                <button
                  type="submit"
                  className="plein"
                  disabled={!enLigne || chargement || !identifiant.trim()}
                >
                  {chargement ? 'Vérification…' : 'Continuer'}
                </button>
                <p className="aide">
                  Agent inventaire :{' '}
                  <button
                    type="button"
                    className="lien"
                    onClick={() => {
                      setIdentifiant('j.ahoulou');
                      setEtapeConnexion('identifiant');
                      setMotDePasse('');
                      setConfirmationMdp('');
                      setNomPremiereConnexion(null);
                    }}
                  >
                    j.ahoulou
                  </button>
                  {' · '}
                  Superviseur / gestionnaire :{' '}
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
          </form>
        )}

        {vue === 'accueil' && connecte && (
          <>
            <label htmlFor="campagne">Campagne</label>
            <select
              id="campagne"
              value={campagneId}
              onChange={(e) => {
                setCampagneId(e.target.value);
                localStorage.setItem('sigp-campagne', e.target.value);
                setZoneId('');
                setZones([]);
              }}
              disabled={!connecte || chargement || campagnes.length === 0}
            >
              {campagnes.length === 0 ? (
                <option value="">{chargement ? 'Chargement…' : 'Aucune campagne ouverte'}</option>
              ) : (
                campagnes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.libelle}
                  </option>
                ))
              )}
            </select>

            <label htmlFor="zone">Zone</label>
            <select
              id="zone"
              value={zoneId}
              onChange={(e) => {
                setZoneId(e.target.value);
                localStorage.setItem('sigp-zone', e.target.value);
              }}
              disabled={!connecte || chargement || listeZonesSelect.length === 0}
            >
              {listeZonesSelect.length === 0 ? (
                <option value="">Aucune zone</option>
              ) : (
                listeZonesSelect.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.code} — {z.libelle}
                  </option>
                ))
              )}
            </select>

            {zone && (
              <div className={`zone-hero${nbBiensZone === 0 ? ' vide' : ''}`} aria-live="polite">
                <p className="zone-hero-label">Biens à compter</p>
                <p className="zone-hero-nombre">{nbBiensZone}</p>
                <p className="zone-hero-meta">
                  <strong>{zone.code}</strong> · {zone.libelle}
                  {campagne ? ` · ${campagne.code}` : ''}
                </p>
                {paquetPourZone && (
                  <div className="jauge compacte" style={{ marginTop: '0.85rem', marginBottom: 0 }}>
                    <div className="jauge-texte">
                      Déjà comptés :{' '}
                      <strong>
                        {biensComptes}/{paquet!.biens.length}
                      </strong>
                    </div>
                    <div className="jauge-barre">
                      <span
                        style={{
                          width: `${Math.min(100, (biensComptes / Math.max(1, paquet!.biens.length)) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>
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

            <button type="button" className="lien-plus" onClick={() => setPlusOuvert((v) => !v)}>
              {plusOuvert ? 'Masquer les options' : 'Options'}
            </button>
            {plusOuvert && (
              <div className="menu-plus">
                {moi && (
                  <p className="aide" style={{ marginBottom: '0.35rem' }}>
                    Connecté : <strong>{moi.nomComplet}</strong> ({moi.identifiant})
                    {moi.profils.includes('AGENT_INVENTAIRE') ? ' · Inventoriste' : ''}
                  </p>
                )}
                <button
                  type="button"
                  className="plein secondaire"
                  disabled={!enLigne || chargement}
                  onClick={() => void chargerCampagnes()}
                >
                  Actualiser campagnes
                </button>
                {paquetPourZone && (
                  <button
                    type="button"
                    className="plein secondaire"
                    disabled={!enLigne || chargement}
                    onClick={() => void chargerZone({ allerAuScan: false })}
                  >
                    Recharger le paquet
                  </button>
                )}
                <button type="button" className="plein secondaire" onClick={() => setVue('ots')}>
                  Ouvrir une fiche GMAO
                </button>
                <button type="button" className="plein secondaire" onClick={() => deconnexion()}>
                  Se déconnecter
                </button>
                {!installee && !masquerInstall && (
                  <>
                    {peutInstaller ? (
                      <button
                        type="button"
                        className="plein secondaire"
                        onClick={() => {
                          void obtenirInviteInstallation()
                            .installer()
                            .then((ok) => {
                              if (ok) setMessage('Application installée.');
                              setPeutInstaller(obtenirInviteInstallation().disponible);
                            });
                        }}
                      >
                        Installer l’application
                      </button>
                    ) : (
                      <p className="aide">
                        Android : menu ⋮ → Installer. iPhone : Partager → Sur l’écran d’accueil.
                      </p>
                    )}
                    <button
                      type="button"
                      className="lien"
                      onClick={() => {
                        localStorage.setItem('sigp-masquer-install', '1');
                        setMasquerInstall(true);
                      }}
                    >
                      Ne plus afficher l’installation
                    </button>
                  </>
                )}
              </div>
            )}
          </>
        )}

        {vue === 'scan' && (
          <>
            {!pretACompter ? (
              <p className="aide">
                Aucune zone chargée.{' '}
                <button type="button" className="lien" onClick={() => setVue('accueil')}>
                  Choisir une zone
                </button>
              </p>
            ) : (
              <>
                <div className="compteur-scan">
                  <div>
                    <span className="compteur-scan-nb">
                      {biensComptes}
                      <small>/{paquet!.biens.length}</small>
                    </span>
                    <span className="compteur-scan-label">comptés</span>
                  </div>
                  <div className="jauge-barre">
                    <span
                      style={{
                        width: `${Math.min(100, (biensComptes / Math.max(1, paquet!.biens.length)) * 100)}%`,
                      }}
                    />
                  </div>
                </div>

                {modeScan === 'camera' && (
                  <CameraScan
                    actif={vue === 'scan' && modeScan === 'camera' && pretACompter}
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
                    <p className="exemple">
                      Essai :{' '}
                      <button type="button" className="lien" onClick={() => setScan(exempleScan)}>
                        {exempleScan}
                      </button>
                    </p>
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

                {pending > 0 && (
                  <button
                    type="button"
                    className="plein"
                    disabled={!enLigne || chargement}
                    onClick={() => void synchroniser()}
                  >
                    Envoyer {pending} constat{pending > 1 ? 's' : ''}
                  </button>
                )}
              </>
            )}
          </>
        )}

        {vue === 'file' && (
          <>
            {pending > 0 && (
              <button
                type="button"
                className="plein"
                disabled={!enLigne || chargement || !pretACompter}
                onClick={() => void synchroniser()}
              >
                Envoyer {pending} en attente
              </button>
            )}
            <p className="aide">
              {pending} en attente · {envoyes} envoyé{envoyes > 1 ? 's' : ''}
            </p>
            <ul className="liste">
              {constats.map((c) => (
                <li key={c.id}>
                  <span className={`liste-puce${c.sync === 'pending' ? ' attente' : ''}`} aria-hidden>
                    <svg viewBox="0 0 24 24" width="18" height="18">
                      <rect x="6" y="6" width="12" height="12" rx="2" />
                      <path d="M9 3h6M9 21h6" />
                    </svg>
                  </span>
                  <span className="liste-corps">
                    <strong>{c.identifiantEtiquetteScanne ?? 'Sans code'}</strong>
                    <small>{c.observation}</small>
                  </span>
                  <span className={c.sync === 'pending' ? 'statut attente' : 'statut sync'}>
                    {c.sync === 'pending' ? 'À envoyer' : 'Envoyé'}
                  </span>
                </li>
              ))}
            </ul>
            {constats.length === 0 && <p className="vide">Aucun constat pour l’instant.</p>}
          </>
        )}

        {vue === 'ots' && (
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
                  headers: entetesApi(entiteId),
                })
                  .then(async (r) => {
                    if (!r.ok) throw new Error('Bien introuvable.');
                    const bien = (await r.json()) as { id: string; codeBien: string; libelle: string };
                    setMessage(`${bien.codeBien} — ${bien.libelle}`);
                    window.open(`http://localhost:5173/?vue=gmao&bien=${bien.id}`, '_blank');
                  })
                  .catch((e: unknown) => setMessage(e instanceof Error ? e.message : 'Lecture impossible.'));
              }}
            >
              Ouvrir la fiche
            </button>
            <button type="button" className="lien-plus" onClick={() => setVue('accueil')}>
              Retour à la mission
            </button>
          </>
        )}
      </main>

      <nav className="nav-bas nav-3" aria-label="Navigation principale">
        <button
          type="button"
          className={vue === 'accueil' || vue === 'ots' ? 'actif' : ''}
          onClick={() => setVue('accueil')}
          aria-label="Mission"
        >
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M3 10.5 12 3l9 7.5" />
            <path d="M5.5 9.5V21h13V9.5" />
          </svg>
          <span className="sr-only">Mission</span>
        </button>
        <button
          type="button"
          className={vue === 'scan' ? 'actif' : ''}
          onClick={() => setVue('scan')}
          aria-label="Scanner"
        >
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3" />
            <path d="M7 12h10" />
          </svg>
          <span className="sr-only">Scanner</span>
        </button>
        <button
          type="button"
          className={vue === 'file' ? 'actif' : ''}
          onClick={() => setVue('file')}
          aria-label={pending > 0 ? `Envois, ${pending} en attente` : 'Envois'}
        >
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M8 6h13M8 12h13M8 18h13" />
            <path d="M3 6h.01M3 12h.01M3 18h.01" />
          </svg>
          {pending > 0 && <span className="nav-badge">{pending > 9 ? '9+' : pending}</span>}
          <span className="sr-only">Envois</span>
        </button>
      </nav>
    </div>
  );
}
