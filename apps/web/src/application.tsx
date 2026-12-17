import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import {
  appeler,
  ErreurApi,
  type Moi,
  type Notification,
  type PageNotification,
  type PageTache,
} from './api.js';
import { actionsAccueil, PageRubrique, type CarteRubrique } from './accueil-simple.js';
import { AffecterBien } from './affecter-bien.js';
import { Agents } from './agents.js';
import { AjouterBien } from './ajouter-bien.js';
import { Avatar } from './avatar.js';
import { libelleProfilCourt } from './profil-badges.js';
import { Biens } from './biens.js';
import { Campagnes } from './campagnes.js';
import { Codification } from './codification.js';
import { Commandes } from './commandes.js';
import { Contrats } from './contrats.js';
import { DeclarationsPerte } from './declarations-perte.js';
import { Declarer } from './declarer.js';
import { DeplacerBien } from './deplacer-bien.js';
import { ReglageValidation } from './reglage-validation.js';
import {
  ecrireModeAvance,
  entreeSimplePourVue,
  estSimpleUtilisateur,
  lireModeAvance,
  type EntreeSimple,
} from './mode-affichage.js';
import { DossiersSortie } from './dossiers-sortie.js';
import { Sorties } from './sorties.js';
import { Circuits } from './circuits.js';
import { PipelineParcours } from './pipeline.js';
import { Ecritures } from './ecritures.js';
import { Reprises } from './reprises.js';
import { Etiquetage } from './etiquetage.js';
import { AxesAnalytiques } from './axes-analytiques.js';
import { Exercices } from './exercices.js';
import { ConsolidationGroupe } from './consolidation-groupe.js';
import { CycleDeVie } from './cycle-de-vie.js';
import { DonneesPersonnelles } from './donnees-personnelles.js';
import { ModelesDocuments } from './modeles-documents.js';
import { SchemaComptable } from './schema-comptable.js';
import { Exploitation } from './exploitation.js';
import { Fournisseurs } from './fournisseurs.js';
import { Gmao } from './gmao.js';
import { Imports } from './imports.js';
import { Listes } from './listes.js';
import { Localisations } from './localisations.js';
import { Nomenclature } from './nomenclature.js';
import { Organisation } from './organisation.js';
import { ImmobilisationsEnCours } from './iec.js';
import { Notifications } from './notifications.js';
import { useFlash } from './flash.js';
import { couleurNotification, libelleCouleurNotif } from './notif-couleurs.js';
import { ciblerNotification } from './navigation-notification.js';
import { OperationsValorisation } from './operations-valorisation.js';
import { PanierMouvements } from './panier.js';
import { Portail } from './portail.js';
import { Rapports } from './rapports.js';
import { Rapprochements } from './rapprochements.js';
import { TraitementsDotation } from './traitements-dotation.js';
import { PiecesEntree } from './pieces-entree.js';
import { Abonnement, type PaiementTermine } from './abonnement.js';
import { CadenasPaiement, type IssuePaiement } from './offre.js';
import { ConsolePlateforme } from './console-plateforme.js';
import { ApplicationMobile } from './application-mobile.js';
import { BandeauAbonnement } from './bandeau-abonnement.js';
import { Profil } from './profil.js';
import { RechercheGlobale, type PageRecherche } from './recherche-globale.js';
import { TableauDeBordPage, type NavigationDashboard } from './tableau-de-bord.js';
import { Taches } from './taches.js';
import { Utilisateurs } from './utilisateurs.js';
import {
  NAV_GROUPES_DEFAUT,
  NAV_GROUPES_PAR_VUE,
  NAV_SCROLL_KEY,
  aDuContenuVisible,
  attributTitleNav,
  basculerGroupeExclusif,
  cheminActifGroupe,
  choisirFlyout,
  clampScroll,
  doitAfficherFlyout,
  formaterBadgeCompteur,
  groupePourVue,
  sectionPourGroupe,
} from './nav-sidebar.js';

type Vue =
  | 'tableau'
  | 'organisation'
  | 'axes-analytiques'
  | 'localisations'
  | 'nomenclature'
  | 'fournisseurs'
  | 'contrats'
  | 'listes'
  | 'agents'
  | 'codification'
  | 'cycle-de-vie'
  | 'imports'
  | 'commandes'
  | 'pieces-entree'
  | 'biens'
  | 'etiquetage'
  | 'panier'
  | 'portail'
  | 'circuits'
  | 'modeles-documents'
  | 'donnees-personnelles'
  | 'pipeline'
  | 'reprises'
  | 'exercices'
  | 'schema-comptable'
  | 'ecritures'
  | 'valorisation'
  | 'rapports'
  | 'rapprochements'
  | 'dotations'
  | 'campagnes'
  | 'dossiers-sortie'
  | 'sorties'
  | 'declarations-perte'
  | 'iec'
  | 'gmao'
  | 'assurances'
  | 'flotte'
  | 'sinistres'
  | 'reservations'
  | 'infractions'
  | 'immeubles'
  | 'occupations'
  | 'loyers'
  | 'contentieux'
  | 'baux'
  | 'mro'
  | 'demandes-equipement'
  | 'prets'
  | 'consolidation'
  | 'connecteurs-bi'
  | 'profil'
  | 'notifications'
  | 'utilisateurs'
  | 'taches'
  | 'abonnement'
  | 'plateforme'
  | 'mobile'
  | 'ajouter-bien'
  | 'affecter-bien'
  | 'deplacer-bien'
  | 'reprendre-bien'
  | 'declarer'
  | 'mouvements'
  | 'parametres';

type Etat =
  | { statut: 'chargement' }
  | { statut: 'non-connecte' }
  | { statut: 'erreur'; message: string; correlationId?: string; code?: string }
  | { statut: 'pret'; moi: Moi; entiteId: string; permissions: string[] };

const TITRES: Record<Vue, string> = {
  tableau: 'Tableau de bord',
  organisation: 'Organisation',
  'axes-analytiques': 'Centres de coût et projets',
  localisations: 'Localisations',
  nomenclature: 'Nomenclature',
  fournisseurs: 'Fournisseurs',
  contrats: 'Contrats',
  listes: 'Listes & taux',
  agents: 'Agents',
  codification: 'Codification',
  'cycle-de-vie': 'Cycle de vie du bien',
  imports: 'Imports',
  commandes: 'Commandes',
  'pieces-entree': 'Réceptions / entrées',
  biens: 'Biens',
  etiquetage: 'Étiquetage',
  panier: 'Panier mouvements',
  portail: 'Mon portail',
  circuits: 'Validations',
  pipeline: 'Cockpit opérations',
  reprises: 'Reprise',
  exercices: 'Exercices',
  'schema-comptable': 'Schéma comptable',
  'modeles-documents': 'Modèles de documents',
  'donnees-personnelles': 'Données personnelles',
  ecritures: 'Écritures',
  valorisation: 'Valorisation',
  rapports: 'États',
  rapprochements: 'Rapprochement',
  dotations: 'Amortissements',
  campagnes: 'Campagnes inventaire',
  'dossiers-sortie': 'Dossiers de sortie',
  sorties: 'Sorties',
  'declarations-perte': 'Perte / vol',
  iec: 'Achats en cours',
  gmao: 'Maintenance',
  assurances: 'Assurances',
  flotte: 'Parc auto',
  sinistres: 'Sinistres',
  reservations: 'Réservations / missions',
  infractions: 'Infractions',
  immeubles: 'Immeubles',
  occupations: 'Occupations',
  loyers: 'Appels de loyer',
  contentieux: 'Contentieux',
  baux: 'Baux',
  mro: 'Pièces MRO',
  'demandes-equipement': 'Demandes équipement',
  prets: 'Prêts',
  consolidation: 'Consolidation de groupe',
  'connecteurs-bi': 'Connecteurs Metabase',
  profil: 'Mon profil',
  notifications: 'Notifications',
  utilisateurs: 'Gestion des utilisateurs',
  taches: 'Mes tâches',
  abonnement: 'Abonnement',
  plateforme: 'Console Burinfort',
  mobile: 'Application mobile',
  'ajouter-bien': 'Ajouter un bien',
  'affecter-bien': 'Affecter un bien',
  'deplacer-bien': 'Déplacer un bien',
  'reprendre-bien': 'Reprendre un bien',
  declarer: 'Signaler une panne ou une perte',
  mouvements: 'Autres opérations',
  parametres: 'Réglages',
};

const SECTION_PAR_VUE: Record<Vue, string> = {
  tableau: 'Accueil',
  taches: 'Accueil',
  notifications: 'Accueil',
  profil: 'Accueil',
  abonnement: 'Compte',
  plateforme: 'Compte',
  mobile: 'Accueil',
  'ajouter-bien': 'Patrimoine',
  'affecter-bien': 'Patrimoine',
  'deplacer-bien': 'Patrimoine',
  'reprendre-bien': 'Patrimoine',
  declarer: 'Patrimoine',
  mouvements: 'Accueil',
  parametres: 'Accueil',
  commandes: 'Patrimoine',
  'pieces-entree': 'Patrimoine',
  biens: 'Patrimoine',
  etiquetage: 'Patrimoine',
  panier: 'Patrimoine',
  portail: 'Patrimoine',
  iec: 'Patrimoine',
  campagnes: 'Patrimoine',
  'dossiers-sortie': 'Patrimoine',
  sorties: 'Patrimoine',
  'declarations-perte': 'Patrimoine',
  exercices: 'Finances',
  'schema-comptable': 'Finances',
  ecritures: 'Finances',
  valorisation: 'Finances',
  rapports: 'Accueil',
  rapprochements: 'Finances',
  dotations: 'Finances',
  gmao: 'Opérations',
  mro: 'Opérations',
  assurances: 'Opérations',
  flotte: 'Opérations',
  sinistres: 'Opérations',
  reservations: 'Opérations',
  infractions: 'Opérations',
  immeubles: 'Opérations',
  occupations: 'Opérations',
  loyers: 'Opérations',
  contentieux: 'Opérations',
  baux: 'Opérations',
  'demandes-equipement': 'Opérations',
  prets: 'Opérations',
  consolidation: 'Opérations',
  organisation: 'Paramétrage',
  'axes-analytiques': 'Paramétrage',
  'modeles-documents': 'Administration',
  'donnees-personnelles': 'Administration',
  localisations: 'Paramétrage',
  nomenclature: 'Paramétrage',
  fournisseurs: 'Paramétrage',
  contrats: 'Paramétrage',
  listes: 'Paramétrage',
  agents: 'Paramétrage',
  codification: 'Paramétrage',
  'cycle-de-vie': 'Paramétrage',
  imports: 'Administration',
  utilisateurs: 'Administration',
  circuits: 'Administration',
  pipeline: 'Administration',
  reprises: 'Administration',
  'connecteurs-bi': 'Administration',
};

