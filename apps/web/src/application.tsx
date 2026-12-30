import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import {
  appeler,
  ErreurApi,
  type Moi,
  type Notification,
  type PageNotification,
  type PageTache,
} from './api.js';
import { actionsAccueil, PageRubrique } from './accueil-simple.js';
import { AffecterBien } from './affecter-bien.js';
import { Agents } from './agents.js';
import { AjouterBien } from './ajouter-bien.js';
import { Avatar } from './avatar.js';
import { Picto } from './picto.js';
import { libelleProfilCourt } from './profil-badges.js';
import { Biens } from './biens.js';
import { Campagnes } from './campagnes.js';
import { EtatsEquipements } from './etats-equipements.js';
import { Codification } from './codification.js';
import { Commandes } from './commandes.js';
import { Contrats } from './contrats.js';
import { DeclarationsPerte } from './declarations-perte.js';
import { Declarer } from './declarer.js';
import { DeplacerBien } from './deplacer-bien.js';
import { ReglageMiseAJour } from './reglage-mise-a-jour.js';
import { ReglageValidation } from './reglage-validation.js';
import { Tutoriel } from './tutoriel.js';
import { ecrireAffichageDetaille, estSimpleUtilisateur, lireAffichageDetaille } from './mode-affichage.js';
import {
  entreePourVue,
  pageDuParticulier,
  rubriqueVisible,
  RUBRIQUES,
  RUBRIQUES_PARTICULIER,
  type Entree,
} from './rubriques.js';
import { DossiersSortie } from './dossiers-sortie.js';
import { Sorties } from './sorties.js';
import { Circuits } from './circuits.js';
import { ClesApi } from './cles-api.js';
import { PipelineParcours } from './pipeline.js';
import { Ecritures } from './ecritures.js';
import { ReglageLogo } from './reglage-logo.js';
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
import { SignalementsAgents } from './signalements-agents.js';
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
import { Assistance } from './assistance.js';
import { EspaceExploitation } from './espace-exploitation.js';
import { ApplicationMobile } from './application-mobile.js';
import { BandeauAbonnement } from './bandeau-abonnement.js';
import { type GroupeAcces } from './mes-acces.js';
import { Passations } from './passations.js';
import { AgentSigp } from './agent-sigp.js';
import { Assistant } from './assistant.js';
import { RemonteesDirect } from './remontees-direct.js';
import { Profil } from './profil.js';
import { RechercheGlobale, type PageRecherche } from './recherche-globale.js';
import { FournisseurVisites } from './visite-guidee.js';
import { TableauDeBordPage, type NavigationDashboard } from './tableau-de-bord.js';
import { Taches } from './taches.js';
import { Utilisateurs } from './utilisateurs.js';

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
  | 'carte'
  | 'etats'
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
  | 'signalements-agents'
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
  | 'cles-api'
  | 'passations'
  | 'agent-sigp'
  | 'profil'
  | 'notifications'
  | 'utilisateurs'
  | 'taches'
  | 'abonnement'
  | 'assistance'
  | 'tutoriel'
  | 'mobile'
  | 'ajouter-bien'
  | 'affecter-bien'
  | 'deplacer-bien'
  | 'reprendre-bien'
  | 'declarer'
  | 'mouvements'
  | 'comptabilite'
  | 'parametres';

type Etat =
  | { statut: 'chargement' }
  | { statut: 'non-connecte' }
  | { statut: 'erreur'; message: string; correlationId?: string; code?: string }
  /** Équipe Burinfort : console de la plateforme, sans espace client. */
  | { statut: 'exploitation'; identifiant: string }
  | { statut: 'pret'; moi: Moi; entiteId: string; permissions: string[] };

// La carte embarque sa propre bibliothèque : elle n'est téléchargée qu'à son ouverture.
const Carte = lazy(() => import('./carte.js').then((m) => ({ default: m.Carte })));

