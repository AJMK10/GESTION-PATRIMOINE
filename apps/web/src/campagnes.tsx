import { codeDepuisScan } from './lien-signalement.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ActiviteInventaire } from '@sigp/contracts';

import {
  appeler,
  ErreurApi,
  type Agent,
  type CampagneInventaire,
  type Localisation,
  type PageAgent,
  type PageCampagneInventaire,
  type PageLocalisation,
  type PageZoneInventaire,
  type PropositionZone,
  type TacheAsynchrone,
  type ZoneInventaire,
} from './api.js';
import { BoutonIcone, dateEffetAujourdhui } from './icones.js';
import { Modal } from './modal.js';
import { MiniaturePhoto } from './photos-bien.js';
import { ZonesCampagne } from './zones-campagne.js';
import { ETAT_PAR_DEFAUT, ETATS_PHYSIQUES, classeEtat, libelleEtat } from './etats-physiques.js';
import { Trait } from './trait.js';
import { EVENEMENT_REMONTEE, nomEvenement, useCompteur } from './remontees-direct.js';
import { AlerteFlash } from './flash.js';
import { useActualisation } from './use-actualisation.js';

function datePlusJours(jours: number): string {
  const d = new Date();
  d.setDate(d.getDate() + jours);
  return d.toISOString().slice(0, 10);
}

function prochaineEtapeDemo(c: CampagneInventaire): string {
  switch (c.statut) {
    case 'PREPARATION':
      return 'À démarrer';
    case 'OUVERTE':
    case 'EN_COURS':
      return 'Comptage en cours : scannez les biens';
    case 'COMPTAGE_TERMINE':
      return 'Comptage fini : comparez avec le registre';
    case 'RAPPROCHEMENT':
      return 'Vérifiez les écarts puis clôturez';
    case 'VALIDEE':
      return 'À signer';
    case 'CLOTUREE':
      return 'Terminé';
    default:
      return c.statut;
  }
}

type ResumeRapprochement = {
  code: string;
  libelle: string;
  tacheId?: string;
  statutTache?: string;
  resume: Record<string, number>;
};

type ResumeEcart = {
  code: string;
  libelle: string;
  ecartId: string;
  traites: number;
  restants: number;
  totalAvant: number;
  decision: string;
};

type AccuseScan = {
  lotId: string;
  rejoue: boolean;
  resultats: { elementId: string; type: string; statut: string; message?: string }[];
};

type BienAttendu = {
  bienId: string;
  codeBien: string;
  identifiantEtiquette?: string | null;
  libelle: string;
  statut: string;
  localisationId?: string | null;
};

type SessionScan = {
  campagne: CampagneInventaire;
  zones: ZoneInventaire[];
  zoneId: string;
  codeScanne: string;
  /** État noté pour le prochain bien compté (revient à « Bon » après chaque bien). */
  etat: string;
  envoi: boolean;
  chargementPaquet: boolean;
  biensAttendus: BienAttendu[];
  codesDejaConstates: Set<string>;
  dernier: AccuseScan | null;
  historique: { code: string; statut: string; message: string }[];
};

type Proprietes = {
  entiteId: string;
  peutCreer: boolean;
  peutOuvrir: boolean;
  peutRapprocher?: boolean;
  peutTraiterEcarts?: boolean;
  peutValider?: boolean;
  peutSaisirConstats?: boolean;
  peutValiderZones?: boolean;
  filtresInitiaux?: Record<string, string>;
  onNaviguer?: (vue: string, filtres?: Record<string, string>) => void;
};