const VUES_CONNUES = new Set<string>(Object.keys(TITRES));

const feather = {
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true as const,
};

function lireNavigationDepuisHash(): { vue: Vue; filtres?: Record<string, string> } {
  const brut = window.location.hash.replace(/^#\/?/, '').trim();
  if (!brut) return { vue: 'tableau' };
  const [chemin, query] = brut.split('?');
  const vue = (chemin || 'tableau') as Vue;
  if (!VUES_CONNUES.has(vue)) return { vue: 'tableau' };
  if (!query) return { vue };
  const filtres: Record<string, string> = {};
  new URLSearchParams(query).forEach((valeur, cle) => {
    if (valeur) filtres[cle] = valeur;
  });
  return Object.keys(filtres).length ? { vue, filtres } : { vue };
}

function ecrireHashNavigation(cible: Vue, filtres?: Record<string, string>) {
  const params = new URLSearchParams();
  if (filtres) {
    for (const [cle, valeur] of Object.entries(filtres)) {
      if (valeur) params.set(cle, valeur);
    }
  }
  const query = params.toString();
  const suivant = `#${cible}${query ? `?${query}` : ''}`;
  if (window.location.hash !== suivant) {
    window.location.hash = suivant;
  }
}

export function Application() {
  const { signaler } = useFlash();
  const [etat, setEtat] = useState<Etat>({ statut: 'chargement' });
  const navigationInitiale = lireNavigationDepuisHash();
  const [vue, setVue] = useState<Vue>(navigationInitiale.vue);
  const [filtresVue, setFiltresVue] = useState<Record<string, string> | undefined>(
    navigationInitiale.filtres,
  );
  const [issuePaiement, setIssuePaiement] = useState<IssuePaiement | null>(null);
  const [menuOuvert, setMenuOuvert] = useState(false);
  const [clocheOuverte, setClocheOuverte] = useState(false);
  const [apercuNotifs, setApercuNotifs] = useState<Notification[]>([]);
  const [sidebarReduite, setSidebarReduite] = useState(false);
  const [modeAvance, setModeAvance] = useState(lireModeAvance);
  const [groupesOuverts, setGroupesOuverts] = useState<Record<string, boolean>>(() => {
    try {
      const brut = sessionStorage.getItem('sigp.nav.groupes.v2');
      if (brut) return { ...NAV_GROUPES_DEFAUT, ...(JSON.parse(brut) as Record<string, boolean>) };
    } catch {
      /* ignore */
    }
    return { ...NAV_GROUPES_DEFAUT };
  });

  function persisterGroupes(suivant: Record<string, boolean>) {
    try {
      sessionStorage.setItem('sigp.nav.groupes.v2', JSON.stringify(suivant));
    } catch {
      /* ignore */
    }
  }

  function basculerGroupe(id: string) {
    setGroupesOuverts((prev) => {
      const freres = sectionPourGroupe(id) ?? [id];
      const suivant = basculerGroupeExclusif(prev, id, freres);
      persisterGroupes(suivant);
      return suivant;
    });
  }

  useEffect(() => {
    const id = groupePourVue(vue);
    if (!id) return;
    setGroupesOuverts((prev) => {
      if (prev[id]) return prev;
      const freres = sectionPourGroupe(id) ?? [id];
      const suivant: Record<string, boolean> = { ...prev };
      for (const g of freres) suivant[g] = false;
      suivant[id] = true;
      persisterGroupes(suivant);
      return suivant;
    });
  }, [vue]);

  useEffect(() => {
    const el = sidebarScrollRef.current;
    if (!el || scrollRestoreDone.current) return;
    scrollRestoreDone.current = true;
    try {
      const brut = sessionStorage.getItem(NAV_SCROLL_KEY);
      if (brut) el.scrollTop = clampScroll(Number(brut));
    } catch {
      /* ignore */
    }
  }, []);

  function onSidebarScroll() {
    const el = sidebarScrollRef.current;
    if (!el) return;
    try {
      sessionStorage.setItem(NAV_SCROLL_KEY, String(clampScroll(el.scrollTop)));
    } catch {
      /* ignore */
    }
  }

  const [nonLues, setNonLues] = useState(0);
  const [nbTaches, setNbTaches] = useState(0);
  const notifsVuesRef = useRef<Set<string>>(new Set());
  const notifsInitialiseesRef = useRef(false);
  const sidebarScrollRef = useRef<HTMLDivElement | null>(null);
  const scrollRestoreDone = useRef(false);
  const [flyoutGroupe, setFlyoutGroupe] = useState<string | null>(null);

  function allerA(cible: Vue, filtres?: Record<string, string>) {
    setFiltresVue(filtres);
    setVue(cible);
    setMenuOuvert(false);
    setFlyoutGroupe(null);
    ecrireHashNavigation(cible, filtres);
  }

  async function ouvrirDepuisNotification(n: Notification, entiteCourante: string) {
    setClocheOuverte(false);
    setMenuOuvert(false);
    if (!n.lue) {
      try {
        await appeler(`/api/v1/notifications/${n.id}/lecture`, {
          entiteId: entiteCourante,
          method: 'POST',
          corps: {},
        });
        setApercuNotifs((prev) => prev.filter((x) => x.id !== n.id));
        setNonLues((c) => Math.max(0, c - 1));
      } catch {
        /* navigation prioritaire */
      }
    }
    try {
      const cible = await ciblerNotification(n, entiteCourante);
      allerA(cible.vue as Vue, cible.filtres);
    } catch {
      allerA('notifications');
    }
  }

  useEffect(() => {
    const synchroniserDepuisHash = () => {
      const nav = lireNavigationDepuisHash();
      setVue(nav.vue);
      setFiltresVue(nav.filtres);
    };
    // Hash absent au premier chargement → ancrer la rubrique courante.
    if (!window.location.hash) {
      ecrireHashNavigation(navigationInitiale.vue, navigationInitiale.filtres);
    }
    window.addEventListener('hashchange', synchroniserDepuisHash);
    return () => window.removeEventListener('hashchange', synchroniserDepuisHash);
  }, []);

  useEffect(() => {
    document.title = `${TITRES[vue]} · SIGP`;
  }, [vue]);

  function naviguerDepuisDashboard(nav: NavigationDashboard) {
    allerA(nav.vue as Vue, nav.filtres);
  }

  function charger(entiteId?: string) {
    setEtat({ statut: 'chargement' });
    appeler<Moi>('/api/v1/moi')
      .then(async (moi) => {
        const retenue = entiteId ?? moi.derniereEntiteId ?? moi.entites[0]?.id;
        if (!retenue)
          throw new ErreurApi(
            { type: '', title: '', status: 403, code: 'ACCES_REFUSE', correlationId: '' },
            403,
          );
        const droits = await appeler<{ permissions: { permission: string }[] }>('/api/v1/moi/permissions', {
          entiteId: retenue,
        });
        setEtat({
          statut: 'pret',
          moi,
          entiteId: retenue,
          permissions: droits.permissions.map((p) => p.permission),
        });
      })
      .catch((erreur: unknown) => {
        if (erreur instanceof ErreurApi && erreur.statut === 401) setEtat({ statut: 'non-connecte' });
        else
          setEtat({
            statut: 'erreur',
            message: erreur instanceof Error ? erreur.message : 'Erreur inattendue.',
            correlationId: erreur instanceof ErreurApi ? erreur.probleme.correlationId : undefined,
            ...(erreur instanceof ErreurApi && erreur.probleme.code ? { code: erreur.probleme.code } : {}),
          });
      });
  }

  useEffect(() => charger(), []);

  /**
   * Retour de paiement. Réussi : on relit offre et droits (les menus s'ouvrent sans recharger la page)
   * et on revient à l'accueil, où le cadenas s'ouvre. Sinon le cadenas reste fermé.
   */
  const montrerIssuePaiement = useCallback(async (entiteId: string, p: PaiementTermine) => {
    // Une seule fois par paiement : l'URL de retour peut être rechargée ou revisitée.
    const cle = `sigp.paiement.vu.${p.id}.${p.reussi ? 'succes' : 'echec'}`;
    try {
      if (sessionStorage.getItem(cle)) return;
      sessionStorage.setItem(cle, '1');
    } catch {
      // Stockage indisponible : l'animation sera simplement rejouée.
    }
    if (!p.reussi) {
      setIssuePaiement({ issue: 'echec', motif: p.motifEchec });
      return;
    }
    try {
      const [moi, droits, abonnement] = await Promise.all([
        appeler<Moi>('/api/v1/moi'),
        appeler<{ permissions: { permission: string }[] }>('/api/v1/moi/permissions', { entiteId }),
        appeler<{ offre: { libelle: string }; modules: { libelle: string; inclus: boolean }[] }>(
          '/api/v1/abonnement',
          { entiteId },
        ),
      ]);
      setEtat((e) =>
        e.statut === 'pret' && e.entiteId === entiteId
          ? { ...e, moi, permissions: droits.permissions.map((d) => d.permission) }
          : e,
      );
      setIssuePaiement({
        issue: 'succes',
        offre: abonnement.offre.libelle,
        modules: abonnement.modules.filter((m) => m.inclus).map((m) => m.libelle),
        numeroFacture: p.numeroFacture,
      });
      setVue('tableau');
      setFiltresVue(undefined);
      ecrireHashNavigation('tableau');
    } catch {
      // Le bandeau de l'écran Abonnement confirme déjà le paiement ; les droits seront relus au rechargement.
    }
  }, []);
  const fermerIssuePaiement = useCallback(() => setIssuePaiement(null), []);

  const rafraichirBadges = useCallback(
    (entiteId: string) => {
      void Promise.all([
        appeler<PageNotification>('/api/v1/notifications?page=1&taille=5&nonLues=true', { entiteId }),
        appeler<PageTache>('/api/v1/taches?page=1&taille=1', { entiteId }),
      ])
        .then(([notifs, taches]) => {
          const liste = (notifs.donnees ?? []) as Notification[];
          setNonLues(notifs.total ?? 0);
          setApercuNotifs(liste);
          setNbTaches(taches.total ?? 0);

          if (!notifsInitialiseesRef.current) {
            for (const n of liste) {
              if (n.id) notifsVuesRef.current.add(n.id);
            }
            notifsInitialiseesRef.current = true;
            return;
          }

          for (const n of [...liste].reverse()) {
            if (!n.id || notifsVuesRef.current.has(n.id)) continue;
            notifsVuesRef.current.add(n.id);
            const texte = [n.titre, n.message].filter(Boolean).join(' — ');
            if (texte) {
              const couleur = couleurNotification(n);
              const type =
                couleur === 'alerte'
                  ? ('erreur' as const)
                  : couleur === 'succes'
                    ? ('succes' as const)
                    : ('info' as const);
              signaler(texte, type);
            }
          }
        })
        .catch(() => {
          setNonLues(0);
          setApercuNotifs([]);
          setNbTaches(0);
        });
    },
    [signaler],
  );

  useEffect(() => {
    if (etat.statut !== 'pret') return;
    const entiteCourante = etat.entiteId;
    const actualiser = () => rafraichirBadges(entiteCourante);
    actualiser();
    const timer = window.setInterval(actualiser, 12_000);
    const surFocus = () => actualiser();
    const surVisibilite = () => {
      if (document.visibilityState === 'visible') actualiser();
    };
    window.addEventListener('focus', surFocus);
    document.addEventListener('visibilitychange', surVisibilite);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', surFocus);
      document.removeEventListener('visibilitychange', surVisibilite);
    };
  }, [etat, rafraichirBadges]);

  useEffect(() => {
    if (etat.statut === 'non-connecte') {
      window.location.replace('/auth/connexion?force=1');
    }
  }, [etat.statut]);

  if (etat.statut === 'chargement') {
    return (
      <main className="connexion">
        <div className="sidebar-brand-mark" style={{ margin: '0 auto' }} aria-hidden>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 2 2 7l10 5 10-5-10-5z" />
            <path d="m2 17 10 5 10-5" />
            <path d="m2 12 10 5 10-5" />
          </svg>
        </div>
        <h1>SIGP</h1>
        <p>Chargement de votre espace…</p>
        <img
          className="connexion-editeur"
          src="/burinfort-sa.png"
          alt="Burinfort SA"
          width={150}
          height={40}
        />
        <div className="skeleton" style={{ width: 220, height: 10, margin: '0.5rem auto' }} />
      </main>
    );
  }

  if (etat.statut === 'non-connecte') {
    return (
      <main className="connexion">
        <h1>SIGP</h1>
        <p>Redirection vers le formulaire de connexion…</p>
      </main>
    );
  }

  if (etat.statut === 'erreur' && etat.code === 'DOUBLE_AUTHENTIFICATION_REQUISE') {
    // SEC-01 : la reconnexion déclenche l'enrôlement du second facteur (Keycloak CONFIGURE_TOTP).
    return (
      <main className="connexion">
        <h1>Double authentification requise</h1>
        <p>{etat.message}</p>
        <p>
          Installez une application d’authentification (Google Authenticator, Microsoft Authenticator,
          FreeOTP…) : à la reconnexion, scannez le code affiché puis saisissez le code à 6 chiffres.
        </p>
        <button
          type="button"
          className="bouton"
          onClick={() => {
            void fetch('/auth/deconnexion', { method: 'POST' }).then(() => {
              window.location.href = '/auth/connexion?force=1';
            });
          }}
        >
          Me reconnecter et activer la double authentification
        </button>
      </main>
    );
  }

  if (etat.statut === 'erreur') {
    return (
      <main className="connexion">
        <h1>Une erreur est survenue</h1>
        <p>{etat.message}</p>
        {etat.correlationId && <p className="reference">Référence : {etat.correlationId}</p>}
        <a className="bouton" href="/auth/connexion?force=1">
          Réessayer
        </a>
      </main>
    );
  }

  const { moi, entiteId, permissions } = etat;
  // Offre SaaS : modules inclus pour l'entité de travail (absent / null = aucune restriction).
  const modulesEntite = moi.modulesParEntite?.[entiteId];
  const moduleInclus = (module: string) => !modulesEntite || modulesEntite.includes(module);
  const peutLireOrganisation = permissions.includes('structure:lire');
  const peutGererOrganisation = permissions.includes('structure:gerer');
  const peutLireLocalisations = permissions.includes('localisation:lire');
  const peutGererLocalisations = permissions.includes('localisation:gerer');
  const peutImprimerLocalisations = permissions.includes('localisation:imprimer-qr');
  const peutLireNomenclature = permissions.includes('categorie:lire');
  const peutGererNomenclature = permissions.includes('categorie:gerer');
  const peutGererAttributs = permissions.includes('attribut-dynamique:gerer');
  const peutValiderParametresComptables = permissions.includes('parametre-comptable:valider');
  const peutLireFournisseurs = permissions.includes('fournisseur:lire');
  const peutGererFournisseurs = permissions.includes('fournisseur:gerer');
  const peutFusionnerFournisseurs = permissions.includes('fournisseur:fusionner');
  const peutLireContrats = permissions.includes('contrat:lire');
  const peutGererContrats = permissions.includes('contrat:gerer');
  const peutLireOt = permissions.includes('ordre-travail:lire');
  const peutCreerOt = permissions.includes('ordre-travail:creer');
  const peutGererPlans = permissions.includes('plan-maintenance:gerer');
  const peutLireImmobilier = permissions.includes('immobilier:lire');
  const peutGererImmobilier = permissions.includes('immobilier:gerer');
  const peutLireAssurance = permissions.includes('assurance:lire');
  const peutGererAssurance = permissions.includes('assurance:gerer');
  const peutLireFlotte = permissions.includes('exploitation-vehicule:lire');
  const peutCreerFlotte = permissions.includes('exploitation-vehicule:creer');
  const peutValiderFlotte = permissions.includes('exploitation-vehicule:valider');
  const peutLireDemandesEq = permissions.includes('demande-equipement:lire');
  const peutCreerDemandeEq = permissions.includes('demande-equipement:creer');
  const peutValiderDemandeEq = permissions.includes('demande-equipement:valider');
  const peutLireConsolidation = permissions.includes('consolidation:lire');
  const peutCreerCompteBi = permissions.includes('utilisateur:creer');
  const peutApprouverCompteBi = permissions.includes('attribution:approuver');
  const peutGererPret = permissions.includes('bien:modifier');
  const peutLireListes = permissions.includes('categorie:lire');
  const peutGererListes = permissions.includes('liste-valeur:gerer');
  const peutSaisirTaux = permissions.includes('taux-change:saisir');
  const peutLireTaux = permissions.includes('parametre-entite:lire');
  const peutVoirAbonnement = permissions.includes('parametre-entite:lire');
  const peutPayerAbonnement = permissions.includes('parametre-entite:modifier');
  const peutReglerValidation = permissions.includes('parametre-entite:modifier');
  const peutLireAgents = permissions.includes('agent:lire');
  const peutGererAgents = permissions.includes('agent:gerer');
  const peutLireMasque = permissions.includes('masque-code:lire');
  const peutModifierMasque = permissions.includes('masque-code:modifier');
  const peutValiderMasque = permissions.includes('masque-code:valider');
  const peutGererEtiquettes = permissions.includes('modele-etiquette:gerer');
  const peutLireImports = permissions.includes('import:lire');
  const peutExecuterImports = permissions.includes('import-referentiel:executer');
  const peutLireCommandes = permissions.includes('commande:lire');
  const peutGererCommandes = permissions.includes('commande:gerer');
  const peutLirePieces = permissions.includes('piece-entree:lire');
  const peutCreerPieces = permissions.includes('piece-entree:creer');
  const peutValiderPieces = permissions.includes('piece-entree:valider');
  const peutValiderValeurPieces = permissions.includes('piece-entree:valider-valeur');
  const peutImprimerEtiquettes = permissions.includes('etiquette:imprimer');
  const peutConfirmerEtiquettes = permissions.includes('etiquette:confirmer');
  const peutLireBiens = permissions.includes('bien:lire');
  const peutRattacherComposants = permissions.includes('composant:rattacher');
  const peutCreerDecomposition = permissions.includes('decomposition:creer');
  const peutValiderDecomposition = permissions.includes('decomposition:valider');
  const peutDeposerDocument = permissions.includes('document:deposer');
  const peutExporterBiens = permissions.includes('bien:exporter');
  const peutModifierBien = permissions.includes('bien:modifier');
  const peutCreerCorrection = permissions.includes('correction-acquisition:creer');
  const peutValiderCorrection = permissions.includes('correction-acquisition:valider');
  const peutCreerMouvement = permissions.includes('piece-mouvement:creer');
  const peutValiderMouvement = permissions.includes('piece-mouvement:valider');
  const peutSignerMouvement = permissions.includes('piece-mouvement:signer');
  const peutPortail = permissions.includes('portail:consulter');
  const peutLireCircuits = permissions.includes('circuit:lire');
  const peutModifierCircuits = permissions.includes('circuit:modifier');
  const peutValiderCircuits = permissions.includes('circuit:valider');
  const peutLireModeles = permissions.includes('modele-document:lire');
  const peutGererModeles = permissions.includes('modele-document:gerer');
  const peutGererDonneesPerso = permissions.includes('donnees-personnelles:gerer');
  const peutLireReprises = permissions.includes('reprise:lire');
  const peutExecuterReprises = permissions.includes('reprise:executer');
  const peutValiderTotauxReprise = permissions.includes('reprise:valider-totaux');
  const peutLireExercices = permissions.includes('exercice:lire');
  const peutGererExercices = permissions.includes('exercice:gerer');
  const peutLireSchema = permissions.includes('schema-comptable:lire');
  const peutModifierSchema = permissions.includes('schema-comptable:modifier');
  const peutValiderSchema = permissions.includes('parametre-comptable:valider');
  const peutCloturerPeriodes = permissions.includes('periode:cloturer');
  const peutDemanderReouverture = permissions.includes('reouverture:creer');
  const peutDemanderClotureExercice = permissions.includes('cloture-exercice:creer');
  const peutLireEcritures = permissions.includes('ecriture:lire');
  const peutGenererEcritures = permissions.includes('ecriture:generer');
  const peutTransmettreExport = permissions.includes('export-comptable:transmettre');
  const peutCreerValorisation = permissions.includes('operation-valorisation:creer');
  const peutValiderValorisation = permissions.includes('operation-valorisation:valider');
  const peutLireValorisation = permissions.includes('bien:lire-valorisation');
  const peutProduireEtats = permissions.includes('etat:produire');
  const peutRapprochement = permissions.includes('rapprochement-comptable:executer');
  const peutLireDotations = permissions.includes('plan-amortissement:lire');
  const peutCreerDotations = permissions.includes('traitement-dotation:creer');
  const peutValiderDotations = permissions.includes('traitement-dotation:valider');
  const peutLireCampagnes = permissions.includes('campagne:lire');
  const peutCreerCampagnes = permissions.includes('campagne:creer');
  const peutOuvrirCampagnes = permissions.includes('campagne:ouvrir');
  const peutSaisirConstats = permissions.includes('constat:saisir');
  const peutValiderZones = permissions.includes('synchronisation:arbitrer');
  const peutTraiterEcarts = permissions.includes('ecart:traiter');
  const peutValiderCampagne = permissions.includes('campagne:cloturer');
  const peutLireDossiersSortie = permissions.includes('dossier-sortie:lire');
  const peutCreerDossiersSortie = permissions.includes('dossier-sortie:creer');
  const peutAvisReforme = permissions.includes('avis-reforme:emettre');
  const peutApprouverPvReforme = permissions.includes('pv-reforme:approuver');
  const peutExecuterSortie = permissions.includes('sortie:executer');
  const peutValiderSortie = permissions.includes('sortie:valider');
  const peutDeclarerPerte = permissions.includes('perte-vol:declarer');
  const peutQualifierPerte = permissions.includes('perte-vol:qualifier');
  const peutGererIec = permissions.includes('immobilisation-en-cours:gerer');
  const peutCloturerIec = permissions.includes('immobilisation-en-cours:cloturer');
  const peutLireUtilisateurs = permissions.includes('utilisateur:lire');
  const peutCreerUtilisateurs = permissions.includes('utilisateur:creer');

  const sectionCourante = SECTION_PAR_VUE[vue] ?? 'SIGP';

  // Pages réellement présentes dans le menu (droits et offre déjà appliqués) : la recherche
  // globale ne propose que celles-ci.
  const pagesMenu: PageRecherche[] = [];

  function lien(cible: Vue, libelle: string, imbriquee = false, badge?: string | null) {
    pagesMenu.push({ vue: cible, titre: libelle, section: SECTION_PAR_VUE[cible] });
    return (
      <button
        type="button"
        className={
          `${vue === cible ? 'actif' : ''}${imbriquee ? ' nav-lien-enfant' : ''}`.trim() || undefined
        }
        onClick={() => allerA(cible)}
        title={attributTitleNav(libelle, sidebarReduite)}
      >
        <IconNav cible={cible} />
        <span className="nav-label">{libelle}</span>
        {badge ? <span className="nav-badge">{badge}</span> : null}
      </button>
    );
  }

  function basculerMode() {
    ecrireModeAvance(!modeAvance);
    setModeAvance(!modeAvance);
    setFlyoutGroupe(null);
  }

  /** Entrée du menu simple ; elle reste allumée sur ses sous-pages. */
  function lienSimple(cible: EntreeSimple, libelle: string) {
    return (
      <button
        type="button"
        className={entreeSimplePourVue(vue) === cible ? 'actif' : undefined}
        onClick={() => allerA(cible)}
        title={attributTitleNav(libelle, sidebarReduite)}
      >
        <IconNav cible={cible} />
        <span className="nav-label">{libelle}</span>
      </button>
    );
  }

  function groupe(
    id: string,
    libelle: string,
    icone: ReactNode,
    vuesEnfants: readonly string[],
    enfants: Array<ReactNode | false | null | undefined>,
  ) {
    const visibles = enfants.filter(Boolean);
    if (visibles.length === 0) return null;
    const enfantActif = cheminActifGroupe(vue, id) || vuesEnfants.includes(vue);

    if (sidebarReduite) {
      const flyoutOuvert = doitAfficherFlyout(true, flyoutGroupe, id);
      return (
        <div
          className={`nav-groupe nav-flyout-host${enfantActif ? ' a-actif' : ''}${flyoutOuvert ? ' flyout-ouvert' : ''}`}
          onMouseEnter={() => setFlyoutGroupe(id)}
          onMouseLeave={() => setFlyoutGroupe((cur) => (cur === id ? null : cur))}
        >
          <button
            type="button"
            className={`nav-groupe-tete${enfantActif ? ' a-actif' : ''}`}
            onClick={() => setFlyoutGroupe((cur) => choisirFlyout(cur, id))}
            title={attributTitleNav(libelle, true)}
            aria-expanded={flyoutOuvert}
            aria-haspopup="menu"
          >
            {icone}
            <span className="nav-label">{libelle}</span>
          </button>
          {flyoutOuvert && (
            <div className="nav-flyout" role="menu" aria-label={libelle}>
              <div className="nav-flyout-titre">{libelle}</div>
              <div className="nav-flyout-liens">{visibles}</div>
            </div>
          )}
        </div>
      );
    }

    const ouvert = Boolean(groupesOuverts[id]);
    return (
      <div className={`nav-groupe${ouvert ? ' ouvert' : ''}${enfantActif ? ' a-actif' : ''}`}>
        <button
          type="button"
          className={`nav-groupe-tete${enfantActif ? ' a-actif' : ''}`}
          onClick={() => basculerGroupe(id)}
          title={attributTitleNav(libelle, false)}
          aria-expanded={ouvert}
        >
          {icone}
          <span className="nav-label">{libelle}</span>
          <span className={`nav-groupe-chevron${ouvert ? ' ouvert' : ''}`} aria-hidden>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </span>
        </button>
        {ouvert && <div className="nav-groupe-enfants">{visibles}</div>}
      </div>
    );
  }

  function sectionNav(
    titre: string,
    items: Array<ReactNode | false | null | undefined>,
    opts?: { separateur?: boolean },
  ) {
    if (!aDuContenuVisible(items)) return null;
    return (
      <>
        <div className={`sidebar-section${opts?.separateur ? ' sidebar-section-sep' : ''}`}>{titre}</div>
        <nav>{items}</nav>
      </>
    );
  }

  const ig = {
    inbox: (
      <svg {...feather}>
        <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
        <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
      </svg>
    ),
    box: (
      <svg {...feather}>
        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
      </svg>
    ),
    access: (
      <svg {...feather}>
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <line x1="3" y1="9" x2="21" y2="9" />
        <line x1="9" y1="21" x2="9" y2="9" />
      </svg>
    ),
    inventaire: (
      <svg {...feather}>
        <circle cx="12" cy="12" r="10" />
        <circle cx="12" cy="12" r="6" />
        <circle cx="12" cy="12" r="2" />
      </svg>
    ),
    finances: (
      <svg {...feather}>
        <line x1="12" y1="1" x2="12" y2="23" />
        <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
      </svg>
    ),
    maint: (
      <svg {...feather}>
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
      </svg>
    ),
    flotte: (
      <svg {...feather}>
        <path d="M5 17h14v-5H5z" />
        <path d="M5 12 7 7h10l2 5" />
        <circle cx="7.5" cy="17" r="1.5" />
        <circle cx="16.5" cy="17" r="1.5" />
      </svg>
    ),
    assurances: (
      <svg {...feather}>
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      </svg>
    ),
    immo: (
      <svg {...feather}>
        <path d="M3 21h18" />
        <path d="M5 21V8l7-5 7 5v13" />
        <path d="M9 21v-6h6v6" />
      </svg>
    ),
    services: (
      <svg {...feather}>
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
    ),
    referentiel: (
      <svg {...feather}>
        <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        <polyline points="9 22 9 12 15 12 15 22" />
      </svg>
    ),
    admin: (
      <svg {...feather}>
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg>
    ),
  };

  // Toujours évalué : il recense les pages accessibles, que la recherche propose aussi en mode simple.
  const menuAvance = (
    <>
      {sectionNav('Principal', [
        lien('tableau', 'Tableau de bord'),
        lien('taches', 'Mes tâches', false, formaterBadgeCompteur(nbTaches)),
        peutLireBiens && lien('biens', 'Biens'),
        peutProduireEtats && lien('rapports', 'États'),
        lien('mobile', 'Application mobile'),
      ])}

      {sectionNav('Patrimoine', [
        groupe('acquisition', 'Acquisition', ig.inbox, NAV_GROUPES_PAR_VUE.acquisition, [
          peutLireCommandes && lien('commandes', 'Commandes', true),
          peutLirePieces && lien('pieces-entree', 'Réceptions', true),
        ]),
        groupe('actifs', 'Actifs', ig.box, NAV_GROUPES_PAR_VUE.actifs, [
          peutLireBiens &&
            (peutImprimerEtiquettes || peutConfirmerEtiquettes) &&
            lien('etiquetage', 'Étiquetage', true),
          peutLireBiens && lien('iec', 'Achats en cours', true),
        ]),
        groupe('selfservice', 'Self-service', ig.access, NAV_GROUPES_PAR_VUE.selfservice, [
          peutCreerMouvement && lien('panier', 'Panier mouvements', true),
          peutPortail && lien('portail', 'Mon portail', true),
        ]),
        groupe('inventaire', 'Inventaire & sorties', ig.inventaire, NAV_GROUPES_PAR_VUE.inventaire, [
          peutLireCampagnes && lien('campagnes', 'Campagnes d’inventaire', true),
          peutLireDossiersSortie && lien('dossiers-sortie', 'Réforme', true),
          (peutDeclarerPerte || peutLireDossiersSortie) && lien('declarations-perte', 'Perte / vol', true),
          peutLireDossiersSortie && lien('sorties', 'Sorties', true),
        ]),
      ])}

      {sectionNav('Finances', [
        groupe('finances', 'Comptabilité', ig.finances, NAV_GROUPES_PAR_VUE.finances, [
          peutLireExercices && lien('exercices', 'Exercices', true),
          peutLireEcritures && lien('ecritures', 'Écritures', true),
          (peutLireValorisation || peutCreerValorisation) && lien('valorisation', 'Valorisation', true),
          (peutLireDotations || peutCreerDotations) && lien('dotations', 'Amortissements', true),
          peutRapprochement && lien('rapprochements', 'Rapprochement', true),
          peutLireSchema && lien('schema-comptable', 'Schéma comptable', true),
        ]),
      ])}

      {sectionNav('Opérations', [
        groupe('maintenance', 'Maintenance', ig.maint, NAV_GROUPES_PAR_VUE.maintenance, [
          (peutLireOt || peutGererPlans) && lien('gmao', 'GMAO / conformité', true),
          peutLireOt && lien('mro', 'Pièces MRO', true),
        ]),
        groupe('assurances', 'Assurances', ig.assurances, NAV_GROUPES_PAR_VUE.assurances, [
          peutLireAssurance && lien('assurances', 'Polices', true),
          peutLireAssurance && lien('sinistres', 'Sinistres', true),
        ]),
        groupe('flotte', 'Flotte automobile', ig.flotte, NAV_GROUPES_PAR_VUE.flotte, [
          peutLireFlotte && lien('flotte', 'Parc auto', true),
          peutLireFlotte && lien('reservations', 'Missions', true),
          peutLireFlotte && lien('infractions', 'Infractions', true),
        ]),
        groupe('immobilier', 'Immobilier', ig.immo, NAV_GROUPES_PAR_VUE.immobilier, [
          peutLireImmobilier && lien('immeubles', 'Immeubles', true),
          peutLireImmobilier && lien('occupations', 'Occupations', true),
          peutLireImmobilier && lien('baux', 'Baux', true),
          peutLireImmobilier && lien('loyers', 'Appels de loyers', true),
          peutLireImmobilier && lien('contentieux', 'Contentieux', true),
        ]),
        groupe('services', 'Services transverses', ig.services, NAV_GROUPES_PAR_VUE.services, [
          peutLireDemandesEq && lien('demandes-equipement', 'Demandes équipement', true),
          peutLireBiens && lien('prets', 'Prêts', true),
          peutLireConsolidation && lien('consolidation', 'Consolidation', true),
        ]),
      ])}

      {sectionNav(
        'Paramétrage',
        [
          groupe('referentiel', 'Référentiel', ig.referentiel, NAV_GROUPES_PAR_VUE.referentiel, [
            peutLireOrganisation && lien('organisation', 'Organisation', true),
            peutLireOrganisation && lien('axes-analytiques', 'Centres de coût et projets', true),
            peutLireLocalisations && lien('localisations', 'Localisations', true),
            peutLireNomenclature && lien('nomenclature', 'Nomenclature', true),
            (peutLireListes || peutLireTaux) && lien('listes', 'Listes & taux', true),
            peutLireMasque && lien('codification', 'Codification', true),
            peutLireBiens && lien('cycle-de-vie', 'Cycle de vie', true),
            peutLireFournisseurs && lien('fournisseurs', 'Fournisseurs', true),
            peutLireContrats && lien('contrats', 'Contrats', true),
            peutLireAgents && lien('agents', 'Agents', true),
          ]),
          groupe('administration', 'Administration', ig.admin, NAV_GROUPES_PAR_VUE.administration, [
            peutLireImports && lien('imports', 'Imports', true),
            peutLireUtilisateurs && lien('utilisateurs', 'Utilisateurs', true),
            peutLireCircuits && lien('circuits', 'Validations', true),
            peutLireModeles && lien('modeles-documents', 'Modèles de documents', true),
            peutGererDonneesPerso && lien('donnees-personnelles', 'Données personnelles', true),
            lien('pipeline', 'Cockpit opérations', true),
            peutLireReprises && lien('reprises', 'Reprise de données', true),
            peutLireUtilisateurs &&
              moduleInclus('API_BI') &&
              lien('connecteurs-bi', 'Connecteurs Metabase', true),
          ]),
        ],
        { separateur: true },
      )}

      {sectionNav(
        'Compte',
        [
          lien('notifications', 'Notifications', false, formaterBadgeCompteur(nonLues)),
          lien('profil', 'Mon profil'),
          peutVoirAbonnement && lien('abonnement', 'Abonnement'),
          moi.adminPlateforme && lien('plateforme', 'Console Burinfort'),
        ],
        { separateur: true },
      )}
    </>
  );

  const accessibles = new Set(pagesMenu.map((p) => p.vue));
  const actions = new Set(actionsAccueil(permissions).map((a) => a.vue));
  const peutOuvrir = (cible: Vue) => accessibles.has(cible) || actions.has(cible);
  const rubrique = (vueCible: Vue, titre: string, sous: string): CarteRubrique => ({
    vue: vueCible,
    titre,
    sous,
    visible: peutOuvrir(vueCible),
  });
  const simpleUtilisateur = estSimpleUtilisateur(permissions);
  // Ce qui ne se fait pas depuis la fiche d'un bien ; accessible depuis la page Biens.
  const autresOperations = [
    rubrique('pieces-entree', 'Réceptions', 'Enregistrer un achat et sa facture'),
    rubrique('panier', 'Plusieurs biens à la fois', 'Affecter ou déplacer un groupe de biens'),
    rubrique('etiquetage', 'Étiquettes', 'Imprimer et confirmer les étiquettes'),
    rubrique('prets', 'Prêts', 'Prêter un bien et suivre son retour'),
    rubrique('demandes-equipement', 'Demandes d’équipement', 'Demander un nouveau matériel'),
    rubrique('declarations-perte', 'Pertes et vols', 'Suivre les déclarations'),
    rubrique('dossiers-sortie', 'Ventes et mises au rebut', 'Suivre les sorties en cours'),
    rubrique('gmao', 'Réparations et entretien', 'Suivre les interventions'),
    rubrique('portail', 'Mes biens et signatures', 'Les biens à mon nom, les remises à signer'),
  ];
  const groupesReglages = [
    {
      titre: 'Mon entreprise',
      cartes: [
        rubrique('localisations', 'Lieux', 'Bureaux, magasins, agences'),
        rubrique('organisation', 'Services', 'Directions et services de votre organisation'),
        rubrique('reprises', 'Importer depuis Excel', 'Charger vos biens depuis un fichier CSV'),
        rubrique('mobile', 'Application mobile', 'Faire l’inventaire avec un téléphone'),
      ],
    },
    {
      titre: 'Mon équipe',
      cartes: [
        rubrique('agents', 'Personnes', 'Celles à qui vous remettez des biens'),
        rubrique('utilisateurs', 'Comptes et accès', 'Inviter un collègue, lui donner un rôle'),
      ],
    },
    {
      titre: 'Mes catégories',
      cartes: [rubrique('nomenclature', 'Catégories de biens', 'Types de biens et durées d’amortissement')],
    },
    {
      titre: 'Mon compte',
      cartes: [
        rubrique('profil', 'Mon profil', 'Photo et mot de passe'),
        rubrique('abonnement', 'Abonnement', 'Offre, paiements et factures'),
        rubrique('plateforme', 'Console Burinfort', 'Suivi des clients'),
      ],
    },
  ];

  // Quatre entrées au plus ; deux pour un simple utilisateur.
  const menuSimple = (
    <nav className="nav-simple">
      {lienSimple('tableau', 'Accueil')}
      {simpleUtilisateur ? (
        lienSimple('portail', 'Mes biens')
      ) : (
        <>
          {peutLireBiens && lienSimple('biens', 'Biens')}
          {peutLireCampagnes && lienSimple('campagnes', 'Inventaire')}
          {lienSimple('parametres', 'Réglages')}
        </>
      )}
    </nav>
  );

  const boutonMode = (
    <nav className="nav-mode">
      <button
        type="button"
        onClick={basculerMode}
        title={modeAvance ? 'Revenir au menu simple' : 'Afficher toutes les fonctions'}
      >
        <svg {...feather}>
          <path d="M4 6h10M18 6h2M4 12h2M10 12h10M4 18h10M18 18h2" />
          <circle cx="16" cy="6" r="2" />
          <circle cx="8" cy="12" r="2" />
          <circle cx="16" cy="18" r="2" />
        </svg>
        <span className="nav-label">{modeAvance ? 'Revenir au menu simple' : 'Mode avancé'}</span>
      </button>
    </nav>
  );

  return (
    <div className={`shell${sidebarReduite ? ' sidebar-collapsed' : ''}`}>
      <aside className="sidebar">
        <div className="sidebar-brand">
          <span className="sidebar-brand-mark" aria-hidden>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 2 2 7l10 5 10-5-10-5z" />
              <path d="m2 17 10 5 10-5" />
              <path d="m2 12 10 5 10-5" />
            </svg>
          </span>
          {!sidebarReduite && (
            <span className="sidebar-brand-text">
              SIGP
              <small>Patrimoine</small>
            </span>
          )}
        </div>
        <button
          type="button"
          className="sidebar-user"
          onClick={() => allerA('profil')}
          title={moi.nomComplet ?? moi.email ?? 'Profil'}
        >
          <Avatar url={moi.photoProfilUrl} nom={moi.nomComplet ?? moi.email ?? '?'} taille={40} />
          {!sidebarReduite && (
            <span className="sidebar-user-meta">
              <strong>{moi.nomComplet ?? moi.email}</strong>
              <span>{libelleProfilCourt(moi.profils)}</span>
            </span>
          )}
        </button>
        <div className="sidebar-scroll" ref={sidebarScrollRef} onScroll={onSidebarScroll}>
          {modeAvance ? menuAvance : menuSimple}
          {boutonMode}
        </div>
        <div className="sidebar-editeur" title="SIGP — une solution Burinfort SA">
          <span>Édité par</span>
          <img src="/burinfort-sa.png" alt="Burinfort SA" width={120} height={32} />
        </div>
      </aside>

      <div className="shell-main">
        <header className="topbar">
          <button
            type="button"
            className="topbar-icon"
            title="Menu"
            aria-label="Réduire le menu"
            onClick={() => {
              setFlyoutGroupe(null);
              setSidebarReduite((v) => !v);
            }}
          >
            <IconHamburger />
          </button>
          <div className="topbar-title-block">
            <div className="topbar-breadcrumb">
              <button type="button" onClick={() => allerA('tableau')}>
                Accueil
              </button>
              {sectionCourante !== 'Accueil' && (
                <>
                  <span>/</span>
                  <span>{sectionCourante}</span>
                </>
              )}
              {vue !== 'tableau' && (
                <>
                  <span>/</span>
                  <span>{TITRES[vue]}</span>
                </>
              )}
            </div>
            <div className="topbar-title">{vue === 'tableau' && !modeAvance ? 'Accueil' : TITRES[vue]}</div>
          </div>
          <RechercheGlobale
            entiteId={entiteId}
            pages={[
              ...pagesMenu,
              ...(['ajouter-bien', 'affecter-bien', 'deplacer-bien', 'reprendre-bien', 'declarer'] as const)
                .filter((v) =>
                  actions.has(v === 'deplacer-bien' || v === 'reprendre-bien' ? 'affecter-bien' : v),
                )
                .map((v) => ({ vue: v, titre: TITRES[v], section: SECTION_PAR_VUE[v] })),
              { vue: 'profil', titre: TITRES.profil, section: SECTION_PAR_VUE.profil },
              { vue: 'notifications', titre: TITRES.notifications, section: SECTION_PAR_VUE.notifications },
              { vue: 'taches', titre: TITRES.taches, section: SECTION_PAR_VUE.taches },
            ]}
            peutChercherBiens={permissions.includes('bien:lire')}
            onPage={(v) => allerA(v as Vue)}
            onBien={(bienId) => allerA('biens', { bienId })}
          />
          <label>
            Entité
            <select
              value={entiteId}
              onChange={(e) => {
                const suivante = e.target.value;
                void appeler('/api/v1/moi/preferences', { corps: { derniereEntiteId: suivante } })
                  .then(() => charger(suivante))
                  .catch((erreur: unknown) => {
                    setEtat({
                      statut: 'erreur',
                      message: erreur instanceof Error ? erreur.message : 'Erreur inattendue.',
                      correlationId: erreur instanceof ErreurApi ? erreur.probleme.correlationId : undefined,
                    });
                  });
              }}
            >
              {moi.entites.map((entite) => (
                <option key={entite.id} value={entite.id}>
                  {entite.raisonSociale}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            className="topbar-icon"
            title="Mes tâches"
            onClick={() => {
              setClocheOuverte(false);
              allerA('taches');
            }}
            aria-label="Mes tâches"
          >
            <IconCheck />
            {nbTaches > 0 && <span className="topbar-badge">{nbTaches > 99 ? '99+' : nbTaches}</span>}
          </button>

          <div className="topbar-user-menu">
            <button
              type="button"
              className="topbar-icon"
              title="Notifications"
              aria-expanded={clocheOuverte}
              onClick={() => {
                setMenuOuvert(false);
                setClocheOuverte((o) => !o);
              }}
            >
              <IconBell />
              {nonLues > 0 && (
                <span className="topbar-badge topbar-badge-alerte">{nonLues > 99 ? '99+' : nonLues}</span>
              )}
            </button>
            {clocheOuverte && (
              <div className="topbar-dropdown topbar-dropdown-wide">
                <div className="dropdown-header">Notifications</div>
                {apercuNotifs.length === 0 ? (
                  <p className="etat" style={{ padding: '0.75rem' }}>
                    Aucune non lue
                  </p>
                ) : (
                  apercuNotifs.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      className={`dropdown-item notif-item notif-${couleurNotification(n)}`}
                      onClick={() => void ouvrirDepuisNotification(n, entiteId)}
                    >
                      <span className={`notif-puce notif-puce-${couleurNotification(n)}`}>
                        {libelleCouleurNotif(couleurNotification(n))}
                      </span>
                      <strong>{n.titre}</strong>
                      <small>{n.message || n.type}</small>
                    </button>
                  ))
                )}
                <button
                  type="button"
                  className="dropdown-footer"
                  onClick={() => {
                    setClocheOuverte(false);
                    allerA('notifications');
                  }}
                >
                  Tout voir
                </button>
              </div>
            )}
          </div>

          <div className="topbar-user-menu">
            <button
              type="button"
              className="topbar-avatar"
              onClick={() => {
                setClocheOuverte(false);
                setMenuOuvert((o) => !o);
              }}
              aria-expanded={menuOuvert}
              aria-label="Menu compte"
            >
              <Avatar url={moi.photoProfilUrl} nom={moi.nomComplet ?? moi.email ?? '?'} taille={40} />
              <span className="topbar-user-meta">
                <strong>{moi.nomComplet ?? moi.email}</strong>
                <small>{libelleProfilCourt(moi.profils)}</small>
              </span>
              <svg
                className="topbar-user-chevron"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>
            {menuOuvert && (
              <div className="topbar-dropdown">
                <div className="dropdown-header">Compte</div>
                <button type="button" className="dropdown-item" onClick={() => allerA('profil')}>
                  Mon profil
                </button>
                {peutLireUtilisateurs && (
                  <button type="button" className="dropdown-item" onClick={() => allerA('utilisateurs')}>
                    Gestion utilisateurs
                    <small>Créer et administrer les comptes</small>
                  </button>
                )}
                <button
                  type="button"
                  className="dropdown-footer"
                  onClick={() => {
                    setMenuOuvert(false);
                    void fetch('/auth/deconnexion', { method: 'POST' }).then(() => {
                      window.location.href = '/auth/connexion?force=1';
                    });
                  }}
                >
                  Déconnexion
                </button>
              </div>
            )}
          </div>
        </header>
        <BandeauAbonnement
          abonnement={moi.abonnement}
          onAction={peutVoirAbonnement ? () => allerA('abonnement') : undefined}
        />

        <main className="content">
          {vue === 'ajouter-bien' && actions.has('ajouter-bien') ? (
            <AjouterBien
              entiteId={entiteId}
              peutGererLieux={peutGererLocalisations}
              peutDeposerPhoto={peutDeposerDocument}
              peutImprimer={peutLireBiens && peutImprimerEtiquettes}
              peutAffecter={actions.has('affecter-bien')}
              peutReceptionner={peutLirePieces}
              onNaviguer={(cible, filtres) => allerA(cible as Vue, filtres)}
            />
          ) : vue === 'affecter-bien' && actions.has('affecter-bien') ? (
            <AffecterBien
              entiteId={entiteId}
              bienIdInitial={filtresVue?.bienId}
              peutConfirmerEtiquette={peutConfirmerEtiquettes}
              peutInviter={peutLireUtilisateurs && peutCreerUtilisateurs}
              peutReglerValidation={peutReglerValidation}
              onNaviguer={(cible, filtres) => allerA(cible as Vue, filtres)}
            />
          ) : (vue === 'deplacer-bien' || vue === 'reprendre-bien') && actions.has('affecter-bien') ? (
            <DeplacerBien
              key={vue}
              entiteId={entiteId}
              action={vue === 'deplacer-bien' ? 'deplacer' : 'reprendre'}
              bienIdInitial={filtresVue?.bienId}
              onNaviguer={(cible, filtres) => allerA(cible as Vue, filtres)}
            />
          ) : vue === 'declarer' && actions.has('declarer') ? (
            <Declarer
              entiteId={entiteId}
              bienIdInitial={filtresVue?.bienId}
              peutPanne={permissions.includes('incident:declarer')}
              peutPerte={peutDeclarerPerte}
              onAccueil={() => allerA('tableau')}
            />
          ) : vue === 'mouvements' ? (
            <PageRubrique
              titre="Autres opérations"
              groupes={[{ cartes: autresOperations }]}
              onNaviguer={(cible) => allerA(cible as Vue)}
            />
          ) : vue === 'parametres' ? (
            <PageRubrique
              titre="Réglages"
              groupes={groupesReglages}
              onNaviguer={(cible) => allerA(cible as Vue)}
              pied={
                <>
                  {peutReglerValidation && <ReglageValidation key={entiteId} entiteId={entiteId} />}
                  {!modeAvance && (
                    <p className="simple-note">
                      Vous cherchez une autre fonction ?{' '}
                      <button type="button" className="lien" onClick={basculerMode}>
                        Passez en mode avancé
                      </button>
                    </p>
                  )}
                </>
              }
            />
          ) : vue === 'axes-analytiques' ? (
            <AxesAnalytiques entiteId={entiteId} peutGerer={peutGererOrganisation} />
          ) : vue === 'organisation' ? (
            <Organisation entiteId={entiteId} peutGerer={peutGererOrganisation} />
          ) : vue === 'localisations' ? (
            <Localisations
              entiteId={entiteId}
              peutGerer={peutGererLocalisations}
              peutImprimer={peutImprimerLocalisations}
            />
          ) : vue === 'nomenclature' ? (
            <Nomenclature
              entiteId={entiteId}
              peutGerer={peutGererNomenclature}
              peutGererAttributs={peutGererAttributs}
              peutValiderParametres={peutValiderParametresComptables}
            />
          ) : vue === 'fournisseurs' ? (
            <Fournisseurs
              entiteId={entiteId}
              peutGerer={peutGererFournisseurs}
              peutFusionner={peutFusionnerFournisseurs}
            />
          ) : vue === 'contrats' ? (
            <Contrats entiteId={entiteId} peutGerer={peutGererContrats} />
          ) : vue === 'gmao' ? (
            <Gmao
              entiteId={entiteId}
              peutGererOt={peutCreerOt}
              peutGererPlans={peutGererPlans}
              onglet={
                filtresVue?.onglet === 'plans' || filtresVue?.onglet === 'conformite'
                  ? filtresVue.onglet
                  : 'ot'
              }
              filtresInitiaux={filtresVue}
              onNaviguer={(cible, filtres) => allerA(cible as Vue, filtres)}
            />
          ) : vue === 'assurances' ? (
            <Exploitation entiteId={entiteId} section="assurances" peutGererAssurance={peutGererAssurance} />
          ) : vue === 'flotte' ? (
            <Exploitation entiteId={entiteId} section="flotte" peutCreerFlotte={peutCreerFlotte} />
          ) : vue === 'sinistres' ? (
            <Exploitation
              entiteId={entiteId}
              section="sinistres"
              peutGererAssurance={peutGererAssurance}
              peutValiderAssurance={permissions.includes('assurance:valider')}
            />
          ) : vue === 'reservations' ? (
            <Exploitation
              entiteId={entiteId}
              section="reservations"
              peutCreerFlotte={peutCreerFlotte}
              peutValiderFlotte={peutValiderFlotte}
            />
          ) : vue === 'infractions' ? (
            <Exploitation entiteId={entiteId} section="infractions" peutCreerFlotte={peutCreerFlotte} />
          ) : vue === 'immeubles' ? (
            <Exploitation entiteId={entiteId} section="immeubles" peutGererImmobilier={peutGererImmobilier} />
          ) : vue === 'occupations' ? (
            <Exploitation
              entiteId={entiteId}
              section="occupations"
              peutGererImmobilier={peutGererImmobilier}
            />
          ) : vue === 'loyers' ? (
            <Exploitation entiteId={entiteId} section="loyers" peutGererImmobilier={peutGererImmobilier} />
          ) : vue === 'contentieux' ? (
            <Exploitation
              entiteId={entiteId}
              section="contentieux"
              peutGererImmobilier={peutGererImmobilier}
            />
          ) : vue === 'baux' ? (
            <Exploitation entiteId={entiteId} section="baux" peutGererImmobilier={peutGererImmobilier} />
          ) : vue === 'mro' ? (
            <Exploitation entiteId={entiteId} section="mro" peutCreerMro={peutCreerOt} />
          ) : vue === 'demandes-equipement' ? (
            <Exploitation
              entiteId={entiteId}
              section="demandes"
              peutCreerDemande={peutCreerDemandeEq}
              peutValiderDemande={peutValiderDemandeEq}
            />
          ) : vue === 'prets' ? (
            <Exploitation entiteId={entiteId} section="prets" peutGererPret={peutGererPret} />
          ) : vue === 'consolidation' ? (
            <ConsolidationGroupe entiteId={entiteId} />
          ) : vue === 'connecteurs-bi' ? (
            <Exploitation
              entiteId={entiteId}
              section="connecteurs"
              peutCreerCompteBi={peutCreerCompteBi}
              peutApprouverCompteBi={peutApprouverCompteBi}
            />
          ) : vue === 'listes' ? (
            <Listes
              entiteId={entiteId}
              peutGererListes={peutGererListes}
              peutSaisirTaux={peutSaisirTaux}
              peutLireTaux={peutLireTaux}
            />
          ) : vue === 'agents' ? (
            <Agents entiteId={entiteId} peutGerer={peutGererAgents} />
          ) : vue === 'cycle-de-vie' ? (
            <CycleDeVie entiteId={entiteId} />
          ) : vue === 'codification' ? (
            <Codification
              entiteId={entiteId}
              peutModifier={peutModifierMasque}
              peutValider={peutValiderMasque}
              peutGererEtiquettes={peutGererEtiquettes}
            />
          ) : vue === 'imports' ? (
            <Imports entiteId={entiteId} peutExecuter={peutExecuterImports} />
          ) : vue === 'commandes' ? (
            <Commandes entiteId={entiteId} peutGerer={peutGererCommandes} />
          ) : vue === 'pieces-entree' ? (
            <PiecesEntree
              entiteId={entiteId}
              utilisateurId={moi.utilisateurId}
              peutCreer={peutCreerPieces}
              peutValider={peutValiderPieces}
              peutValiderValeur={peutValiderValeurPieces}
              filtresInitiaux={filtresVue}
            />
          ) : vue === 'biens' ? (
            <Biens
              modeAvance={modeAvance}
              peutAjouter={actions.has('ajouter-bien')}
              peutSignaler={actions.has('declarer')}
              peutSortir={peutCreerDossiersSortie && peutOuvrir('dossiers-sortie')}
              peutProduireEtats={peutProduireEtats && peutExporterBiens}
              autresOperations={autresOperations.some((c) => c.visible)}
              peutLireSubventions={permissions.includes('subvention:lire')}
              peutGererSubventions={permissions.includes('subvention:gerer')}
              peutLireDetteLocative={permissions.includes('dette-locative:lire')}
              peutGererDetteLocative={permissions.includes('dette-locative:gerer')}
              peutDeclasser={permissions.includes('bien:declasser')}
              peutGererRegime={permissions.includes('bien:regime')}
              entiteId={entiteId}
              filtresInitiaux={filtresVue}
              onNaviguer={(cible, filtres) => allerA(cible as Vue, filtres)}
              peutRattacher={peutRattacherComposants}
              peutCreerDecomposition={peutCreerDecomposition}
              peutValiderDecomposition={peutValiderDecomposition}
              peutDeposerDocument={peutDeposerDocument}
              peutExporter={peutExporterBiens}
              peutModifier={peutModifierBien}
              peutCreerCorrection={peutCreerCorrection}
              peutValiderCorrection={peutValiderCorrection}
              peutCreerMouvement={peutCreerMouvement}
              peutValiderMouvement={peutValiderMouvement}
              peutSignerMouvement={peutSignerMouvement}
              peutImprimerEtiquette={peutImprimerEtiquettes}
              peutConfirmerEtiquette={peutConfirmerEtiquettes}
            />
          ) : vue === 'etiquetage' ? (
            <Etiquetage
              entiteId={entiteId}
              peutImprimer={peutImprimerEtiquettes}
              peutConfirmer={peutConfirmerEtiquettes}
            />
          ) : vue === 'panier' ? (
            <PanierMouvements entiteId={entiteId} />
          ) : vue === 'portail' ? (
            <Portail entiteId={entiteId} />
          ) : vue === 'circuits' ? (
            <Circuits
              entiteId={entiteId}
              permissions={[
                ...(peutLireCircuits ? ['circuit:lire'] : []),
                ...(peutModifierCircuits ? ['circuit:modifier'] : []),
                ...(peutValiderCircuits ? ['circuit:valider'] : []),
              ]}
            />
          ) : vue === 'pipeline' ? (
            <PipelineParcours
              entiteId={entiteId}
              filtresInitiaux={filtresVue}
              onNaviguer={(cible, filtres) => allerA(cible as Vue, filtres)}
            />
          ) : vue === 'reprises' ? (
            <Reprises
              entiteId={entiteId}
              peutExecuter={peutExecuterReprises}
              peutValiderTotaux={peutValiderTotauxReprise}
            />
          ) : vue === 'donnees-personnelles' ? (
            <DonneesPersonnelles entiteId={entiteId} />
          ) : vue === 'modeles-documents' ? (
            <ModelesDocuments
              entiteId={entiteId}
              peutGerer={peutGererModeles}
              peutValider={peutValiderCircuits}
            />
          ) : vue === 'schema-comptable' ? (
            <SchemaComptable
              entiteId={entiteId}
              peutModifier={peutModifierSchema}
              peutValider={peutValiderSchema}
            />
          ) : vue === 'exercices' ? (
            <Exercices
              entiteId={entiteId}
              peutGerer={peutGererExercices}
              peutCloturer={peutCloturerPeriodes}
              peutDemanderReouverture={peutDemanderReouverture}
              peutDemanderClotureExercice={peutDemanderClotureExercice}
              filtresInitiaux={filtresVue}
              onNaviguer={(cible, filtres) => allerA(cible as Vue, filtres)}
            />
          ) : vue === 'ecritures' ? (
            <Ecritures
              entiteId={entiteId}
              peutGenerer={peutGenererEcritures}
              peutTransmettre={peutTransmettreExport}
              filtresInitiaux={filtresVue}
              onNaviguer={(cible, filtres) => allerA(cible as Vue, filtres)}
            />
          ) : vue === 'valorisation' ? (
            <OperationsValorisation
              entiteId={entiteId}
              peutCreer={peutCreerValorisation}
              peutValider={peutValiderValorisation}
              filtresInitiaux={filtresVue}
              onNaviguer={(cible, filtres) => allerA(cible as Vue, filtres)}
            />
          ) : vue === 'rapports' ? (
            <Rapports
              entiteId={entiteId}
              filtresInitiaux={filtresVue}
              onNaviguer={(cible, filtres) => allerA(cible as Vue, filtres)}
            />
          ) : vue === 'rapprochements' ? (
            <Rapprochements
              entiteId={entiteId}
              peutExecuter={peutRapprochement}
              filtresInitiaux={filtresVue}
              onNaviguer={(cible, filtres) => allerA(cible as Vue, filtres)}
            />
          ) : vue === 'dotations' ? (
            <TraitementsDotation
              entiteId={entiteId}
              peutCreer={peutCreerDotations}
              peutValider={peutValiderDotations}
              filtresInitiaux={filtresVue}
              onNaviguer={(cible, filtres) => allerA(cible as Vue, filtres)}
            />
          ) : vue === 'campagnes' ? (
            <Campagnes
              entiteId={entiteId}
              peutCreer={peutCreerCampagnes}
              peutOuvrir={peutOuvrirCampagnes}
              peutRapprocher={peutCreerCampagnes}
              peutTraiterEcarts={peutTraiterEcarts}
              peutValider={peutValiderCampagne}
              peutSaisirConstats={peutSaisirConstats}
              peutValiderZones={peutValiderZones}
              filtresInitiaux={filtresVue}
              onNaviguer={(cible, filtres) => allerA(cible as Vue, filtres)}
            />
          ) : vue === 'dossiers-sortie' ? (
            <DossiersSortie
              entiteId={entiteId}
              peutCreer={peutCreerDossiersSortie}
              peutAvis={peutAvisReforme}
              peutApprouver={peutApprouverPvReforme}
              peutExecuter={peutExecuterSortie}
              peutValiderExecution={peutValiderSortie}
              filtresInitiaux={filtresVue}
              onNaviguer={(cible, filtres) => allerA(cible as Vue, filtres)}
            />
          ) : vue === 'declarations-perte' ? (
            <DeclarationsPerte
              entiteId={entiteId}
              peutDeclarer={peutDeclarerPerte}
              peutQualifier={peutQualifierPerte}
              filtresInitiaux={filtresVue}
              onNaviguer={(cible, filtres) => allerA(cible as Vue, filtres)}
            />
          ) : vue === 'sorties' ? (
            <Sorties entiteId={entiteId} onNaviguer={(cible, filtres) => allerA(cible as Vue, filtres)} />
          ) : vue === 'iec' ? (
            <ImmobilisationsEnCours
              entiteId={entiteId}
              peutGerer={peutGererIec}
              peutValider={peutValiderPieces}
              peutValiderValeur={peutValiderValeurPieces}
              peutCloturer={peutCloturerIec}
              filtresInitiaux={filtresVue}
            />
          ) : vue === 'mobile' ? (
            <ApplicationMobile
              identifiant={moi.identifiant}
              lectureSeule={Boolean(moi.abonnement?.lectureSeule)}
            />
          ) : vue === 'plateforme' ? (
            <ConsolePlateforme />
          ) : vue === 'abonnement' ? (
            <Abonnement
              entiteId={entiteId}
              peutPayer={peutPayerAbonnement}
              filtresInitiaux={filtresVue}
              onIssuePaiement={montrerIssuePaiement}
            />
          ) : vue === 'profil' ? (
            <Profil
              entiteId={entiteId}
              moi={moi}
              onPhotoChange={(photoProfilUrl) => {
                setEtat((actuel) =>
                  actuel.statut === 'pret' ? { ...actuel, moi: { ...actuel.moi, photoProfilUrl } } : actuel,
                );
              }}
            />
          ) : vue === 'notifications' ? (
            <Notifications
              entiteId={entiteId}
              surChange={() => rafraichirBadges(entiteId)}
              onOuvrir={(n) => void ouvrirDepuisNotification(n, entiteId)}
            />
          ) : vue === 'utilisateurs' ? (
            <Utilisateurs
              entiteId={entiteId}
              modeAvance={modeAvance}
              peutCreer={peutCreerUtilisateurs}
              peutGererAgents={peutGererAgents}
              peutApprouver={permissions.includes('attribution:approuver')}
            />
          ) : vue === 'taches' ? (
            <Taches entiteId={entiteId} surChange={() => rafraichirBadges(entiteId)} />
          ) : (
            <TableauDeBordPage
              entiteId={entiteId}
              moi={moi}
              nbTaches={nbTaches}
              nonLues={nonLues}
              permissions={permissions}
              modeAvance={modeAvance}
              simpleUtilisateur={simpleUtilisateur}
              onNaviguer={naviguerDepuisDashboard}
              onVoirAbonnement={peutVoirAbonnement ? () => allerA('abonnement') : undefined}
            />
          )}
        </main>
        {issuePaiement && (
          <CadenasPaiement
            resultat={issuePaiement}
            onFermer={fermerIssuePaiement}
            onVoirFacture={() => {
              fermerIssuePaiement();
              allerA('abonnement');
            }}
          />
        )}

        <footer className="app-footer">
          <span>
            <strong>SIGP</strong> © {new Date().getFullYear()}
          </span>
          <ul>
            <li>Support</li>
            <li>Aide</li>
            <li>Confidentialité</li>
          </ul>
        </footer>
      </div>
    </div>
  );
}

function IconHamburger() {
  return (
    <svg {...feather}>
      <path d="M3 12h18" />
      <path d="M3 6h18" />
      <path d="M3 18h18" />
    </svg>
  );
}

function IconBell() {
  return (
    <svg {...feather}>
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}

function IconCheck() {
  return (
    <svg {...feather}>
      <path d="M9 11l3 3L22 4" />
      <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
    </svg>
  );
}

/** Icônes type Feather / AdminKit — une par entrée de menu. */
function IconNav({ cible }: { cible: Vue }) {
  switch (cible) {
    case 'mouvements':
    case 'affecter-bien':
      return (
        <svg {...feather}>
          <path d="M17 3l4 4-4 4M3 7h18M7 21l-4-4 4-4M21 17H3" />
        </svg>
      );
    case 'parametres':
      return (
        <svg {...feather}>
          <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />
        </svg>
      );
    case 'tableau':
      return (
        <svg {...feather}>
          <rect x="3" y="3" width="7" height="9" rx="1" />
          <rect x="14" y="3" width="7" height="5" rx="1" />
          <rect x="14" y="12" width="7" height="9" rx="1" />
          <rect x="3" y="16" width="7" height="5" rx="1" />
        </svg>
      );
    case 'imports':
      return (
        <svg {...feather}>
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="7 10 12 15 17 10" />
          <line x1="12" y1="15" x2="12" y2="3" />
        </svg>
      );
    case 'utilisateurs':
      return (
        <svg {...feather}>
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case 'circuits':
      return (
        <svg {...feather}>
          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
        </svg>
      );
    case 'pipeline':
      return (
        <svg {...feather}>
          <circle cx="5" cy="12" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="19" cy="12" r="2" />
          <line x1="7" y1="12" x2="10" y2="12" />
          <line x1="14" y1="12" x2="17" y2="12" />
        </svg>
      );
    case 'reprises':
      return (
        <svg {...feather}>
          <polyline points="1 4 1 10 7 10" />
          <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
        </svg>
      );
    case 'organisation':
      return (
        <svg {...feather}>
          <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <polyline points="9 22 9 12 15 12 15 22" />
        </svg>
      );
    case 'localisations':
      return (
        <svg {...feather}>
          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
          <circle cx="12" cy="10" r="3" />
        </svg>
      );
    case 'nomenclature':
      return (
        <svg {...feather}>
          <line x1="8" y1="6" x2="21" y2="6" />
          <line x1="8" y1="12" x2="21" y2="12" />
          <line x1="8" y1="18" x2="21" y2="18" />
          <line x1="3" y1="6" x2="3.01" y2="6" />
          <line x1="3" y1="12" x2="3.01" y2="12" />
          <line x1="3" y1="18" x2="3.01" y2="18" />
        </svg>
      );
    case 'fournisseurs':
      return (
        <svg {...feather}>
          <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
          <line x1="3" y1="6" x2="21" y2="6" />
          <path d="M16 10a4 4 0 0 1-8 0" />
        </svg>
      );
    case 'contrats':
      return (
        <svg {...feather}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
          <polyline points="10 9 9 9 8 9" />
        </svg>
      );
    case 'gmao':
    case 'mro':
      return (
        <svg {...feather}>
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
        </svg>
      );
    case 'assurances':
      return (
        <svg {...feather}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
      );
    case 'flotte':
      return (
        <svg {...feather}>
          <path d="M5 17h14v-5H5z" />
          <path d="M5 12 7 7h10l2 5" />
          <circle cx="7.5" cy="17" r="1.5" />
          <circle cx="16.5" cy="17" r="1.5" />
        </svg>
      );
    case 'reservations':
      return (
        <svg {...feather}>
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
          <path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01" />
        </svg>
      );
    case 'sinistres':
      return (
        <svg {...feather}>
          <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      );
    case 'infractions':
      return (
        <svg {...feather}>
          <circle cx="12" cy="12" r="10" />
          <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
        </svg>
      );
    case 'immeubles':
      return (
        <svg {...feather}>
          <path d="M3 21h18" />
          <path d="M5 21V8l7-5 7 5v13" />
          <path d="M9 21v-6h6v6" />
        </svg>
      );
    case 'occupations':
      return (
        <svg {...feather}>
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case 'baux':
      return (
        <svg {...feather}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
        </svg>
      );
    case 'loyers':
      return (
        <svg {...feather}>
          <line x1="12" y1="1" x2="12" y2="23" />
          <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
        </svg>
      );
    case 'contentieux':
      return (
        <svg {...feather}>
          <path d="M12 3 4 7v5c0 5 3.5 8.5 8 10 4.5-1.5 8-5 8-10V7l-8-4z" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
      );
    case 'demandes-equipement':
      return (
        <svg {...feather}>
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      );
    case 'prets':
      return (
        <svg {...feather}>
          <polyline points="17 1 21 5 17 9" />
          <path d="M3 11V9a4 4 0 0 1 4-4h14" />
          <polyline points="7 23 3 19 7 15" />
          <path d="M21 13v2a4 4 0 0 1-4 4H3" />
        </svg>
      );
    case 'consolidation':
      return (
        <svg {...feather}>
          <line x1="18" y1="20" x2="18" y2="10" />
          <line x1="12" y1="20" x2="12" y2="4" />
          <line x1="6" y1="20" x2="6" y2="14" />
        </svg>
      );
    case 'connecteurs-bi':
      return (
        <svg {...feather}>
          <path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" />
        </svg>
      );
    case 'listes':
      return (
        <svg {...feather}>
          <line x1="12" y1="1" x2="12" y2="23" />
          <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
        </svg>
      );
    case 'agents':
      return (
        <svg {...feather}>
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </svg>
      );
    case 'codification':
      return (
        <svg {...feather}>
          <polyline points="16 18 22 12 16 6" />
          <polyline points="8 6 2 12 8 18" />
        </svg>
      );
    case 'commandes':
      return (
        <svg {...feather}>
          <circle cx="9" cy="21" r="1" />
          <circle cx="20" cy="21" r="1" />
          <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
        </svg>
      );
    case 'pieces-entree':
      return (
        <svg {...feather}>
          <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
          <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
          <line x1="12" y1="22.08" x2="12" y2="12" />
        </svg>
      );
    case 'biens':
      return (
        <svg {...feather}>
          <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
        </svg>
      );
    case 'etiquetage':
      return (
        <svg {...feather}>
          <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
          <line x1="7" y1="7" x2="7.01" y2="7" />
        </svg>
      );
    case 'panier':
      return (
        <svg {...feather}>
          <circle cx="9" cy="21" r="1" />
          <circle cx="20" cy="21" r="1" />
          <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
        </svg>
      );
    case 'portail':
      return (
        <svg {...feather}>
          <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
          <line x1="3" y1="9" x2="21" y2="9" />
          <line x1="9" y1="21" x2="9" y2="9" />
        </svg>
      );
    case 'iec':
      return (
        <svg {...feather}>
          <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
          <path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" />
        </svg>
      );
    case 'exercices':
      return (
        <svg {...feather}>
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      );
    case 'ecritures':
      return (
        <svg {...feather}>
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
        </svg>
      );
    case 'valorisation':
      return (
        <svg {...feather}>
          <line x1="12" y1="20" x2="12" y2="10" />
          <line x1="18" y1="20" x2="18" y2="4" />
          <line x1="6" y1="20" x2="6" y2="16" />
        </svg>
      );
    case 'rapports':
      return (
        <svg {...feather}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
        </svg>
      );
    case 'rapprochements':
      return (
        <svg {...feather}>
          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
        </svg>
      );
    case 'dotations':
      return (
        <svg {...feather}>
          <line x1="12" y1="1" x2="12" y2="23" />
          <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
        </svg>
      );
    case 'campagnes':
      return (
        <svg {...feather}>
          <circle cx="12" cy="12" r="10" />
          <circle cx="12" cy="12" r="6" />
          <circle cx="12" cy="12" r="2" />
        </svg>
      );
    case 'dossiers-sortie':
      return (
        <svg {...feather}>
          <polyline points="3 6 5 6 21 6" />
          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
        </svg>
      );
    case 'declarations-perte':
      return (
        <svg {...feather}>
          <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      );
    case 'taches':
      return <IconCheck />;
    case 'sorties':
      return (
        <svg {...feather}>
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <polyline points="16 17 21 12 16 7" />
          <line x1="21" y1="12" x2="9" y2="12" />
        </svg>
      );
    case 'notifications':
      return <IconBell />;
    case 'profil':
      return (
        <svg {...feather}>
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </svg>
      );
    default:
      return (
        <svg {...feather}>
          <circle cx="12" cy="12" r="1" />
          <circle cx="19" cy="12" r="1" />
          <circle cx="5" cy="12" r="1" />
        </svg>
      );
  }
}