const TITRES: Record<Vue, string> = {
  tableau: 'Accueil',
  organisation: 'Services',
  'axes-analytiques': 'Centres de coût et projets',
  localisations: 'Lieux',
  nomenclature: 'Catégories de biens',
  fournisseurs: 'Fournisseurs et marques',
  contrats: 'Contrats',
  listes: 'Listes et taux de change',
  agents: 'Personnes',
  codification: 'Codes et étiquettes',
  'cycle-de-vie': 'Étapes de vie d’un bien',
  imports: 'Importer des listes',
  commandes: 'Commandes',
  'pieces-entree': 'Réceptions',
  biens: 'Biens',
  carte: 'Carte des biens',
  etats: 'État des équipements',
  etiquetage: 'Étiquettes',
  panier: 'Plusieurs biens à la fois',
  portail: 'Mes biens',
  circuits: 'Circuits de validation',
  pipeline: 'Suivi des opérations',
  reprises: 'Importer mes biens',
  exercices: 'Années comptables',
  'schema-comptable': 'Comptes utilisés',
  'modeles-documents': 'Modèles de documents',
  'donnees-personnelles': 'Données personnelles',
  ecritures: 'Écritures comptables',
  valorisation: 'Valeur des biens',
  rapports: 'Rapports',
  rapprochements: 'Contrôle avec la comptabilité',
  dotations: 'Amortissements',
  campagnes: 'Inventaire',
  'dossiers-sortie': 'Ventes et mises au rebut',
  sorties: 'Biens sortis',
  'declarations-perte': 'Pertes et vols',
  iec: 'Achats en cours',
  gmao: 'Réparations et entretien',
  'signalements-agents': 'Signalements des agents',
  assurances: 'Assurances',
  flotte: 'Véhicules',
  sinistres: 'Sinistres',
  reservations: 'Missions',
  infractions: 'Amendes',
  immeubles: 'Immeubles',
  occupations: 'Occupants',
  loyers: 'Loyers',
  contentieux: 'Litiges',
  baux: 'Contrats de location',
  mro: 'Pièces de rechange',
  'demandes-equipement': 'Demandes de matériel',
  prets: 'Prêts',
  consolidation: 'Vue du groupe',
  'connecteurs-bi': 'Connexion à Metabase',
  'cles-api': 'Clés d’accès à l’API',
  passations: 'Passation de service',
  'agent-sigp': 'Agent SIGP sur les ordinateurs',
  profil: 'Mon profil',
  notifications: 'Notifications',
  utilisateurs: 'Comptes et accès',
  taches: 'Mes tâches',
  abonnement: 'Abonnement',
  assistance: 'Aide et problèmes',
  tutoriel: 'Guide pas à pas',
  mobile: 'Application mobile',
  'ajouter-bien': 'Ajouter un bien',
  'affecter-bien': 'Affecter un bien',
  'deplacer-bien': 'Déplacer un bien',
  'reprendre-bien': 'Reprendre un bien',
  declarer: 'Signaler une panne ou une perte',
  mouvements: 'Plus de fonctions',
  comptabilite: 'Comptabilité',
  parametres: 'Réglages',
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
  // À l'ouverture et à chaque actualisation de la page : spirale de chargement visible au moins 3 s.
  const [ecranChargement, setEcranChargement] = useState(true);
  useEffect(() => {
    const t = window.setTimeout(() => setEcranChargement(false), 3000);
    return () => window.clearTimeout(t);
  }, []);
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
  const [affichageDetaille, setAffichageDetaille] = useState(lireAffichageDetaille);
  const [nonLues, setNonLues] = useState(0);
  const [nbTaches, setNbTaches] = useState(0);
  const notifsVuesRef = useRef<Set<string>>(new Set());
  const notifsInitialiseesRef = useRef(false);

  function allerA(cible: Vue, filtres?: Record<string, string>) {
    setFiltresVue(filtres);
    setVue(cible);
    setMenuOuvert(false);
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
        if (moi.adminPlateforme) {
          setEtat({ statut: 'exploitation', identifiant: moi.identifiant });
          return;
        }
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

  if (etat.statut === 'chargement' || (ecranChargement && etat.statut === 'pret')) {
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
        <span className="spinner spinner-grand" aria-hidden />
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

  if (etat.statut === 'exploitation') return <EspaceExploitation identifiant={etat.identifiant} />;

  const { moi, entiteId, permissions } = etat;
  // Un particulier a son propre menu, sans comptabilité ni réglages d'entreprise.
  const typeClient = moi.entites.find((e) => e.id === entiteId)?.typeOrganisation;
  const particulier = typeClient === 'PARTICULIER';
  const titreGroupe = (titre: string) =>
    typeClient === 'PUBLIC' && titre === 'Mon entreprise' ? 'Mon organisation' : titre;
  const modeAvance = affichageDetaille && !particulier;
  const rubriques = particulier ? RUBRIQUES_PARTICULIER : RUBRIQUES;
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
  const peutLireSignalementsAgents = permissions.includes('signalement-agent:lire');
  const peutTraiterSignalementsAgents = permissions.includes('signalement-agent:traiter');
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

  const actions = new Set(actionsAccueil(permissions).map((a) => a.vue));
  // Pages que les droits et l'offre ouvrent à cette personne.
  const acces: Partial<Record<Vue, boolean>> = {
    tableau: true,
    taches: true,
    notifications: true,
    profil: true,
    mobile: true,
    pipeline: true,
    biens: peutLireBiens,
    carte: peutLireBiens,
    etats: peutLireBiens,
    rapports: peutProduireEtats,
    commandes: peutLireCommandes,
    'pieces-entree': peutLirePieces,
    etiquetage: peutLireBiens && (peutImprimerEtiquettes || peutConfirmerEtiquettes),
    iec: peutLireBiens,
    panier: peutCreerMouvement,
    portail: peutPortail,
    campagnes: peutLireCampagnes,
    'dossiers-sortie': peutLireDossiersSortie,
    'declarations-perte': peutDeclarerPerte || peutLireDossiersSortie,
    sorties: peutLireDossiersSortie,
    exercices: peutLireExercices,
    ecritures: peutLireEcritures,
    valorisation: peutLireValorisation || peutCreerValorisation,
    dotations: peutLireDotations || peutCreerDotations,
    rapprochements: peutRapprochement,
    'schema-comptable': peutLireSchema,
    gmao: peutLireOt || peutGererPlans,
    'signalements-agents': peutLireSignalementsAgents,
    mro: peutLireOt,
    assurances: peutLireAssurance,
    sinistres: peutLireAssurance,
    flotte: peutLireFlotte,
    reservations: peutLireFlotte,
    infractions: peutLireFlotte,
    immeubles: peutLireImmobilier,
    occupations: peutLireImmobilier,
    baux: peutLireImmobilier,
    loyers: peutLireImmobilier,
    contentieux: peutLireImmobilier,
    'demandes-equipement': peutLireDemandesEq,
    prets: peutLireBiens,
    consolidation: peutLireConsolidation,
    organisation: peutLireOrganisation,
    'axes-analytiques': peutLireOrganisation,
    localisations: peutLireLocalisations,
    nomenclature: peutLireNomenclature,
    listes: peutLireListes || peutLireTaux,
    codification: peutLireMasque,
    'cycle-de-vie': peutLireBiens,
    fournisseurs: peutLireFournisseurs,
    contrats: peutLireContrats,
    agents: peutLireAgents,
    imports: peutLireImports,
    utilisateurs: peutLireUtilisateurs,
    circuits: peutLireCircuits,
    'modeles-documents': peutLireModeles,
    'donnees-personnelles': peutGererDonneesPerso,
    reprises: peutLireReprises,
    'connecteurs-bi': peutLireUtilisateurs && moduleInclus('API_BI'),
    'cles-api': permissions.includes('cle-api:gerer') && moduleInclus('API_BI'),
    passations: permissions.includes('passation:lire') && moduleInclus('COMPTABILITE_MATIERES'),
    'agent-sigp': permissions.includes('agent-sigp:lire'),
    abonnement: peutVoirAbonnement,
    assistance: true,
    tutoriel: true,
    'ajouter-bien': actions.has('ajouter-bien'),
    'affecter-bien': actions.has('affecter-bien'),
    'deplacer-bien': actions.has('affecter-bien'),
    'reprendre-bien': actions.has('affecter-bien'),
    declarer: actions.has('declarer'),
  };
  const peutOuvrir = (cible: string) =>
    acces[cible as Vue] === true && (!particulier || pageDuParticulier(cible));
  const simpleUtilisateur = estSimpleUtilisateur(permissions);
  const entree = entreePourVue(vue);
  const pagesRecherche: PageRecherche[] = (Object.keys(acces) as Vue[])
    .filter(peutOuvrir)
    .map((v) => ({ vue: v, titre: TITRES[v], section: TITRES[entreePourVue(v)] }));

  const pageRubrique = (rubrique: keyof typeof RUBRIQUES, pied?: ReactNode) => (
    <PageRubrique
      titre={TITRES[rubrique]}
      groupes={rubriques[rubrique].map((g) => ({
        titre: titreGroupe(g.titre),
        replie: g.replie,
        cartes: g.pages.map(([cible, sous]) => ({
          vue: cible,
          titre: TITRES[cible as Vue],
          sous,
          visible: peutOuvrir(cible),
        })),
      }))}
      onNaviguer={(cible) => allerA(cible as Vue)}
      pied={pied}
    />
  );

  const groupesAcces: GroupeAcces[] = [
    { titre: 'Mes biens', pages: ['biens', 'ajouter-bien', 'affecter-bien', 'carte', 'campagnes', 'etats'] },
    ...[
      { titre: 'Comptabilité', pages: rubriques.comptabilite.flatMap((g) => g.pages) },
      ...rubriques.mouvements,
      ...rubriques.parametres,
    ].map((g) => ({
      titre: titreGroupe(g.titre),
      pages: g.pages.map(([cible]) => cible).filter((cible) => cible !== 'assistance' && cible !== 'profil'),
    })),
  ].map((g) => ({
    titre: g.titre,
    pages: g.pages.map((cible) => ({
      vue: cible,
      titre: TITRES[cible as Vue],
      ouverte: peutOuvrir(cible),
    })),
  }));

  /** Entrée du menu ; elle reste allumée sur les pages qu'elle range. */
  function lien(cible: Entree) {
    const actif = simpleUtilisateur && cible === 'portail' ? vue === 'portail' : entree === cible;
    return (
      <button
        type="button"
        className={actif ? 'actif' : undefined}
        aria-current={actif ? 'page' : undefined}
        onClick={() => allerA(cible)}
        title={TITRES[cible]}
      >
        <Picto vue={cible} />
        <span className="nav-label">{TITRES[cible]}</span>
      </button>
    );
  }

  const menu = (
    <nav className="nav-simple" aria-label="Menu principal">
      {lien('tableau')}
      {simpleUtilisateur ? (
        lien('portail')
      ) : (
        <>
          {peutLireBiens && lien('biens')}
          {peutLireCampagnes && lien('campagnes')}
          {peutLireBiens && lien('etats')}
          {rubriqueVisible(rubriques.comptabilite, peutOuvrir) && lien('comptabilite')}
          {rubriqueVisible(rubriques.mouvements, peutOuvrir) && lien('mouvements')}
          {lien('parametres')}
        </>
      )}
    </nav>
  );

  return (
    <FournisseurVisites
      utilisateurId={moi.utilisateurId}
      permissions={permissions}
      peutOuvrir={peutOuvrir}
      vue={vue}
      naviguer={(cible) => allerA(cible as Vue)}
    >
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
          <div className="sidebar-scroll" data-visite="menu">
            {menu}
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
              onClick={() => setSidebarReduite((v) => !v)}
            >
              <IconHamburger />
            </button>
            <div className="topbar-title-block">
              <div className="topbar-breadcrumb">
                <button type="button" onClick={() => allerA('tableau')}>
                  Accueil
                </button>
                {entree !== 'tableau' && entree !== vue && (
                  <>
                    <span>/</span>
                    <button type="button" onClick={() => allerA(entree)}>
                      {TITRES[entree]}
                    </button>
                  </>
                )}
                {vue !== 'tableau' && (
                  <>
                    <span>/</span>
                    <span>{TITRES[vue]}</span>
                  </>
                )}
              </div>
              <div className="topbar-title">
                <Picto vue={vue} />
                {TITRES[vue]}
              </div>
            </div>
            <RechercheGlobale
              entiteId={entiteId}
              pages={pagesRecherche}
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
                        correlationId:
                          erreur instanceof ErreurApi ? erreur.probleme.correlationId : undefined,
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
              data-visite="taches"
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
                data-visite="notifications"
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
                    <span>
                      <Picto vue="profil" /> Mon profil
                    </span>
                  </button>
                  <button type="button" className="dropdown-item" onClick={() => allerA('tutoriel')}>
                    <span>
                      <Picto vue="tutoriel" /> Guide pas à pas
                    </span>
                  </button>
                  <button type="button" className="dropdown-item" onClick={() => allerA('assistance')}>
                    <span>
                      <Picto vue="assistance" /> Aide et problèmes
                    </span>
                  </button>
                  {peutLireUtilisateurs && (
                    <button type="button" className="dropdown-item" onClick={() => allerA('utilisateurs')}>
                      <span>
                        <Picto vue="utilisateurs" /> Comptes et accès
                      </span>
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
                    <Picto vue="deconnexion" /> Déconnexion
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
            ) : vue === 'mouvements' || vue === 'comptabilite' ? (
              pageRubrique(vue)
            ) : vue === 'parametres' ? (
              pageRubrique(
                'parametres',
                <>
                  {peutReglerValidation && <ReglageLogo key={`logo-${entiteId}`} entiteId={entiteId} />}
                  {peutReglerValidation && !particulier && (
                    <ReglageValidation key={entiteId} entiteId={entiteId} />
                  )}
                  <ReglageMiseAJour />
                  {!particulier && (
                    <label className="simple-case">
                      <input
                        type="checkbox"
                        checked={modeAvance}
                        onChange={(e) => {
                          ecrireAffichageDetaille(e.target.checked);
                          setAffichageDetaille(e.target.checked);
                        }}
                      />
                      <span>
                        Afficher tous les détails techniques sur les fiches, les comptes et l’accueil, sur cet
                        appareil
                      </span>
                    </label>
                  )}
                </>,
              )
            ) : vue === 'axes-analytiques' ? (
              <AxesAnalytiques entiteId={entiteId} peutGerer={peutGererOrganisation} />
            ) : vue === 'organisation' ? (
              <Organisation entiteId={entiteId} peutGerer={peutGererOrganisation} />
            ) : vue === 'localisations' ? (
              <Localisations
                entiteId={entiteId}
                peutGerer={peutGererLocalisations}
                peutImprimer={peutImprimerLocalisations}
                {...(peutLireBiens ? { onCarte: () => allerA('carte') } : {})}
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
            ) : vue === 'signalements-agents' ? (
              <SignalementsAgents
                entiteId={entiteId}
                peutTraiter={peutTraiterSignalementsAgents}
                onNaviguer={(cible, filtres) => allerA(cible as Vue, filtres)}
              />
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
              />
            ) : vue === 'assurances' ? (
              <Exploitation
                entiteId={entiteId}
                key="assurances"
                section="assurances"
                peutGererAssurance={peutGererAssurance}
              />
            ) : vue === 'flotte' ? (
              <Exploitation
                entiteId={entiteId}
                key="flotte"
                section="flotte"
                peutCreerFlotte={peutCreerFlotte}
              />
            ) : vue === 'sinistres' ? (
              <Exploitation
                entiteId={entiteId}
                key="sinistres"
                section="sinistres"
                peutGererAssurance={peutGererAssurance}
                peutValiderAssurance={permissions.includes('assurance:valider')}
              />
            ) : vue === 'reservations' ? (
              <Exploitation
                entiteId={entiteId}
                key="reservations"
                section="reservations"
                peutCreerFlotte={peutCreerFlotte}
                peutValiderFlotte={peutValiderFlotte}
              />
            ) : vue === 'infractions' ? (
              <Exploitation
                entiteId={entiteId}
                key="infractions"
                section="infractions"
                peutCreerFlotte={peutCreerFlotte}
              />
            ) : vue === 'immeubles' ? (
              <Exploitation
                entiteId={entiteId}
                key="immeubles"
                section="immeubles"
                peutGererImmobilier={peutGererImmobilier}
              />
            ) : vue === 'occupations' ? (
              <Exploitation
                entiteId={entiteId}
                key="occupations"
                section="occupations"
                peutGererImmobilier={peutGererImmobilier}
              />
            ) : vue === 'loyers' ? (
              <Exploitation
                entiteId={entiteId}
                key="loyers"
                section="loyers"
                peutGererImmobilier={peutGererImmobilier}
              />
            ) : vue === 'contentieux' ? (
              <Exploitation
                entiteId={entiteId}
                key="contentieux"
                section="contentieux"
                peutGererImmobilier={peutGererImmobilier}
              />
            ) : vue === 'baux' ? (
              <Exploitation
                entiteId={entiteId}
                key="baux"
                section="baux"
                peutGererImmobilier={peutGererImmobilier}
              />
            ) : vue === 'mro' ? (
              <Exploitation entiteId={entiteId} key="mro" section="mro" peutCreerMro={peutCreerOt} />
            ) : vue === 'demandes-equipement' ? (
              <Exploitation
                entiteId={entiteId}
                key="demandes"
                section="demandes"
                peutCreerDemande={peutCreerDemandeEq}
                peutValiderDemande={peutValiderDemandeEq}
              />
            ) : vue === 'prets' ? (
              <Exploitation entiteId={entiteId} key="prets" section="prets" peutGererPret={peutGererPret} />
            ) : vue === 'consolidation' ? (
              <ConsolidationGroupe entiteId={entiteId} />
            ) : vue === 'cles-api' ? (
              <ClesApi entiteId={entiteId} />
            ) : vue === 'agent-sigp' ? (
              <AgentSigp
                entiteId={entiteId}
                peutGerer={permissions.includes('agent-sigp:gerer')}
                peutAjouterBien={permissions.includes('piece-entree:creer')}
                peutModifierBien={permissions.includes('bien:modifier')}
                posteInitial={filtresVue?.posteId}
              />
            ) : vue === 'passations' ? (
              <Passations
                entiteId={entiteId}
                peutLire={permissions.includes('passation:lire')}
                peutGerer={permissions.includes('passation:gerer')}
                peutValider={permissions.includes('passation:valider')}
                passationInitiale={filtresVue?.passationId}
                onOuvrirCampagne={(campagneId) => allerA('campagnes', { campagneId })}
              />
            ) : vue === 'connecteurs-bi' ? (
              <Exploitation
                entiteId={entiteId}
                key="connecteurs"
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
                organisation={moi.entites.find((e) => e.id === entiteId)?.raisonSociale ?? ''}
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
                peutVoirOrdinateur={permissions.includes('agent-sigp:lire')}
                peutCompleterDescription={
                  permissions.includes('agent-sigp:gerer') && permissions.includes('bien:modifier')
                }
              />
            ) : vue === 'etats' && peutLireBiens ? (
              <EtatsEquipements
                key={entiteId}
                entiteId={entiteId}
                onBien={(bienId) => allerA('biens', { bienId })}
                onInventaire={() => allerA('campagnes')}
              />
            ) : vue === 'carte' && peutLireBiens ? (
              <Suspense fallback={<p className="etat">Chargement…</p>}>
                <Carte
                  key={entiteId}
                  entiteId={entiteId}
                  bienIdInitial={filtresVue?.bienId}
                  peutPlacer={peutGererLocalisations}
                  onNaviguer={(cible, filtres) => allerA(cible as Vue, filtres)}
                />
              </Suspense>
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
              <Rapports entiteId={entiteId} filtresInitiaux={filtresVue} />
            ) : vue === 'rapprochements' ? (
              <Rapprochements
                entiteId={entiteId}
                peutExecuter={peutRapprochement}
                filtresInitiaux={filtresVue}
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
            ) : vue === 'assistance' ? (
              <Assistance entiteId={entiteId} />
            ) : vue === 'tutoriel' ? (
              <Tutoriel
                entiteId={entiteId}
                peutOuvrir={peutOuvrir}
                onNaviguer={(cible) => allerA(cible as Vue)}
              />
            ) : vue === 'abonnement' ? (
              <Abonnement
                particulier={particulier}
                entiteId={entiteId}
                peutPayer={peutPayerAbonnement}
                filtresInitiaux={filtresVue}
                onIssuePaiement={montrerIssuePaiement}
              />
            ) : vue === 'profil' ? (
              <Profil
                entiteId={entiteId}
                moi={moi}
                particulier={particulier}
                acces={groupesAcces}
                onNaviguer={(cible) => allerA(cible as Vue)}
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
                particulier={particulier}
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
                particulier={particulier}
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

          <RemonteesDirect
            key={`remontees-${entiteId}`}
            entiteId={entiteId}
            actif={peutLireCampagnes}
            onOuvrir={() => allerA('campagnes')}
          />

          <Assistant
            entiteId={entiteId}
            page={{ vue, titre: TITRES[vue] }}
            pages={pagesRecherche.map((p) => ({ vue: p.vue, titre: p.titre }))}
            onNaviguer={(cible) => allerA(cible as Vue)}
          />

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
    </FournisseurVisites>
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