/** Campagnes d'inventaire (US-070 → US-079) — suite boucle comptable. */
export function Campagnes({
  entiteId,
  peutCreer,
  peutOuvrir,
  peutRapprocher = false,
  peutTraiterEcarts = false,
  peutValider = false,
  peutSaisirConstats = false,
  peutValiderZones = false,
  filtresInitiaux,
  onNaviguer,
}: Proprietes) {
  const [campagnes, setCampagnes] = useState<CampagneInventaire[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [modalOuvert, setModalOuvert] = useState(false);
  const [avancement, setAvancement] = useState<{
    code: string;
    libelle: string;
    attendus: number;
    constates: number;
    pourcentage: number;
    horsFichier: number;
    totalRecus: number;
    parMethode: {
      telephone: number;
      ordinateur: number;
      agentSigp: number;
      ordinateursSuivis: number;
    } | null;
    parZone: {
      code?: string;
      libelle?: string;
      pourcentage?: number;
      attendus?: number;
      constates?: number;
    }[];
    constats: {
      id: string;
      code: string;
      observation?: string;
      zoneCode?: string;
      lie: boolean;
      horodatage: string;
      photoIds: string[];
      etat: string | null;
      moyen: 'TELEPHONE' | 'ORDINATEUR';
    }[];
  } | null>(null);
  /** Photo prise pendant le comptage, affichée en grand. */
  const [photoAgrandie, setPhotoAgrandie] = useState<{ documentId: string; code: string } | null>(null);
  const [chargementAvancement, setChargementAvancement] = useState(false);
  /** Campagne affichée dans « Où en est le comptage ? », mise à jour en direct tant qu'elle est ouverte. */
  const [campagneSuivie, setCampagneSuivie] = useState<CampagneInventaire | null>(null);
  const [remontees, setRemontees] = useState<{
    liste: ActiviteInventaire['evenements'];
    nouveaux: Set<string>;
  }>({ liste: [], nouveaux: new Set() });
  const [majLe, setMajLe] = useState<Date | null>(null);
  const [rapprochementNotif, setRapprochementNotif] = useState<ResumeRapprochement | null>(null);
  const [ecartNotif, setEcartNotif] = useState<ResumeEcart | null>(null);
  const [sites, setSites] = useState<Localisation[]>([]);
  const [siteId, setSiteId] = useState('TOUS');
  /** Personne qui compte (inventoriste) : chef d'équipe et inventoriste de chaque lieu. */
  const [compteurId, setCompteurId] = useState('');
  /** Étape en cours pendant la préparation automatique (affichée avec un indicateur). */
  const [preparation, setPreparation] = useState<string | null>(null);
  /** Inventaire à clôturer, et ce qu'on fait des biens non trouvés. */
  const [aCloturer, setACloturer] = useState<CampagneInventaire | null>(null);
  const [choixManquants, setChoixManquants] = useState<'GARDER' | 'MANQUANTS'>('GARDER');
  const [agents, setAgents] = useState<Agent[]>([]);
  const [libelle, setLibelle] = useState('');
  const [debut, setDebut] = useState(dateEffetAujourdhui());
  const [fin, setFin] = useState(datePlusJours(14));
  const [campagneZones, setCampagneZones] = useState<CampagneInventaire | null>(null);
  const [scan, setScan] = useState<SessionScan | null>(null);
  const [campagneCibleId, setCampagneCibleId] = useState<string | null>(filtresInitiaux?.campagneId ?? null);

  const charger = useCallback(async () => {
    const page = await appeler<PageCampagneInventaire>('/api/v1/campagnes-inventaire?taille=50', {
      entiteId,
    });
    setCampagnes((page.donnees as CampagneInventaire[] | undefined) ?? []);
  }, [entiteId]);

  useEffect(() => {
    void charger().catch((e: unknown) => {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement impossible.');
    });
    void appeler<PageLocalisation>('/api/v1/referentiels/localisations?taille=200&niveau=SITE&statut=ACTIF', {
      entiteId,
    })
      .then((page) => setSites((page.donnees as Localisation[] | undefined) ?? []))
      .catch(() => undefined);
    void appeler<PageAgent>('/api/v1/referentiels/agents?taille=100&statut=ACTIF', { entiteId })
      .then((page) => {
        const liste = (page.donnees as Agent[] | undefined) ?? [];
        setAgents(liste);
        setCompteurId((id) => id || liste[0]?.id || '');
      })
      .catch(() => undefined);
  }, [charger, entiteId]);

  useActualisation(charger);

  useEffect(() => {
    if (filtresInitiaux?.campagneId) setCampagneCibleId(filtresInitiaux.campagneId);
  }, [filtresInitiaux?.campagneId]);

  useEffect(() => {
    if (!campagneCibleId || campagnes.length === 0) return;
    const cible = campagnes.find((c) => c.id === campagneCibleId || c.code === campagneCibleId);
    if (!cible) return;
    document.getElementById(`campagne-${cible.id}`)?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  }, [campagneCibleId, campagnes]);

  function ouvrirModalCreation() {
    setLibelle(`Inventaire ${new Date().getFullYear()}`);
    setDebut(dateEffetAujourdhui());
    setFin(datePlusJours(14));
    setModalOuvert(true);
  }

  /**
   * Prépare un inventaire sans rien demander : un lieu à compter par site qui a des biens, confié à la
   * personne qui compte, puis ouverture. Le responsable n'a plus de découpage à faire.
   */
  async function preparerEtOuvrir(c: CampagneInventaire, compteur: string) {
    setPreparation('Préparation des lieux à compter…');
    try {
      const propositions = await appeler<PropositionZone[]>(
        `/api/v1/campagnes-inventaire/${c.id}/zones:generer`,
        { entiteId, method: 'POST', corps: { critere: 'SITE' } },
      );
      const utiles = propositions.filter((p) => (p.nombreBiensAttendus ?? 0) > 0);
      if (utiles.length === 0 && (c.nombreZones ?? 0) === 0) {
        setMessage('Aucun bien à compter dans ces sites : ajoutez d’abord des biens.');
        return;
      }
      let n = 0;
      for (const p of utiles) {
        n += 1;
        setPreparation(`Préparation des lieux à compter… ${n}/${utiles.length}`);
        await appeler(`/api/v1/campagnes-inventaire/${c.id}/zones`, {
          entiteId,
          method: 'POST',
          corps: {
            code: p.code,
            libelle: p.libelle,
            localisationIds: p.localisationIds,
            equipe: { chefEquipeAgentId: compteur, inventoristeAgentIds: [compteur] },
          },
        });
      }
      setPreparation('Ouverture de l’inventaire…');
      const maj = await appeler<CampagneInventaire>(`/api/v1/campagnes-inventaire/${c.id}`, { entiteId });
      await ouvrir(maj);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Préparation impossible.');
      await charger();
    } finally {
      setPreparation(null);
    }
  }

  async function creer() {
    setMessage(null);
    const perimetre = siteId === 'TOUS' ? sites.map((x) => x.id) : [siteId];
    if (perimetre.length === 0) {
      setMessage('Aucun site : créez d’abord vos lieux.');
      return;
    }
    if (!compteurId) {
      setMessage('Choisissez la personne qui compte.');
      return;
    }
    const compteur = agents.find((a) => a.id === compteurId);
    const commission = [compteur, ...agents.filter((a) => a.id !== compteurId)]
      .filter(Boolean)
      .slice(0, 2) as Agent[];
    const suffixe = Date.now().toString().slice(-6);
    try {
      const campagne = await appeler<CampagneInventaire>('/api/v1/campagnes-inventaire', {
        entiteId,
        method: 'POST',
        corps: {
          code: `INV-${suffixe}`,
          libelle,
          typeCampagne: 'PARTIEL',
          perimetre: { siteIds: perimetre },
          modeComptage: 'SIMPLE',
          politiqueMouvements: 'AVERTIR',
          dateDebutPrevue: debut,
          dateFinPrevue: fin,
          membresCommission: commission.map((a, i) => ({
            agentId: a.id,
            role: i === 0 ? 'PRESIDENT' : 'MEMBRE',
          })),
        },
      });
      await charger();
      setModalOuvert(false);
      setCampagneCibleId(campagne.id);
      await preparerEtOuvrir(campagne, compteurId);
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Création refusée.');
    }
  }

  async function ouvrir(c: CampagneInventaire) {
    setMessage(null);
    try {
      await appeler<TacheAsynchrone>(`/api/v1/campagnes-inventaire/${c.id}/ouverture`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${c.version}"`,
        corps: {},
      });
      setCampagneCibleId(c.id);
      setPreparation('Ouverture de l’inventaire…');
      // L’ouverture est asynchrone : on attend le passage OUVERTE puis on propose le scan.
      for (let i = 0; i < 8; i += 1) {
        await new Promise((r) => setTimeout(r, 800));
        await charger();
        const page = await appeler<PageCampagneInventaire>('/api/v1/campagnes-inventaire?taille=50', {
          entiteId,
        });
        const liste = (page.donnees as CampagneInventaire[] | undefined) ?? [];
        setCampagnes(liste);
        const maj = liste.find((x) => x.id === c.id);
        if (maj && ['OUVERTE', 'EN_COURS'].includes(maj.statut)) {
          setPreparation(null);
          setMessage(`Inventaire « ${maj.libelle} » prêt : cliquez sur « Scanner » pour compter les biens.`);
          if (peutSaisirConstats) void ouvrirScan(maj);
          return;
        }
      }
      setPreparation(null);
      setMessage('L’inventaire s’ouvre encore : patientez quelques secondes puis cliquez sur « Scanner ».');
    } catch (erreur: unknown) {
      setPreparation(null);
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Ouverture refusée.');
    }
  }

  async function chargerPaquetZone(
    campagneId: string,
    zoneId: string,
  ): Promise<{ biens: BienAttendu[]; codesConstates: Set<string> }> {
    const [paquet, pageConstats] = await Promise.all([
      appeler<{ biensAttendus?: BienAttendu[] }>(
        `/api/v1/zones-inventaire/${zoneId}/paquet-synchronisation`,
        { entiteId },
      ),
      appeler<{
        donnees?: { identifiantEtiquetteScanne?: string | null; bienId?: string | null }[];
      }>(`/api/v1/campagnes-inventaire/${campagneId}/constats?taille=200`, { entiteId }),
    ]);
    const codes = new Set<string>();
    for (const c of pageConstats.donnees ?? []) {
      if (c.identifiantEtiquetteScanne?.trim()) {
        codes.add(c.identifiantEtiquetteScanne.trim().toLowerCase());
      }
      if (c.bienId) codes.add(c.bienId.toLowerCase());
    }
    return { biens: paquet.biensAttendus ?? [], codesConstates: codes };
  }

  async function ouvrirScan(c: CampagneInventaire) {
    setMessage(null);
    try {
      const page = await appeler<PageZoneInventaire>(`/api/v1/campagnes-inventaire/${c.id}/zones`, {
        entiteId,
      });
      const zones = (page.donnees as ZoneInventaire[] | undefined) ?? [];
      if (zones.length === 0) {
        setMessage('Aucune zone : découpez d’abord le terrain avant de scanner.');
        setCampagneZones(c);
        return;
      }
      const zoneId = zones[0]!.id;
      setScan({
        campagne: c,
        zones,
        zoneId,
        codeScanne: '',
        etat: ETAT_PAR_DEFAUT,
        envoi: false,
        chargementPaquet: true,
        biensAttendus: [],
        codesDejaConstates: new Set(),
        dernier: null,
        historique: [],
      });
      const { biens, codesConstates } = await chargerPaquetZone(c.id, zoneId);
      setScan((s) =>
        s
          ? {
              ...s,
              chargementPaquet: false,
              biensAttendus: biens,
              codesDejaConstates: codesConstates,
            }
          : s,
      );
    } catch (erreur: unknown) {
      setScan(null);
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Chargement des zones impossible.');
    }
  }

  async function changerZoneScan(zoneId: string) {
    if (!scan) return;
    setScan((s) =>
      s
        ? {
            ...s,
            zoneId,
            codeScanne: '',
            chargementPaquet: true,
            biensAttendus: [],
          }
        : s,
    );
    try {
      const { biens, codesConstates } = await chargerPaquetZone(scan.campagne.id, zoneId);
      setScan((s) =>
        s
          ? {
              ...s,
              chargementPaquet: false,
              biensAttendus: biens,
              codesDejaConstates: codesConstates,
            }
          : s,
      );
    } catch (erreur: unknown) {
      setScan((s) => (s ? { ...s, chargementPaquet: false } : s));
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Paquet zone indisponible.');
    }
  }

  function bienDejaConstate(b: BienAttendu, codes: Set<string>): boolean {
    const etiq = b.identifiantEtiquette?.trim().toLowerCase();
    if (etiq && codes.has(etiq)) return true;
    if (codes.has(b.bienId.toLowerCase())) return true;
    if (codes.has(b.codeBien.toLowerCase())) return true;
    return false;
  }

  async function envoyerConstat() {
    if (!scan) return;
    // Nouvelle étiquette : le QR est un lien de signalement qui contient le code (paramètre c).
    const code = codeDepuisScan(scan.codeScanne);
    if (!code) {
      setMessage('Saisissez le code lu sur l’étiquette du bien.');
      return;
    }
    const zone = scan.zones.find((z) => z.id === scan.zoneId);
    const bienChoisi = scan.biensAttendus.find(
      (b) =>
        b.identifiantEtiquette?.trim().toLowerCase() === code.toLowerCase() ||
        b.codeBien.toLowerCase() === code.toLowerCase(),
    );
    const localisationId = bienChoisi?.localisationId ?? zone?.localisationIds?.[0] ?? undefined;
    if (!localisationId) {
      setMessage(
        'Impossible de déterminer le local : sélectionnez un bien du fichier ou une zone avec locaux.',
      );
      return;
    }
    const lotId = crypto.randomUUID();
    setScan((s) => (s ? { ...s, envoi: true } : s));
    setMessage(null);
    try {
      const accuse = await appeler<AccuseScan>(
        `/api/v1/zones-inventaire/${scan.zoneId}/constats:synchroniser`,
        {
          entiteId,
          method: 'POST',
          cleIdempotence: lotId,
          corps: {
            lotId,
            terminalId: 'SIGP-WEB',
            numeroComptage: 1,
            constats: [
              {
                id: crypto.randomUUID(),
                zoneId: scan.zoneId,
                localisationId,
                numeroComptage: 1,
                horodatage: new Date().toISOString(),
                identifiantEtiquetteScanne: code,
                etatPhysique: scan.etat,
                ...(bienChoisi ? { bienId: bienChoisi.bienId } : {}),
              },
            ],
          },
        },
      );
      const premier = accuse.resultats.find((r) => r.type === 'CONSTAT') ?? accuse.resultats[0];
      const ligne = {
        code,
        statut: premier?.statut ?? 'ACCEPTE',
        message: premier?.message ?? (accuse.rejoue ? 'Déjà reçu' : 'Constat accepté'),
      };
      const page = await appeler<PageZoneInventaire>(
        `/api/v1/campagnes-inventaire/${scan.campagne.id}/zones`,
        { entiteId },
      );
      const zones = (page.donnees as ZoneInventaire[] | undefined) ?? scan.zones;
      const { biens, codesConstates } = await chargerPaquetZone(scan.campagne.id, scan.zoneId);
      setScan((s) =>
        s
          ? {
              ...s,
              envoi: false,
              codeScanne: '',
              etat: ETAT_PAR_DEFAUT,
              dernier: accuse,
              zones,
              biensAttendus: biens,
              codesDejaConstates: codesConstates,
              historique: [ligne, ...s.historique].slice(0, 40),
            }
          : s,
      );
      await charger();
    } catch (erreur: unknown) {
      setScan((s) => (s ? { ...s, envoi: false } : s));
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Synchronisation refusée.');
    }
  }

  async function validerZoneScan() {
    if (!scan || !peutValiderZones) return;
    const zone = scan.zones.find((z) => z.id === scan.zoneId);
    if (!zone) return;
    setMessage(null);
    try {
      await appeler(`/api/v1/zones-inventaire/${zone.id}/validation`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${zone.version}"`,
        corps: {},
      });
      const page = await appeler<PageZoneInventaire>(
        `/api/v1/campagnes-inventaire/${scan.campagne.id}/zones`,
        { entiteId },
      );
      const zones = (page.donnees as ZoneInventaire[] | undefined) ?? [];
      setScan((s) => (s ? { ...s, zones } : s));
      await charger();
      const suivante = zones.find((z) => z.statut !== 'VALIDEE' && z.statut !== 'RETIREE');
      if (suivante) {
        setMessage(`« ${zone.libelle} » terminé. Lieu suivant : « ${suivante.libelle} ».`);
        await changerZoneScan(suivante.id);
      } else {
        setScan(null);
        setMessage('Tous les lieux sont comptés. Il reste à comparer avec le registre puis à clôturer.');
      }
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Validation de zone refusée.');
    }
  }

  async function rapprocher(c: CampagneInventaire) {
    setMessage(null);
    if (c.statut !== 'COMPTAGE_TERMINE' && c.statut !== 'RAPPROCHEMENT') {
      setMessage(
        `Rapprochement impossible : inventaire non terminé (statut ${c.statut}). Validez d’abord toutes les zones, puis lancez le rapprochement manuellement.`,
      );
      return;
    }
    try {
      const tache = await appeler<TacheAsynchrone>(`/api/v1/campagnes-inventaire/${c.id}/rapprochement`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${c.version}"`,
        corps: {},
      });
      const resultat = (tache.resultat ?? {}) as { resume?: Record<string, number> };
      let resume = resultat.resume ?? {};
      if (Object.keys(resume).length === 0) {
        try {
          const page = await appeler<{
            donnees?: { resultat: string }[];
          }>(`/api/v1/campagnes-inventaire/${c.id}/resultats?taille=200`, { entiteId });
          resume = {};
          for (const ligne of page.donnees ?? []) {
            resume[ligne.resultat] = (resume[ligne.resultat] ?? 0) + 1;
          }
        } catch {
          /* résumé optionnel */
        }
      }
      await charger();
      setRapprochementNotif({
        code: c.code,
        libelle: c.libelle,
        tacheId: tache.id,
        statutTache: tache.statut,
        resume,
      });
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Rapprochement refusé.');
    }
  }

  function libelleResultat(code: string): string {
    const map: Record<string, string> = {
      CONFORME: 'Conformes',
      MANQUANT: 'Manquants',
      DEPLACE: 'Déplacés',
      EXCEDENTAIRE: 'Excédentaires',
      CHANGEMENT_ETAT: 'Changement d’état',
      DOUBLON_ETIQUETTE: 'Doublons étiquette',
    };
    return map[code] ?? code;
  }

  function classeResultat(code: string): string {
    if (code === 'CONFORME') return 'badge-ok';
    if (code === 'MANQUANT' || code === 'DOUBLON_ETIQUETTE') return 'badge-danger';
    if (code === 'DEPLACE' || code === 'CHANGEMENT_ETAT') return 'badge-warn';
    return 'badge-info';
  }

  async function voirAvancement(c: CampagneInventaire) {
    setMessage(null);
    setCampagneSuivie(c);
    setRemontees({ liste: [], nouveaux: new Set() });
    setChargementAvancement(true);
    await chargerAvancement(c, false);
  }

  /** Lit l'avancement ; « silencieux » : mise à jour en direct, sans écran de chargement. */
  async function chargerAvancement(c: CampagneInventaire, silencieux: boolean) {
    if (!silencieux)
      setAvancement({
        code: c.code,
        libelle: c.libelle,
        attendus: 0,
        constates: 0,
        pourcentage: 0,
        horsFichier: 0,
        totalRecus: 0,
        parMethode: null,
        parZone: [],
        constats: [],
      });
    try {
      const [a, pageConstats, activite] = await Promise.all([
        appeler<{
          attendus: number;
          constates: number;
          pourcentage?: number;
          horsFichier?: number;
          totalRecus?: number;
          parMethode?: {
            telephone: number;
            ordinateur: number;
            agentSigp: number;
            ordinateursSuivis: number;
          };
          parZone: {
            code?: string;
            libelle?: string;
            pourcentage?: number;
            attendus?: number;
            constates?: number;
          }[];
        }>(`/api/v1/campagnes-inventaire/${c.id}/avancement`, { entiteId }),
        appeler<{
          donnees?: {
            id: string;
            identifiantEtiquetteScanne?: string | null;
            observation?: string;
            zoneCode?: string;
            bienId?: string | null;
            horodatage: string;
            photoIds?: string[];
            etatPhysique?: string;
            moyen?: 'TELEPHONE' | 'ORDINATEUR';
          }[];
          total?: number;
        }>(`/api/v1/campagnes-inventaire/${c.id}/constats?taille=100`, { entiteId }),
        appeler<ActiviteInventaire>(`/api/v1/campagnes-inventaire/activite?campagneId=${c.id}`, {
          entiteId,
        }).catch(() => null),
      ]);
      if (activite) {
        setRemontees((avant) => {
          const connus = new Set(avant.liste.map((e) => e.id));
          return {
            liste: activite.evenements.slice(0, 8),
            nouveaux: silencieux
              ? new Set(activite.evenements.filter((e) => !connus.has(e.id)).map((e) => e.id))
              : new Set(),
          };
        });
      }
      setMajLe(new Date());
      setAvancement({
        code: c.code,
        libelle: c.libelle,
        attendus: a.attendus,
        constates: a.constates,
        pourcentage: a.pourcentage ?? 0,
        horsFichier: a.horsFichier ?? 0,
        totalRecus: a.totalRecus ?? pageConstats.total ?? 0,
        parMethode: a.parMethode ?? null,
        parZone: a.parZone ?? [],
        constats: (pageConstats.donnees ?? []).map((x) => ({
          id: x.id,
          code: x.identifiantEtiquetteScanne ?? x.bienId ?? '—',
          observation: x.observation,
          zoneCode: x.zoneCode,
          lie: Boolean(x.bienId),
          horodatage: x.horodatage,
          photoIds: x.photoIds ?? [],
          etat: x.etatPhysique ?? null,
          moyen: x.moyen ?? 'TELEPHONE',
        })),
      });
    } catch (erreur: unknown) {
      if (silencieux) return; // réseau coupé : nouvel essai au tour suivant
      setAvancement(null);
      setCampagneSuivie(null);
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Avancement indisponible.');
    } finally {
      if (!silencieux) setChargementAvancement(false);
    }
  }

  const suiviEnDirect = campagneSuivie != null && STATUTS_EN_DIRECT.has(campagneSuivie.statut);
  // En direct : la fenêtre se met à jour toutes les 5 secondes, et aussitôt qu'un équipement remonte.
  const rafraichirAvancement = useRef<() => void>(() => {});
  rafraichirAvancement.current = () => {
    if (campagneSuivie && document.visibilityState === 'visible')
      void chargerAvancement(campagneSuivie, true);
  };
  useEffect(() => {
    if (!suiviEnDirect) return;
    const minuterie = window.setInterval(() => rafraichirAvancement.current(), 5000);
    const aussitot = () => rafraichirAvancement.current();
    window.addEventListener(EVENEMENT_REMONTEE, aussitot);
    return () => {
      window.clearInterval(minuterie);
      window.removeEventListener(EVENEMENT_REMONTEE, aussitot);
    };
  }, [suiviEnDirect, campagneSuivie?.id]);

  /**
   * Clôturer en un clic : ferme les lieux encore ouverts, compare avec le registre, décide les écarts
   * (biens non trouvés gardés ou déclarés manquants, biens déplacés mis à leur nouveau lieu, codes
   * inconnus écartés), puis clôture. Il ne reste ensuite que la signature du PV, s'il y en a une.
   */
  async function terminer(c: CampagneInventaire, choix: 'GARDER' | 'MANQUANTS') {
    setACloturer(null);
    setMessage(null);
    const relire = () => appeler<CampagneInventaire>(`/api/v1/campagnes-inventaire/${c.id}`, { entiteId });
    type Ecart = { id: string; version: number; resultatRapprochement?: string };
    const decider = async (ids: string[], type: string, motif: string) => {
      const refuses: string[] = [];
      for (let i = 0; i < ids.length; i += 100) {
        const r = await appeler<{ resultats?: { id: string; statut: string }[] }>(
          '/api/v1/ecarts-inventaire/decisions',
          {
            entiteId,
            method: 'POST',
            corps: { ecartIds: ids.slice(i, i + 100), decision: { type, motif }, confirmation: true },
          },
        );
        for (const x of r.resultats ?? []) if (x.statut !== 'OK') refuses.push(x.id);
      }
      return refuses;
    };
    try {
      let camp = c;
      if (camp.statut === 'OUVERTE' || camp.statut === 'EN_COURS') {
        setPreparation('Fermeture des lieux comptés…');
        const page = await appeler<PageZoneInventaire>(`/api/v1/campagnes-inventaire/${c.id}/zones`, {
          entiteId,
        });
        const ouvertes = ((page.donnees as ZoneInventaire[] | undefined) ?? []).filter(
          (z) => z.statut !== 'VALIDEE' && z.statut !== 'RETIREE',
        );
        const jamaisComptes = ouvertes.filter((z) => z.statut === 'A_COMPTER');
        if (jamaisComptes.length > 0) {
          setMessage(
            `Aucun bien n’a encore été compté dans : ${jamaisComptes.map((z) => `« ${z.libelle} »`).join(', ')}. Scannez au moins un bien dans chaque lieu avant de clôturer.`,
          );
          return;
        }
        for (const z of ouvertes) {
          await appeler(`/api/v1/zones-inventaire/${z.id}/validation`, {
            entiteId,
            method: 'POST',
            ifMatch: `"${z.version}"`,
            corps: {},
          });
        }
        camp = await relire();
      }
      if (camp.statut === 'COMPTAGE_TERMINE') {
        setPreparation('Comparaison avec le registre…');
        await appeler<TacheAsynchrone>(`/api/v1/campagnes-inventaire/${c.id}/rapprochement`, {
          entiteId,
          method: 'POST',
          ifMatch: `"${camp.version}"`,
          corps: {},
        });
        camp = await relire();
      }
      if (camp.statut === 'RAPPROCHEMENT') {
        setPreparation('Traitement des écarts…');
        const ecarts: Ecart[] = [];
        for (let numero = 1; numero <= 100; numero++) {
          const page = await appeler<{ donnees?: Ecart[]; total?: number }>(
            `/api/v1/campagnes-inventaire/${c.id}/ecarts?taille=200&page=${numero}&statut=A_TRAITER`,
            { entiteId },
          );
          ecarts.push(...(page.donnees ?? []));
          if ((page.donnees ?? []).length < 200) break;
        }
        const ids = (types: string[]) =>
          ecarts.filter((e) => types.includes(e.resultatRapprochement ?? '')).map((e) => e.id);
        const manquants = ids(['MANQUANT']);
        const deplaces = ids(['DEPLACE']);
        const autres = ecarts
          .filter((e) => !['MANQUANT', 'DEPLACE'].includes(e.resultatRapprochement ?? ''))
          .map((e) => e.id);
        // Décisions qui passent par un lot de régularisation (elles changent les biens).
        const enLot: string[] = [];
        let aJustifier = [...autres];
        if (choix === 'MANQUANTS' && manquants.length > 0) {
          setPreparation(`Déclaration de ${manquants.length} bien(s) manquant(s)…`);
          const refuses = await decider(manquants, 'DECLARER_MANQUANT', 'Non trouvé à l’inventaire');
          enLot.push(...manquants.filter((id) => !refuses.includes(id)));
          aJustifier.push(...refuses);
        } else {
          aJustifier.push(...manquants);
        }
        if (deplaces.length > 0) {
          setPreparation(`Mise à jour du lieu de ${deplaces.length} bien(s) déplacé(s)…`);
          const refuses = await decider(
            deplaces,
            'REGULARISER_LOCALISATION',
            'Trouvé ailleurs à l’inventaire',
          );
          enLot.push(...deplaces.filter((id) => !refuses.includes(id)));
          aJustifier.push(...refuses);
        }
        aJustifier = [...new Set(aJustifier)];
        if (aJustifier.length > 0) {
          setPreparation(`Enregistrement de ${aJustifier.length} écart(s)…`);
          await decider(
            aJustifier,
            'JUSTIFIER_SANS_REGULARISATION',
            'Constaté à l’inventaire, sans changement',
          );
        }
        if (enLot.length > 0) {
          setPreparation('Application des décisions aux biens…');
          const lot = await appeler<{ id: string; version: number }>(
            `/api/v1/campagnes-inventaire/${c.id}/lots-regularisation`,
            { entiteId, method: 'POST', corps: { ecartIds: enLot } },
          );
          const soumis = await appeler<{ id: string; version: number }>(
            `/api/v1/lots-regularisation/${lot.id}/soumission`,
            { entiteId, method: 'POST', ifMatch: `"${lot.version}"`, corps: {} },
          );
          try {
            await appeler(`/api/v1/lots-regularisation/${lot.id}/approbation`, {
              entiteId,
              method: 'POST',
              ifMatch: `"${soumis.version}"`,
              corps: {},
            });
          } catch (erreur: unknown) {
            setMessage(
              `Les décisions sont prêtes, mais ${erreur instanceof ErreurApi ? erreur.message.replace(/\.$/, '') : 'leur approbation a échoué'}. Un autre administrateur doit les approuver (bouton « crayon »), puis cliquez de nouveau sur « Clôturer ».`,
            );
            return;
          }
        }
        camp = await relire();
        setPreparation('Clôture de l’inventaire…');
        await appeler(`/api/v1/campagnes-inventaire/${c.id}/validation`, {
          entiteId,
          method: 'POST',
          ifMatch: `"${camp.version}"`,
          corps: {},
        });
        camp = await relire();
      }
      let bilan = '';
      try {
        const a = await appeler<{ attendus: number; constates: number }>(
          `/api/v1/campagnes-inventaire/${c.id}/avancement`,
          { entiteId },
        );
        const nonTrouves = Math.max(0, a.attendus - a.constates);
        bilan = ` ${a.constates} bien(s) trouvé(s) sur ${a.attendus}${
          nonTrouves > 0
            ? choix === 'MANQUANTS'
              ? `, ${nonTrouves} déclaré(s) manquant(s).`
              : `, ${nonTrouves} non trouvé(s), gardé(s) au registre.`
            : '.'
        }`;
      } catch {
        /* bilan facultatif */
      }
      setMessage(
        camp.statut === 'CLOTUREE'
          ? `✓ Inventaire « ${c.libelle} » clôturé.${bilan}`
          : `✓ Inventaire « ${c.libelle} » clôturé.${bilan} Il reste à signer le procès-verbal : cliquez sur « Signer ».`,
      );
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Clôture impossible.');
    } finally {
      setPreparation(null);
      await charger();
    }
  }

  async function signerCommission(c: CampagneInventaire) {
    setMessage(null);
    try {
      const maj = await appeler<CampagneInventaire>(
        `/api/v1/campagnes-inventaire/${c.id}/commission/signatures`,
        { entiteId, method: 'POST', corps: {} },
      );
      await charger();
      setMessage(
        maj.statut === 'CLOTUREE'
          ? `Campagne ${c.code} clôturée (dernière signature).`
          : `Signature enregistrée — statut ${maj.statut}.`,
      );
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Signature refusée.');
    }
  }

  function badgeStatut(statut: string): string {
    switch (statut) {
      case 'CLOTUREE':
        return 'badge-ok';
      case 'PREPARATION':
        return 'badge-violet';
      case 'OUVERTE':
      case 'EN_COURS':
        return 'badge-info';
      case 'COMPTAGE_TERMINE':
      case 'RAPPROCHEMENT':
        return 'badge-warn';
      default:
        return '';
    }
  }

  function libelleStatut(statut: string): string {
    const map: Record<string, string> = {
      PREPARATION: 'Préparation',
      OUVERTE: 'Ouverte',
      EN_COURS: 'En cours',
      COMPTAGE_TERMINE: 'Comptage terminé',
      RAPPROCHEMENT: 'Rapprochement',
      VALIDEE: 'Validée',
      CLOTUREE: 'Clôturée',
    };
    return map[statut] ?? statut;
  }

  async function justifierEcarts(c: CampagneInventaire) {
    setMessage(null);
    try {
      const page = await appeler<{
        donnees?: { id: string; version: number; statut: string; typeEcart?: string }[];
      }>(`/api/v1/campagnes-inventaire/${c.id}/ecarts?taille=50&statut=A_TRAITER`, { entiteId });
      const ecarts = page.donnees ?? [];
      if (ecarts.length === 0) {
        setEcartNotif({
          code: c.code,
          libelle: c.libelle,
          ecartId: '',
          traites: 0,
          restants: 0,
          totalAvant: 0,
          decision: 'AUCUN',
        });
        return;
      }
      const premier = ecarts[0]!;
      await appeler(`/api/v1/ecarts-inventaire/${premier.id}/decision`, {
        entiteId,
        method: 'POST',
        ifMatch: `"${premier.version}"`,
        corps: { type: 'JUSTIFIER_SANS_REGULARISATION', motif: 'Écart justifié depuis l’écran campagnes' },
      });
      setEcartNotif({
        code: c.code,
        libelle: c.libelle,
        ecartId: premier.id,
        traites: 1,
        restants: Math.max(0, ecarts.length - 1),
        totalAvant: ecarts.length,
        decision: 'JUSTIFIER_SANS_REGULARISATION',
      });
    } catch (erreur: unknown) {
      setMessage(erreur instanceof ErreurApi ? erreur.message : 'Décision refusée.');
    }
  }

  /** Un seul gros bouton par inventaire : la prochaine chose à faire, en clair. */
  function actionPrincipale(c: CampagneInventaire) {
    const bouton = (libelle: string, onClick: () => void, secondaire = false) => (
      <button
        type="button"
        className={secondaire ? 'bouton bouton-secondaire' : 'bouton bouton-primaire'}
        disabled={!!preparation}
        onClick={onClick}
      >
        {libelle}
      </button>
    );
    switch (c.statut) {
      case 'PREPARATION':
        if (!peutOuvrir && !peutCreer) return null;
        return (c.nombreZones ?? 0) > 0
          ? bouton('Démarrer', () => void ouvrir(c))
          : bouton('Démarrer', () => void preparerEtOuvrir(c, compteurId || agents[0]?.id || ''));
      case 'OUVERTE':
      case 'EN_COURS':
        return peutSaisirConstats ? bouton('Scanner', () => void ouvrirScan(c)) : null;
      case 'COMPTAGE_TERMINE':
        return peutRapprocher ? bouton('Comparer avec le registre', () => void rapprocher(c)) : null;
      case 'RAPPROCHEMENT':
        return peutValider ? bouton('Clôturer', () => setACloturer(c)) : null;
      case 'VALIDEE':
        return peutValider ? bouton('Signer', () => void signerCommission(c)) : null;
      case 'CLOTUREE':
        return onNaviguer
          ? bouton('Voir les écarts', () => onNaviguer('rapports', { code: 'E09' }), true)
          : null;
      default:
        return null;
    }
  }

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Inventaire</h1>
            <p>1. Créez l’inventaire · 2. Scannez les biens · 3. Comparez avec le registre et clôturez.</p>
          </div>
          {peutCreer ? (
            <BoutonIcone
              action="ajouter"
              avecLibelle
              libelle="Nouvel inventaire"
              data-visite="inventaire-nouveau"
              onClick={ouvrirModalCreation}
            />
          ) : (
            <p className="etat" style={{ margin: 0, maxWidth: '16rem', textAlign: 'right' }}>
              Les inventaires qui vous sont confiés sont ci-dessous : cliquez sur « Scanner ».
            </p>
          )}
        </div>
        <div className="ak-card-body" data-visite="inventaire-liste">
          <AlerteFlash message={message} />
          {preparation && (
            <div className="inventaire-preparation" role="status">
              <span className="spinner" aria-hidden /> {preparation}
            </div>
          )}
          {campagnes.length === 0 ? (
            <div className="empty-state">
              <strong>Aucun inventaire en cours</strong>
              <span>Créez un inventaire, puis scannez les biens bureau par bureau.</span>
              {peutCreer && (
                <BoutonIcone
                  action="ajouter"
                  avecLibelle
                  libelle="Créer un inventaire"
                  onClick={ouvrirModalCreation}
                />
              )}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="tableau tableau-hover org-table">
                <thead>
                  <tr>
                    <th>Inventaire</th>
                    <th>État</th>
                    <th>À faire</th>
                    <th>Du</th>
                    <th>Au</th>
                    <th className="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {campagnes.map((c) => (
                    <tr
                      key={c.id}
                      id={`campagne-${c.id}`}
                      className={
                        campagneCibleId === c.id || campagneCibleId === c.code ? 'selectionnee' : undefined
                      }
                      onClick={() => setCampagneCibleId(c.id)}
                    >
                      <td>
                        <strong className="org-libelle">{c.libelle}</strong>
                      </td>
                      <td>
                        <span className={`badge ${badgeStatut(c.statut)}`}>{libelleStatut(c.statut)}</span>
                      </td>
                      <td>
                        <span className="etat">{prochaineEtapeDemo(c)}</span>
                      </td>
                      <td>
                        {c.dateDebutPrevue ? new Date(c.dateDebutPrevue).toLocaleDateString('fr-FR') : '—'}
                      </td>
                      <td>{c.dateFinPrevue ? new Date(c.dateFinPrevue).toLocaleDateString('fr-FR') : '—'}</td>
                      <td className="col-actions" onClick={(e) => e.stopPropagation()}>
                        <div className="org-actions" role="group" aria-label={`Actions ${c.code}`}>
                          {actionPrincipale(c)}
                          {peutValider &&
                            peutRapprocher &&
                            peutValiderZones &&
                            ['OUVERTE', 'EN_COURS', 'COMPTAGE_TERMINE'].includes(c.statut) && (
                              <button
                                type="button"
                                className="bouton bouton-secondaire"
                                disabled={!!preparation}
                                title="Arrêter le comptage, comparer avec le registre et clôturer"
                                onClick={() => setACloturer(c)}
                              >
                                Clôturer
                              </button>
                            )}
                          {['OUVERTE', 'EN_COURS', 'COMPTAGE_TERMINE', 'RAPPROCHEMENT'].includes(
                            c.statut,
                          ) && (
                            <BoutonIcone
                              action="voir"
                              title="Où en est le comptage ?"
                              onClick={() => void voirAvancement(c)}
                            />
                          )}
                          {peutTraiterEcarts && c.statut === 'RAPPROCHEMENT' && (
                            <BoutonIcone
                              action="modifier"
                              title="Expliquer un écart (bien manquant ou en trop)"
                              onClick={() => void justifierEcarts(c)}
                            />
                          )}
                          {peutCreer && c.statut === 'PREPARATION' && (
                            <BoutonIcone
                              action="modifier"
                              title="Réglage avancé : découper soi-même les lieux à compter"
                              onClick={() => setCampagneZones(c)}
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
        ouvert={aCloturer != null}
        onFermer={() => setACloturer(null)}
        titre="Clôturer l’inventaire"
        sousTitre={aCloturer?.libelle}
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            if (aCloturer) void terminer(aCloturer, choixManquants);
          }}
        >
          <p>
            Le comptage s’arrête maintenant. SIGP compare avec le registre et clôture l’inventaire. Les biens
            trouvés à un autre endroit prennent leur nouveau lieu.
          </p>
          <fieldset className="choix-cloture">
            <legend>Que faire des biens qui n’ont pas été trouvés ?</legend>
            <label>
              <input
                type="radio"
                name="manquants"
                checked={choixManquants === 'GARDER'}
                onChange={() => setChoixManquants('GARDER')}
              />{' '}
              <strong>Les garder dans le registre</strong> — on les cherchera plus tard
            </label>
            <label>
              <input
                type="radio"
                name="manquants"
                checked={choixManquants === 'MANQUANTS'}
                onChange={() => setChoixManquants('MANQUANTS')}
              />{' '}
              <strong>Les déclarer manquants</strong> — ils passent à l’état « Manquant »
            </label>
          </fieldset>
          <button type="submit" className="bouton" disabled={!!preparation}>
            Clôturer l’inventaire
          </button>
        </form>
      </Modal>

      <Modal
        ouvert={modalOuvert}
        onFermer={() => setModalOuvert(false)}
        titre="Nouvel inventaire"
        sousTitre="Tout se prépare tout seul : il ne restera qu’à scanner les biens."
      >
        <form
          className="formulaire"
          onSubmit={(e) => {
            e.preventDefault();
            void creer();
          }}
        >
          <label data-visite="inventaire-nom">
            Nom de l’inventaire
            <input value={libelle} onChange={(e) => setLibelle(e.target.value)} required />
          </label>
          <label data-visite="inventaire-ou">
            Où compter ?
            <select value={siteId} onChange={(e) => setSiteId(e.target.value)} required>
              <option value="TOUS">Tous les sites{sites.length ? ` (${sites.length})` : ''}</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  Seulement : {s.libelle}
                </option>
              ))}
            </select>
          </label>
          <label data-visite="inventaire-qui">
            Qui compte ?
            <select value={compteurId} onChange={(e) => setCompteurId(e.target.value)} required>
              {agents.length === 0 && <option value="">Aucune personne</option>}
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {[a.prenoms, a.nom].filter(Boolean).join(' ') || a.matricule}
                </option>
              ))}
            </select>
          </label>
          <details className="inventaire-avance">
            <summary>Dates (facultatif)</summary>
            <label>
              Début
              <input type="date" value={debut} onChange={(e) => setDebut(e.target.value)} required />
            </label>
            <label>
              Fin
              <input type="date" value={fin} onChange={(e) => setFin(e.target.value)} required />
            </label>
          </details>
          <button
            type="submit"
            className="bouton"
            data-visite="inventaire-creer"
            disabled={sites.length === 0 || !compteurId || !!preparation}
          >
            Créer et démarrer l’inventaire
          </button>
        </form>
      </Modal>

      <Modal
        ouvert={campagneZones != null}
        onFermer={() => setCampagneZones(null)}
        titre="Découpage en zones"
        sousTitre={campagneZones ? `${campagneZones.code} — ${campagneZones.libelle}` : undefined}
        largeur="lg"
      >
        {campagneZones && (
          <ZonesCampagne
            entiteId={entiteId}
            campagne={campagneZones}
            peutCreer={peutCreer}
            onFermer={() => setCampagneZones(null)}
            onChange={() => {
              void charger();
              void appeler<CampagneInventaire>(`/api/v1/campagnes-inventaire/${campagneZones.id}`, {
                entiteId,
              })
                .then((c) => setCampagneZones(c))
                .catch(() => undefined);
            }}
          />
        )}
      </Modal>

      <Modal
        ouvert={ecartNotif != null}
        onFermer={() => setEcartNotif(null)}
        titre={ecartNotif?.decision === 'AUCUN' ? 'Aucun écart à traiter' : 'Écart justifié'}
        sousTitre={ecartNotif ? `${ecartNotif.code} — ${ecartNotif.libelle}` : undefined}
      >
        {ecartNotif && (
          <div className="avancement-panel">
            {ecartNotif.decision === 'AUCUN' ? (
              <div className="notif-info">
                <strong>File d’écarts vide</strong>
                <span>Tous les écarts de cette campagne sont déjà traités ou absents.</span>
              </div>
            ) : (
              <>
                <div className="notif-succes">
                  <strong>Décision enregistrée</strong>
                  <span>
                    Écart <code>{ecartNotif.ecartId.slice(0, 8)}…</code> justifié sans régularisation.
                  </span>
                </div>
                <ul className="indicateurs avancement-kpis">
                  <li>
                    <span>Traité(s)</span>
                    <strong>{ecartNotif.traites}</strong>
                  </li>
                  <li>
                    <span>Restant(s)</span>
                    <strong>{ecartNotif.restants}</strong>
                  </li>
                  <li>
                    <span>Total avant</span>
                    <strong>{ecartNotif.totalAvant}</strong>
                  </li>
                </ul>
                {ecartNotif.restants > 0 && (
                  <p className="etat">
                    Cliquez à nouveau sur « Justifier un écart » pour traiter le suivant.
                  </p>
                )}
              </>
            )}
            <button type="button" className="bouton" onClick={() => setEcartNotif(null)}>
              Fermer
            </button>
          </div>
        )}
      </Modal>

      <Modal
        ouvert={rapprochementNotif != null}
        onFermer={() => setRapprochementNotif(null)}
        titre="Rapprochement terminé"
        sousTitre={
          rapprochementNotif ? `${rapprochementNotif.code} — ${rapprochementNotif.libelle}` : undefined
        }
      >
        {rapprochementNotif && (
          <div className="avancement-panel">
            <div className="notif-succes">
              <strong>Rapprochement lancé avec succès</strong>
              <span>
                La campagne est passée en statut <em>Rapprochement</em>
                {rapprochementNotif.statutTache ? ` · tâche ${rapprochementNotif.statutTache}` : ''}.
              </span>
            </div>

            {Object.keys(rapprochementNotif.resume).length === 0 ? (
              <p className="etat">Aucun résultat détaillé pour le moment.</p>
            ) : (
              <ul className="indicateurs avancement-kpis">
                {Object.entries(rapprochementNotif.resume).map(([code, n]) => (
                  <li key={code}>
                    <span className={`badge ${classeResultat(code)}`}>{libelleResultat(code)}</span>
                    <strong>{n}</strong>
                  </li>
                ))}
              </ul>
            )}

            <button type="button" className="bouton" onClick={() => setRapprochementNotif(null)}>
              Fermer
            </button>
          </div>
        )}
      </Modal>

      <Modal
        ouvert={scan != null}
        onFermer={() => setScan(null)}
        titre="Compter les biens"
        sousTitre={scan ? scan.campagne.libelle : undefined}
        largeur="lg"
      >
        {scan && (
          <div className="avancement-panel">
            <p className="aide">
              Scannez l’étiquette de chaque bien avec une douchette (ou tapez son code puis Entrée). Vous
              pouvez aussi cliquer sur un bien de la liste. Changez l’état avant de compter un bien abîmé.
            </p>
            {!scan.chargementPaquet && scan.biensAttendus.length > 0 && (
              <div className="inventaire-progres" aria-label="Progression du lieu">
                <div
                  className="inventaire-progres-barre"
                  style={{
                    width: `${Math.round(
                      (scan.biensAttendus.filter((b) => bienDejaConstate(b, scan.codesDejaConstates)).length /
                        scan.biensAttendus.length) *
                        100,
                    )}%`,
                  }}
                />
                <span>
                  {scan.biensAttendus.filter((b) => bienDejaConstate(b, scan.codesDejaConstates)).length} sur{' '}
                  {scan.biensAttendus.length} biens comptés
                </span>
              </div>
            )}
            <div className="formulaire">
              <label>
                Lieu à compter
                <select value={scan.zoneId} onChange={(e) => void changerZoneScan(e.target.value)}>
                  {scan.zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.libelle}
                      {z.statut === 'VALIDEE' ? ' ✓ terminé' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Code de l’étiquette
                <input
                  value={scan.codeScanne}
                  onChange={(e) => setScan((s) => (s ? { ...s, codeScanne: e.target.value } : s))}
                  placeholder="Code lu sur l’étiquette"
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void envoyerConstat();
                    }
                  }}
                />
              </label>
              <fieldset className="etat-choix">
                <legend>État du bien</legend>
                {ETATS_PHYSIQUES.map((e) => (
                  <button
                    key={e.code}
                    type="button"
                    className={`etat-puce etat-${e.ton}${scan.etat === e.code ? ' actif' : ''}`}
                    aria-pressed={scan.etat === e.code}
                    onClick={() => setScan((s) => (s ? { ...s, etat: e.code } : s))}
                  >
                    {e.libelle}
                  </button>
                ))}
                <span className="aide">Revient à « Bon » après chaque bien.</span>
              </fieldset>
              <div className="actions-ligne" style={{ gap: '0.75rem', marginTop: '0.75rem' }}>
                <button
                  type="button"
                  className="bouton"
                  disabled={scan.envoi || !scan.codeScanne.trim()}
                  onClick={() => void envoyerConstat()}
                >
                  {scan.envoi ? 'Envoi…' : 'Compter ce bien'}
                </button>
                {peutValiderZones && (
                  <button
                    type="button"
                    className="bouton secondaire"
                    disabled={
                      !['EN_COMPTAGE', 'COMPTEE'].includes(
                        scan.zones.find((z) => z.id === scan.zoneId)?.statut ?? '',
                      )
                    }
                    onClick={() => void validerZoneScan()}
                  >
                    J’ai fini ce lieu
                  </button>
                )}
              </div>
            </div>

            {scan.dernier && scan.historique[0] && (
              <div
                className={scan.historique[0].statut === 'REJETE' ? 'notif-info' : 'notif-succes'}
                style={{ marginTop: '0.5rem' }}
              >
                <strong>
                  {scan.historique[0].statut === 'REJETE'
                    ? `Code ${scan.historique[0].code} refusé`
                    : `✓ ${
                        scan.biensAttendus.find(
                          (b) =>
                            b.codeBien.toLowerCase() === scan.historique[0]!.code.toLowerCase() ||
                            b.identifiantEtiquette?.toLowerCase() === scan.historique[0]!.code.toLowerCase(),
                        )?.libelle ?? `Bien ${scan.historique[0].code} noté (pas dans la liste de ce lieu)`
                      }`}
                </strong>
                {scan.historique[0].statut === 'REJETE' && <span>{scan.historique[0].message}</span>}
              </div>
            )}

            <h3 className="avancement-zones-titre">Biens de ce lieu</h3>
            {scan.chargementPaquet ? (
              <p className="etat">
                <span className="spinner" aria-hidden /> Chargement des biens…
              </p>
            ) : scan.biensAttendus.length === 0 ? (
              <p className="etat">Aucun bien attendu dans ce lieu.</p>
            ) : (
              <div className="table-wrap">
                <table className="tableau tableau-hover">
                  <thead>
                    <tr>
                      <th>Bien</th>
                      <th>Code</th>
                      <th>Compté ?</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scan.biensAttendus.map((b) => {
                      const fait = bienDejaConstate(b, scan.codesDejaConstates);
                      const code = b.identifiantEtiquette?.trim() || b.codeBien;
                      return (
                        <tr
                          key={b.bienId}
                          style={{ cursor: fait ? 'default' : 'pointer', opacity: fait ? 0.65 : 1 }}
                          onClick={() => {
                            if (!fait) {
                              setScan((s) => (s ? { ...s, codeScanne: code } : s));
                            }
                          }}
                          title={fait ? 'Déjà constaté' : 'Sélectionner pour constater'}
                        >
                          <td>{b.libelle}</td>
                          <td>
                            <code>{code}</code>
                          </td>
                          <td>
                            <span className={`badge ${fait ? 'badge-ok' : 'badge-warn'}`}>
                              {fait ? 'Oui' : 'À compter'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        ouvert={avancement != null}
        onFermer={() => {
          setAvancement(null);
          setCampagneSuivie(null);
        }}
        titre="Avancement de la campagne"
        sousTitre={avancement ? `${avancement.code} — ${avancement.libelle}` : undefined}
      >
        {chargementAvancement || !avancement ? (
          <p className="etat">Chargement de l’avancement…</p>
        ) : (
          <div className="avancement-panel">
            <div className="avancement-resume">
              {suiviEnDirect && (
                <p className="en-direct">
                  <span className="en-direct-point" aria-hidden /> En direct
                  {majLe && (
                    <small>
                      {' '}
                      · mis à jour à{' '}
                      {majLe.toLocaleTimeString('fr-FR', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </small>
                  )}
                </p>
              )}
              <PourcentageAnime valeur={avancement.pourcentage} />
              <div
                className={`avancement-barre${suiviEnDirect ? ' avancement-direct' : ''}`}
                role="progressbar"
                aria-valuenow={avancement.pourcentage}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <span style={{ width: `${Math.min(100, Math.max(0, avancement.pourcentage))}%` }} />
              </div>
              <p className="etat">
                {avancement.constates} constaté(s) sur {avancement.attendus} attendu(s)
              </p>
            </div>

            <ul className="indicateurs avancement-kpis">
              <li>
                <span>Attendus</span>
                <strong>{avancement.attendus}</strong>
              </li>
              <li>
                <span>Constatés (liés)</span>
                <strong>{avancement.constates}</strong>
              </li>
              <li>
                <span>Hors fichier</span>
                <strong>{avancement.horsFichier}</strong>
              </li>
              <li>
                <span>Reçus total</span>
                <strong>{avancement.totalRecus}</strong>
              </li>
            </ul>
            {suiviEnDirect && (
              <>
                <h3 className="avancement-zones-titre">Dernières remontées</h3>
                {remontees.liste.length === 0 ? (
                  <p className="etat">
                    Rien n’est encore remonté. Les ordinateurs qui ont l’Agent SIGP s’annoncent ici dans les 5
                    minutes, et chaque bien scanné au téléphone dès qu’il est envoyé.
                  </p>
                ) : (
                  <ul className="fil-remontees">
                    {remontees.liste.map((e) => (
                      <li key={e.id} className={remontees.nouveaux.has(e.id) ? 'nouveau' : undefined}>
                        <Trait nom={e.moyen === 'AGENT_SIGP' ? 'monitor' : 'smartphone'} />
                        <span>
                          <strong>{nomEvenement(e)}</strong>
                          <small>
                            {e.moyen === 'AGENT_SIGP'
                              ? 'Agent SIGP'
                              : e.lie
                                ? 'Téléphone'
                                : 'Téléphone · hors fichier'}{' '}
                            ·{' '}
                            {new Date(e.quand).toLocaleTimeString('fr-FR', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </small>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}

            {avancement.parMethode && (
              <>
                <h3 className="avancement-zones-titre">Comment les biens ont été comptés</h3>
                <ul className="facons-compter">
                  <li>
                    <Trait nom="smartphone" />
                    <span>
                      <span className="facon-titre">
                        <strong>{avancement.parMethode.telephone}</strong> avec le téléphone
                      </span>
                      <small>Application SIGP : scan de l’étiquette, même sans réseau</small>
                    </span>
                  </li>
                  <li>
                    <Trait nom="scan-barcode" />
                    <span>
                      <span className="facon-titre">
                        <strong>{avancement.parMethode.ordinateur}</strong> sur ordinateur
                      </span>
                      <small>Bouton « Scanner » : douchette ou code tapé au clavier</small>
                    </span>
                  </li>
                  <li>
                    <Trait nom="monitor" />
                    <span>
                      <span className="facon-titre">
                        <strong>{avancement.parMethode.agentSigp}</strong> par l’Agent SIGP
                      </span>
                      <small>
                        {avancement.parMethode.ordinateursSuivis > 0
                          ? `Ordinateurs allumés reconnus tout seuls (${avancement.parMethode.ordinateursSuivis} suivi${avancement.parMethode.ordinateursSuivis > 1 ? 's' : ''} dans cet inventaire)`
                          : 'Aucun bien de cet inventaire n’est relié à un ordinateur qui a l’Agent SIGP'}
                      </small>
                    </span>
                  </li>
                </ul>
              </>
            )}
            <p className="aide">
              La jauge compte les biens <strong>reconnus</strong>, quelle que soit la façon de compter. Un «
              hors fichier » est soit rattaché automatiquement s’il existe déjà au patrimoine, soit crée une{' '}
              <strong>fiche provisoire</strong> à régulariser après le rapprochement (écart excédentaire).
            </p>

            <h3 className="avancement-zones-titre">Par zone</h3>
            {avancement.parZone.length === 0 ? (
              <p className="etat">Aucune zone renseignée.</p>
            ) : (
              <ul className="avancement-zones">
                {avancement.parZone.map((z, i) => {
                  const pct = z.pourcentage ?? 0;
                  return (
                    <li key={`${z.code ?? 'zone'}-${i}`}>
                      <div className="avancement-zone-head">
                        <strong>{z.code ?? `Zone ${i + 1}`}</strong>
                        <span>
                          {z.constates ?? 0}/{z.attendus ?? 0} · {Math.round(pct)}%
                        </span>
                      </div>
                      {z.libelle && <span className="etat">{z.libelle}</span>}
                      <div className="avancement-barre avancement-barre-sm">
                        <span style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            <h3 className="avancement-zones-titre">Derniers biens scannés</h3>
            {avancement.constats.length === 0 ? (
              <p className="etat">Aucun constat reçu pour cette campagne.</p>
            ) : (
              <div className="table-wrap">
                <table className="tableau">
                  <thead>
                    <tr>
                      <th className="col-miniature">Photo</th>
                      <th>Code scanné</th>
                      <th>Zone</th>
                      <th>Statut</th>
                      <th>État</th>
                      <th>Compté avec</th>
                      <th>Horodatage</th>
                    </tr>
                  </thead>
                  <tbody>
                    {avancement.constats.map((x) => (
                      <tr key={x.id}>
                        <td className="col-miniature">
                          {x.photoIds[0] ? (
                            <button
                              type="button"
                              className="photo-constat-bouton lien-silencieux"
                              title="Agrandir la photo"
                              aria-label={`Agrandir la photo de ${x.code}`}
                              onClick={() => setPhotoAgrandie({ documentId: x.photoIds[0]!, code: x.code })}
                            >
                              <MiniaturePhoto entiteId={entiteId} documentId={x.photoIds[0]} alt="" />
                            </button>
                          ) : (
                            <span className="photo-constat-aucune" title="Pas de photo">
                              —
                            </span>
                          )}
                        </td>
                        <td>
                          <code>{x.code}</code>
                        </td>
                        <td>{x.zoneCode ?? '—'}</td>
                        <td>
                          <span className={x.lie ? 'badge badge-ok' : 'badge badge-warn'}>
                            {x.observation ?? (x.lie ? 'Présent' : 'Hors fichier')}
                          </span>
                        </td>
                        <td>
                          {x.etat ? (
                            <span className={`badge ${classeEtat(x.etat)}`}>{libelleEtat(x.etat)}</span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>{x.moyen === 'ORDINATEUR' ? 'Ordinateur' : 'Téléphone'}</td>
                        <td>{x.horodatage.slice(0, 19).replace('T', ' ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>
      {photoAgrandie && (
        <PhotoAgrandie
          entiteId={entiteId}
          documentId={photoAgrandie.documentId}
          code={photoAgrandie.code}
          onFermer={() => setPhotoAgrandie(null)}
        />
      )}
    </div>
  );
}

/** Photo d'un bien prise pendant le comptage, en grand (fermeture au clic ou avec Échap). */
function PhotoAgrandie({
  entiteId,
  documentId,
  code,
  onFermer,
}: {
  entiteId: string;
  documentId: string;
  code: string;
  onFermer: () => void;
}) {
  useEffect(() => {
    const touche = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onFermer();
    };
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, [onFermer]);
  return (
    <div
      className="photo-agrandie"
      role="dialog"
      aria-modal="true"
      aria-label={`Photo de ${code}`}
      onClick={onFermer}
    >
      <figure onClick={(e) => e.stopPropagation()}>
        <MiniaturePhoto
          entiteId={entiteId}
          documentId={documentId}
          alt={`Photo de ${code} prise pendant le comptage`}
          className="photo-agrandie-image"
        />
        <figcaption>
          <span>
            Photo prise pendant le comptage : <code>{code}</code>
          </span>
          <button type="button" className="bouton bouton-secondaire" onClick={onFermer} autoFocus>
            Fermer
          </button>
        </figcaption>
      </figure>
    </div>
  );
}

/** Campagnes dont l'avancement est suivi en direct. */
const STATUTS_EN_DIRECT = new Set(['OUVERTE', 'EN_COURS']);

/** Pourcentage qui défile jusqu'à sa nouvelle valeur quand des biens remontent. */
function PourcentageAnime({ valeur }: { valeur: number }) {
  const affiche = useCompteur(valeur);
  const [saut, setSaut] = useState(false);
  const avant = useRef(valeur);
  useEffect(() => {
    if (valeur > avant.current) {
      setSaut(true);
      const t = window.setTimeout(() => setSaut(false), 900);
      avant.current = valeur;
      return () => window.clearTimeout(t);
    }
    avant.current = valeur;
  }, [valeur]);
  return <div className={`avancement-pct${saut ? ' avancement-saut' : ''}`}>{Math.round(affiche)}%</div>;
}
