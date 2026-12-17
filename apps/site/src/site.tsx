import { type FormEvent, type ReactNode, useEffect, useMemo, useState } from 'react';

import {
  api,
  ErreurApi,
  type Fournisseur,
  nombre,
  type Offre,
  type Pays,
  prix,
  type ResultatInscription,
  URL_APPLICATION,
} from './api.js';
import { CadreConnexion } from './cadre-connexion.js';
import { type PageLegale, PageLegaleVue } from './legal.js';
import { PageMobile, SectionMobile } from './mobile.js';
import {
  ApercuAnime,
  ChiffresCles,
  CircuitDonnee,
  CommentCaMarche,
  delai,
  useApparitions,
} from './motion.js';

type Page =
  'accueil' | 'fonctionnalites' | 'mobile' | 'tarifs' | 'inscription' | 'demo' | 'activation' | PageLegale;
type Periodicite = 'MENSUELLE' | 'ANNUELLE';

/** Routage par ancre : #/tarifs, #/inscription?offre=PROFESSIONNEL… */
function lireRoute(): { page: Page; params: URLSearchParams } {
  const [chemin = '', requete = ''] = window.location.hash.replace(/^#\/?/, '').split('?');
  const pages: Page[] = [
    'fonctionnalites',
    'mobile',
    'tarifs',
    'inscription',
    'demo',
    'activation',
    'cgu',
    'confidentialite',
    'mentions-legales',
  ];
  return {
    page: (pages as string[]).includes(chemin) ? (chemin as Page) : 'accueil',
    params: new URLSearchParams(requete),
  };
}

export function aller(page: Page, params?: Record<string, string>): void {
  const q = params ? `?${new URLSearchParams(params)}` : '';
  window.location.hash = `/${page === 'accueil' ? '' : page}${q}`;
}

export function Site() {
  const [route, setRoute] = useState(lireRoute);
  const [offres, setOffres] = useState<Offre[]>([]);
  const [erreurOffres, setErreurOffres] = useState<string | null>(null);
  // Apparitions au défilement : relancées à chaque page et quand les offres arrivent.
  useApparitions(`${route.page}:${offres.length}`);

  useEffect(() => {
    const surChangement = () => {
      setRoute(lireRoute());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', surChangement);
    return () => window.removeEventListener('hashchange', surChangement);
  }, []);

  useEffect(() => {
    api
      .offres()
      .then(setOffres)
      .catch(() => setErreurOffres('Les tarifs n’ont pas pu être chargés. Réessayez dans un instant.'));
  }, []);

  // Inscription et activation : page plein écran, sans le menu du site, comme la connexion.
  const pleinEcran = route.page === 'inscription' || route.page === 'activation';
  return (
    <>
      {!pleinEcran && <EnTete page={route.page} />}
      <main>
        {route.page === 'accueil' && <Accueil offres={offres} />}
        {route.page === 'fonctionnalites' && <Fonctionnalites />}
        {route.page === 'mobile' && <PageMobile />}
        {route.page === 'tarifs' && <Tarifs offres={offres} erreur={erreurOffres} />}
        {route.page === 'inscription' && (
          <Inscription
            offres={offres}
            offreInitiale={route.params.get('offre')}
            periodiciteInitiale={route.params.get('periodicite')}
            jeton={route.params.get('jeton')}
          />
        )}
        {route.page === 'demo' && <Demo offreInitiale={route.params.get('offre')} />}
        {route.page === 'activation' && (
          <Activation
            identifiant={route.params.get('identifiant') ?? ''}
            jeton={route.params.get('jeton') ?? ''}
          />
        )}
        {(route.page === 'cgu' || route.page === 'confidentialite' || route.page === 'mentions-legales') && (
          <PageLegaleVue page={route.page} />
        )}
      </main>
      {!pleinEcran && <PiedDePage />}
    </>
  );
}

/* ------------------------------------------------------------------ En-tête */

function Logo() {
  return (
    <a href="#/" className="logo" aria-label="SIGP — accueil">
      <svg width="34" height="34" viewBox="0 0 32 32" aria-hidden>
        <rect width="32" height="32" rx="8" fill="currentColor" className="logo-fond" />
        <path
          d="M8 12l8-4 8 4-8 4z M8 16l8 4 8-4 M8 20l8 4 8-4"
          fill="none"
          stroke="white"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>
      <span>
        SIGP<small>Patrimoine</small>
      </span>
    </a>
  );
}

function EnTete({ page }: { page: Page }) {
  const [menuOuvert, setMenuOuvert] = useState(false);
  const liens: Array<[Page, string]> = [
    ['fonctionnalites', 'Fonctionnalités'],
    ['mobile', 'Application mobile'],
    ['tarifs', 'Tarifs'],
    ['demo', 'Démo'],
  ];
  return (
    <header className="entete">
      <div className="conteneur entete-ligne">
        <div className="marques">
          <Logo />
          <span className="marques-separateur" aria-hidden />
          <a href="#/" className="marque-editeur" aria-label="Édité par Burinfort SA">
            <img src="/burinfort-sa.png" alt="Burinfort SA" width={113} height={30} />
          </a>
        </div>
        <button
          type="button"
          className="burger"
          aria-label="Menu"
          aria-expanded={menuOuvert}
          onClick={() => setMenuOuvert((v) => !v)}
        >
          <span />
          <span />
          <span />
        </button>
        <nav className={menuOuvert ? 'nav ouverte' : 'nav'} onClick={() => setMenuOuvert(false)}>
          {liens.map(([cible, libelle]) => (
            <a key={cible} href={`#/${cible}`} className={page === cible ? 'actif' : undefined}>
              {libelle}
            </a>
          ))}
          <a href={URL_APPLICATION} className="lien-connexion">
            Se connecter
          </a>
          <a href="#/inscription" className="bouton bouton-primaire bouton-petit">
            Essai gratuit
          </a>
        </nav>
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ Accueil */

const ATOUTS: Array<{ titre: string; texte: string; icone: ReactNode }> = [
  {
    titre: 'SYSCOHADA révisé natif',
    texte:
      'Amortissements linéaires, dégressifs, par composants, plans comptable et fiscal, dérogatoires, et notes 3A, 3C, 3D de la liasse générées automatiquement.',
    icone: <IconeGraphique />,
  },
  {
    titre: 'Inventaire mobile hors connexion',
    texte:
      'Scannez QR codes, codes-barres ou RFID sur le terrain, même sans réseau. Rapprochement automatique : biens conformes, déplacés, manquants, excédentaires.',
    icone: <IconeScan />,
  },
  {
    titre: 'Public et privé',
    texte:
      'Comptabilité-matières conforme à la directive UEMOA pour les administrations, SYSCOHADA pour les entreprises : un seul outil, paramétré pour votre organisation.',
    icone: <IconeBatiment />,
  },
  {
    titre: 'Traçabilité inaltérable',
    texte:
      'Chaque mouvement, PV et écriture est horodaté et chaîné. Séparation des tâches : celui qui saisit ne valide pas. Prêt pour l’audit.',
    icone: <IconeBouclier />,
  },
];

function Accueil({ offres }: { offres: Offre[] }) {
  const essentiel = offres.find((o) => o.code === 'ESSENTIEL');
  return (
    <>
      <section className="hero">
        <div className="hero-halo" aria-hidden />
        <div className="conteneur hero-grille">
          <div className="hero-texte">
            <p className="surtitre">Gestion du patrimoine · Afrique francophone</p>
            <h1>
              Sachez enfin <em>ce que vous possédez</em>, où il se trouve et ce qu’il vaut.
            </h1>
            <p className="chapo">
              SIGP réunit le registre de vos biens, l’inventaire physique par QR code, les amortissements
              SYSCOHADA et la comptabilité-matières dans un seul logiciel en ligne.
            </p>
            <div className="actions">
              <a href="#/inscription" className="bouton bouton-primaire">
                Démarrer l’essai gratuit
              </a>
              <a href="#/demo" className="bouton bouton-secondaire">
                Demander une démo
              </a>
            </div>
            <p className="mention">
              14 jours gratuits · sans carte bancaire
              {essentiel?.prixMensuel ? ` · à partir de ${prix(essentiel.prixMensuel)} HT / mois` : ''}
            </p>
          </div>
          <ApercuAnime />
        </div>
      </section>

      <section className="bande-problemes">
        <div className="conteneur grille-3">
          <p className="bande-intro" data-apparition>
            Ce que SIGP fait disparaître
          </p>
          <Probleme
            rang={0}
            chiffre="Biens fantômes"
            texte="inscrits en comptabilité mais introuvables sur le terrain"
          />
          <Probleme
            rang={1}
            chiffre="Biens orphelins"
            texte="présents dans vos locaux mais jamais immatriculés"
          />
          <Probleme
            rang={2}
            chiffre="Amortissements"
            texte="calculés à la main sur Excel, sources de redressements"
          />
        </div>
      </section>

      <ChiffresCles />

      <CommentCaMarche />

      <section className="section">
        <div className="conteneur">
          <div className="titre-section" data-apparition>
            <p className="surtitre">Pourquoi SIGP</p>
            <h2>Conçu pour les règles comptables et le terrain africains</h2>
          </div>
          <div className="grille-2">
            {ATOUTS.map((a, i) => (
              <article key={a.titre} className="carte-atout" data-apparition style={delai(i)}>
                <div className="icone-atout">{a.icone}</div>
                <h3>{a.titre}</h3>
                <p>{a.texte}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <CircuitDonnee />

      <SectionMobile />

      <section className="section">
        <div className="conteneur">
          <div className="titre-section" data-apparition>
            <p className="surtitre">Tarifs</p>
            <h2>Un prix qui suit la taille de votre parc</h2>
            <p>
              Vous payez selon le nombre de biens gérés, pas selon le nombre de personnes qui les utilisent.
            </p>
          </div>
          <div data-apparition>
            <GrilleOffres offres={offres} periodicite="MENSUELLE" compacte />
          </div>
          <p className="centre">
            <a href="#/tarifs" className="lien-fleche">
              Comparer toutes les offres →
            </a>
          </p>
        </div>
      </section>

      <section className="section section-claire">
        <div className="conteneur bloc-editeur" data-apparition>
          <img
            src="/burinfort-sa.png"
            alt="Burinfort SA — Intégrateur de solutions IT"
            width={240}
            height={64}
          />
          <div>
            <p className="surtitre">L’éditeur</p>
            <h2>Une solution conçue par Burinfort SA</h2>
            <p>
              Intégrateur de solutions IT, Burinfort SA conçoit et fait évoluer SIGP, et accompagne ses
              clients dans le déploiement de la plateforme.
            </p>
            <a href="#/demo" className="lien-fleche">
              Parler à un expert Burinfort →
            </a>
          </div>
        </div>
      </section>

      <AppelFinal />
    </>
  );
}

function Probleme({ chiffre, texte, rang }: { chiffre: string; texte: string; rang: number }) {
  return (
    <div className="probleme" data-apparition style={delai(rang + 1)}>
      <strong>{chiffre}</strong>
      <span>{texte}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ Fonctionnalités */

const MODULES: Array<{ titre: string; points: string[] }> = [
  {
    titre: 'Registre et référentiels',
    points: [
      'Nomenclature alignée sur la classe 2 SYSCOHADA',
      'Localisations multi-niveaux avec coordonnées GPS',
      'Fournisseurs, marques, modèles, contrats et garanties',
      'Import en masse depuis Excel avec rapport de rejets',
    ],
  },
  {
    titre: 'Acquisition et immatriculation',
    points: [
      'Commandes, marchés et réceptions avec PV',
      'Immatriculation automatique, étiquettes QR / codes-barres / RFID',
      'Immobilisations en cours et mise en service',
      'Décomposition en composants',
    ],
  },
  {
    titre: 'Affectations et mouvements',
    points: [
      'Affectation à un agent, un service ou un site avec PV signé',
      'Transferts, prêts avec relances, restitutions',
      'Attestation de non-détention',
      'Portail détenteur en libre-service',
    ],
  },
  {
    titre: 'Inventaire physique',
    points: [
      'Campagnes générales, tournantes ou inopinées',
      'Application mobile hors connexion',
      'Rapprochement théorique / physique automatique',
      'PV d’inventaire et traitement des écarts',
    ],
  },
  {
    titre: 'Comptabilité et fiscalité',
    points: [
      'Amortissements linéaire, dégressif, unités d’œuvre, composants',
      'Plans comptable et fiscal, amortissements dérogatoires',
      'Liasse SYSCOHADA : notes 3A, 3C, 3D',
      'Export des écritures FEC (Sage) et CSV, clôtures',
    ],
  },
  {
    titre: 'Réforme et sorties',
    points: [
      'Propositions de réforme et commission',
      'Cession, enchères, don, destruction, mise au rebut',
      'Calcul automatique des plus et moins-values',
      'Déclarations de perte et de vol',
    ],
  },
  {
    titre: 'Maintenance (GMAO)',
    points: [
      'Ordres de travail et plans préventifs',
      'Pièces détachées, coûts et TCO par bien',
      'Indicateurs MTBF / MTTR',
      'Contrats de maintenance et échéances',
    ],
  },
  {
    titre: 'Flotte, immobilier, assurances',
    points: [
      'Véhicules : carburant, sinistres, infractions, missions',
      'Immeubles : baux, loyers, occupations, contentieux fonciers',
      'Polices d’assurance et sinistres rattachés aux biens',
      'Consolidation multi-entités',
    ],
  },
];

function Fonctionnalites() {
  return (
    <>
      <section className="section entete-page">
        <div className="conteneur titre-section" data-apparition>
          <p className="surtitre">Fonctionnalités</p>
          <h1>Tout le cycle de vie du bien, de la commande à la sortie</h1>
          <p>
            Planification, acquisition, immatriculation, affectation, maintenance, inventaire, valorisation,
            réforme. Chaque étape alimente automatiquement la comptabilité.
          </p>
        </div>
      </section>
      <section className="section">
        <div className="conteneur grille-modules">
          {MODULES.map((m, i) => (
            <article key={m.titre} className="carte-module" data-apparition style={delai(i % 4)}>
              <h3>{m.titre}</h3>
              <ul className="liste-coches">
                {m.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>
      <section className="section section-claire">
        <div className="conteneur grille-2 securite">
          <div>
            <p className="surtitre">Sécurité</p>
            <h2>Vos données isolées, chiffrées et auditables</h2>
            <p>
              Chaque client dispose d’un espace cloisonné au niveau de la base de données. Les accès sont
              tracés, les écritures validées sont immuables, et la réversibilité est garantie : export complet
              de vos données et documents à tout moment.
            </p>
          </div>
          <ul className="liste-coches">
            <li>Authentification unique (SSO) et double authentification</li>
            <li>Droits par rôle, entité, site et seuil de montant</li>
            <li>Séparation des tâches : saisie ≠ validation</li>
            <li>Piste d’audit horodatée et chaînée</li>
            <li>Hébergement dédié ou national sur l’offre sur devis</li>
          </ul>
        </div>
      </section>
      <AppelFinal />
    </>
  );
}

/* ------------------------------------------------------------------ Tarifs */

/** Ce que fait gagner le paiement à l'année : « 2 mois offerts », « -12 % », ou rien. */
function economieAnnuelle(o: Offre | undefined): string | null {
  if (!o?.prixMensuel || !o.prixAnnuel) return null;
  const mois = 12 - o.prixAnnuel / o.prixMensuel;
  if (mois <= 0) return null;
  if (Number.isInteger(mois)) return `${mois} mois offert${mois > 1 ? 's' : ''}`;
  const pourcent = Math.floor((mois / 12) * 100);
  return pourcent > 0 ? `-${pourcent} %` : null;
}

function Bascule({
  valeur,
  onChange,
  offres,
}: {
  valeur: Periodicite;
  onChange: (p: Periodicite) => void;
  offres: Offre[];
}) {
  // L'avantage n'est annoncé que s'il vaut pour toutes les offres affichées.
  const economies = new Set(offres.filter((o) => !o.surDevis).map(economieAnnuelle));
  const cadeau = economies.size === 1 ? [...economies][0] : null;
  return (
    <div className="bascule" role="radiogroup" aria-label="Périodicité de facturation">
      {(['MENSUELLE', 'ANNUELLE'] as const).map((p) => (
        <button
          key={p}
          type="button"
          role="radio"
          aria-checked={valeur === p}
          className={valeur === p ? 'actif' : undefined}
          onClick={() => onChange(p)}
        >
          {p === 'MENSUELLE' ? 'Mensuel' : 'Annuel'}
          {p === 'ANNUELLE' && cadeau && <span className="badge-eco">{cadeau}</span>}
        </button>
      ))}
    </div>
  );
}

function GrilleOffres({
  offres,
  periodicite,
  compacte = false,
}: {
  offres: Offre[];
  periodicite: Periodicite;
  compacte?: boolean;
}) {
  const [particulier, setParticulier] = useState(false);
  if (offres.length === 0) {
    return (
      <div className="grille-offres squelette" aria-busy="true">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="carte-offre" />
        ))}
      </div>
    );
  }
  const visibles = offres.filter((o) => o.clientele.includes('PARTICULIER') === particulier);
  return (
    <>
      <div className="bascule bascule-clientele" role="radiogroup" aria-label="Vous êtes">
        {[false, true].map((p) => (
          <button
            key={String(p)}
            type="button"
            role="radio"
            aria-checked={particulier === p}
            className={particulier === p ? 'actif' : undefined}
            onClick={() => setParticulier(p)}
          >
            {p ? 'Particuliers' : 'Entreprises et organisations'}
          </button>
        ))}
      </div>
      <div className={particulier ? 'grille-offres grille-particulier' : 'grille-offres'}>
        {visibles.map((o) => {
          const montant = periodicite === 'ANNUELLE' ? o.prixAnnuel : o.prixMensuel;
          return (
            <article key={o.code} className={o.miseEnAvant ? 'carte-offre en-avant' : 'carte-offre'}>
              {o.miseEnAvant && <span className="ruban">Le plus choisi</span>}
              <h3>{o.libelle}</h3>
              <p className="accroche">{o.accroche}</p>
              <div className="montant">
                {o.surDevis || montant === null ? (
                  <strong>Sur devis</strong>
                ) : (
                  <>
                    <strong>{nombre(montant)}</strong>
                    <span>FCFA HT / {periodicite === 'ANNUELLE' ? 'an' : 'mois'}</span>
                  </>
                )}
              </div>
              {!o.surDevis && periodicite === 'ANNUELLE' && o.prixMensuel !== null && (
                <p className="equivalent">soit {prix(Math.round((o.prixAnnuel ?? 0) / 12))} / mois</p>
              )}
              {o.surDevis ? (
                <a href={`#/demo?offre=${o.code}`} className="bouton bouton-secondaire bouton-large">
                  Nous contacter
                </a>
              ) : (
                <a
                  href={`#/inscription?offre=${o.code}&periodicite=${periodicite}`}
                  className={`bouton bouton-large ${o.miseEnAvant ? 'bouton-primaire' : 'bouton-secondaire'}`}
                >
                  Essayer 14 jours
                </a>
              )}
              <ul className="liste-coches">
                {(compacte ? o.avantages.slice(0, 4) : o.avantages).map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>
    </>
  );
}

const LIGNES_COMPARAISON: Array<[string, (o: Offre) => string | boolean]> = [
  [
    'Biens gérés',
    (o) => (o.plafondBiens ? `${nombre(o.plafondBiens)}` : o.surDevis ? 'Au-delà de 100 000' : 'Illimité'),
  ],
  ['Utilisateurs', (o) => (o.plafondUtilisateurs ? `${o.plafondUtilisateurs}` : 'Illimités')],
  ['Entités (sociétés, administrations)', (o) => (o.plafondEntites ? `${o.plafondEntites}` : 'Illimitées')],
  ['Inventaire mobile hors connexion', (o) => o.modules.includes('INVENTAIRE')],
  ['Amortissements et liasse SYSCOHADA', (o) => o.modules.includes('COMPTABILITE')],
  ['Export comptable FEC / CSV', (o) => o.modules.includes('COMPTABILITE')],
  ['Réforme et cessions', (o) => o.modules.includes('SORTIE')],
  ['Maintenance (GMAO)', (o) => o.modules.includes('MAINTENANCE')],
  ['Flotte automobile', (o) => o.modules.includes('FLOTTE')],
  ['Immobilier et baux', (o) => o.modules.includes('IMMOBILIER')],
  ['Assurances et sinistres', (o) => o.modules.includes('ASSURANCE')],
  ['API et connecteur BI', (o) => o.modules.includes('API_BI')],
  ['Comptabilité-matières (UEMOA)', (o) => o.modules.includes('COMPTABILITE_MATIERES')],
];

const FAQ: Array<[string, string]> = [
  [
    'L’essai gratuit m’engage-t-il ?',
    'Non. 14 jours sur l’offre choisie, sans carte bancaire. À la fin de l’essai, vous choisissez de souscrire ou non.',
  ],
  [
    'Comment se compte le nombre de biens ?',
    'Ce sont les biens actifs de votre registre. Les biens sortis (cédés, réformés) ne sont plus comptés.',
  ],
  [
    'Comment payer ?',
    'Par Mobile Money via Jèko, prestataire agréé par la BCEAO : Wave, Orange Money, MTN Mobile Money, Moov Money ou Djamo. Pour l’offre sur devis, le règlement par virement ou bon de commande est prévu au contrat.',
  ],
  [
    'Puis-je changer d’offre ?',
    'Oui. La montée en gamme est immédiate : les jours restants de votre période en cours sont déduits, au prorata, de la nouvelle facture. Le passage à une offre inférieure se fait à l’échéance, si votre utilisation respecte ses plafonds.',
  ],
  [
    'Mes données m’appartiennent-elles ?',
    'Oui. Vous pouvez exporter l’intégralité de vos données et documents (CSV, JSON, PDF) à tout moment, y compris après résiliation.',
  ],
  [
    'Les prix sont-ils HT ?',
    'Oui, les prix affichés sont hors taxes, en francs CFA. La TVA applicable dans votre pays s’ajoute à la facture.',
  ],
];

function Tarifs({ offres, erreur }: { offres: Offre[]; erreur: string | null }) {
  const [periodicite, setPeriodicite] = useState<Periodicite>('MENSUELLE');
  const professionnelles = offres.filter((o) => !o.clientele.includes('PARTICULIER'));
  return (
    <>
      <section className="section entete-page">
        <div className="conteneur titre-section" data-apparition>
          <p className="surtitre">Tarifs</p>
          <h1>Des offres simples, en francs CFA</h1>
          <p>
            Le prix dépend du nombre de biens que vous gérez. Tous les plans incluent l’hébergement, les mises
            à jour et le support.
          </p>
          <Bascule valeur={periodicite} onChange={setPeriodicite} offres={offres} />
        </div>
      </section>
      <section className="section section-serree">
        <div className="conteneur">
          {erreur ? (
            <p className="alerte">{erreur}</p>
          ) : (
            <GrilleOffres offres={offres} periodicite={periodicite} />
          )}
        </div>
      </section>
      {offres.length > 0 && (
        <section className="section">
          <div className="conteneur">
            <h2 className="centre">Comparer les offres pour entreprises et organisations</h2>
            <div className="tableau-defilant">
              <table className="comparaison">
                <thead>
                  <tr>
                    <th scope="col">Fonctionnalité</th>
                    {professionnelles.map((o) => (
                      <th key={o.code} scope="col" className={o.miseEnAvant ? 'en-avant' : undefined}>
                        {o.libelle}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {LIGNES_COMPARAISON.map(([libelle, valeur]) => (
                    <tr key={libelle}>
                      <th scope="row">{libelle}</th>
                      {professionnelles.map((o) => {
                        const v = valeur(o);
                        return (
                          <td key={o.code} className={o.miseEnAvant ? 'en-avant' : undefined}>
                            {v === true ? (
                              <span className="coche" aria-label="Inclus">
                                ✓
                              </span>
                            ) : v === false ? (
                              <span className="tiret" aria-label="Non inclus">
                                —
                              </span>
                            ) : (
                              v
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
      <section className="section section-claire">
        <div className="conteneur etroit">
          <h2 className="centre">Questions fréquentes</h2>
          <div className="faq">
            {FAQ.map(([q, r]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{r}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
      <AppelFinal />
    </>
  );
}

/* ------------------------------------------------------------------ Formulaires */

function Champ({
  libelle,
  erreur,
  aide,
  children,
}: {
  libelle: string;
  erreur?: string | undefined;
  aide?: string;
  children: ReactNode;
}) {
  return (
    <label className={erreur ? 'champ en-erreur' : 'champ'}>
      <span className="libelle">{libelle}</span>
      {children}
      {erreur ? (
        <span className="message-erreur">{erreur}</span>
      ) : aide ? (
        <span className="aide">{aide}</span>
      ) : null}
    </label>
  );
}

/** Activation d'un compte invité (#/activation?identifiant=…&jeton=…) : l'invité choisit son mot de passe. */
/** Mot de passe choisi : on peut l'afficher, et les règles se cochent pendant la saisie. */
function ChampMotDePasse({
  valeur,
  onChange,
  erreur,
}: {
  valeur: string;
  onChange: (v: string) => void;
  erreur?: string | undefined;
}) {
  const [visible, setVisible] = useState(false);
  const regles: Array<[string, boolean]> = [
    ['12 caractères', valeur.length >= 12],
    ['une lettre', /[A-Za-z]/.test(valeur)],
    ['un chiffre', /[0-9]/.test(valeur)],
  ];
  return (
    <div className="mot-de-passe">
      <Champ libelle="Mot de passe" erreur={erreur}>
        <input
          name="motDePasse"
          type={visible ? 'text' : 'password'}
          value={valeur}
          onChange={(e) => onChange(e.target.value)}
          required
          minLength={12}
          autoComplete="new-password"
        />
      </Champ>
      <button type="button" className="lien-bouton" onClick={() => setVisible((v) => !v)}>
        {visible ? 'Cacher' : 'Afficher'}
      </button>
      <ul className="regles" aria-label="Le mot de passe doit avoir">
        {regles.map(([texte, ok]) => (
          <li key={texte} className={ok ? 'ok' : undefined}>
            <span aria-hidden>{ok ? '✓' : '○'}</span> {texte}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Activation({ identifiant, jeton }: { identifiant: string; jeton: string }) {
  const [motDePasse, setMotDePasse] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [active, setActive] = useState(false);

  async function soumettre(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    if (motDePasse.length < 12 || !/[A-Za-z]/.test(motDePasse) || !/[0-9]/.test(motDePasse)) {
      setErreur('Le mot de passe doit contenir au moins 12 caractères, avec des lettres et des chiffres.');
      return;
    }
    if (motDePasse !== confirmation) {
      setErreur('La confirmation ne correspond pas au mot de passe.');
      return;
    }
    setEnvoi(true);
    try {
      await api.activerCompte({ identifiant, jeton, motDePasse, confirmation });
      setActive(true);
      window.scrollTo({ top: 0 });
    } catch (err) {
      setErreur(err instanceof Error ? err.message : 'Activation impossible pour le moment.');
    } finally {
      setEnvoi(false);
    }
  }

  if (!identifiant || !jeton) {
    return (
      <CadreConnexion logo={<Logo />}>
        <div className="cadre-message">
          <h1>Lien d’activation incomplet</h1>
          <p>
            Ouvrez le lien reçu par e-mail tel quel, ou demandez une nouvelle invitation à votre
            administrateur.
          </p>
        </div>
      </CadreConnexion>
    );
  }

  if (active) {
    return (
      <CadreConnexion logo={<Logo />}>
        <div className="cadre-message">
          <div className="icone-succes" aria-hidden>
            ✓
          </div>
          <h1>Votre compte est activé</h1>
          <p>
            Connectez-vous avec l’identifiant <strong>{identifiant}</strong> et le mot de passe que vous venez
            de choisir.
          </p>
          <a href={URL_APPLICATION} className="bouton bouton-primaire bouton-large">
            Se connecter à SIGP
          </a>
        </div>
      </CadreConnexion>
    );
  }

  return (
    <CadreConnexion logo={<Logo />}>
      <form className="formulaire" onSubmit={(e) => void soumettre(e)} noValidate>
        <p className="surtitre">Invitation</p>
        <h1>Activez votre compte SIGP</h1>
        <p className="chapo">
          Choisissez votre mot de passe. Vous l’utiliserez sur le web et sur l’application mobile.
        </p>
        {erreur && (
          <p className="alerte" role="alert">
            {erreur}
          </p>
        )}
        <Champ libelle="Identifiant de connexion">
          <input name="identifiant" value={identifiant} readOnly />
        </Champ>
        <ChampMotDePasse valeur={motDePasse} onChange={setMotDePasse} />
        <Champ libelle="Confirmation du mot de passe">
          <input
            name="confirmation"
            type="password"
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
            required
            minLength={12}
            autoComplete="new-password"
          />
        </Champ>
        <button type="submit" className="bouton bouton-primaire bouton-large" disabled={envoi}>
          {envoi ? 'Activation…' : 'Activer mon compte'}
        </button>
      </form>
    </CadreConnexion>
  );
}

function erreursParChamp(e: unknown): Record<string, string> {
  if (!(e instanceof ErreurApi)) return {};
  return Object.fromEntries(e.champs.map((c) => [c.champ, c.message]));
}

const TYPES_CLIENT = [
  { code: 'PARTICULIER', titre: 'Un particulier', sous: 'Mes biens et ceux de ma famille' },
  { code: 'PRIVE', titre: 'Une entreprise', sous: 'Société, commerce, indépendant' },
  { code: 'PUBLIC', titre: 'Une organisation', sous: 'Administration, association, ONG' },
] as const;

const CHAMPS_ETAPE_1 = ['typeOrganisation', 'organisation', 'pays', 'offre', 'periodicite'];

/** Choix déjà faits, gardés pendant l'aller-retour chez Google ou Microsoft (jamais le mot de passe). */
const CLE_BROUILLON = 'sigp-inscription';

function ecrireBrouillon(v: Record<string, string>): void {
  const garde = [...CHAMPS_ETAPE_1, 'telephone'].map((c) => [c, v[c] ?? '']);
  sessionStorage.setItem(CLE_BROUILLON, JSON.stringify(Object.fromEntries(garde)));
}

function lireBrouillon(): Record<string, string> {
  try {
    return JSON.parse(sessionStorage.getItem(CLE_BROUILLON) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

/** Toujours montrés ; celui qui n'est pas encore en service porte la mention « Bientôt ». */
const FOURNISSEURS: Fournisseur[] = ['google', 'microsoft'];

function LogoFournisseur({ fournisseur }: { fournisseur: Fournisseur }) {
  return fournisseur === 'google' ? (
    <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden>
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59a14.5 14.5 0 0 1 0-9.18l-7.98-6.19a24 24 0 0 0 0 21.56l7.98-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  ) : (
    <svg viewBox="0 0 21 21" width="20" height="20" aria-hidden>
      <path fill="#f25022" d="M0 0h10v10H0z" />
      <path fill="#7fba00" d="M11 0h10v10H11z" />
      <path fill="#00a4ef" d="M0 11h10v10H0z" />
      <path fill="#ffb900" d="M11 11h10v10H11z" />
    </svg>
  );
}

function Inscription({
  offres,
  offreInitiale,
  periodiciteInitiale,
  jeton,
}: {
  offres: Offre[];
  offreInitiale: string | null;
  periodiciteInitiale: string | null;
  /** Retour de Google ou Microsoft : compte déjà prouvé. */
  jeton: string | null;
}) {
  const [pays, setPays] = useState<Pays[]>([]);
  const [valeurs, setValeurs] = useState({
    organisation: '',
    typeOrganisation: offreInitiale?.toUpperCase() === 'PARTICULIER' ? 'PARTICULIER' : 'PRIVE',
    pays: 'CI',
    prenom: '',
    nom: '',
    email: '',
    telephone: '',
    offre: (offreInitiale ?? 'PROFESSIONNEL').toUpperCase(),
    periodicite: periodiciteInitiale === 'ANNUELLE' ? 'ANNUELLE' : 'MENSUELLE',
    motDePasse: '',
    siteWeb: '',
    ...(jeton ? lireBrouillon() : {}),
  });
  /** Comptes extérieurs en service ; null tant que l'API n'a pas répondu. */
  const [fournisseurs, setFournisseurs] = useState<Fournisseur[] | null>(null);
  /** Adresse prouvée : ni e-mail ni mot de passe à saisir. */
  const [compte, setCompte] = useState<string | null>(null);
  const [etape, setEtape] = useState<1 | 2>(1);
  const [accepte, setAccepte] = useState(false);
  const [erreurs, setErreurs] = useState<Record<string, string>>({});
  const [erreurGenerale, setErreurGenerale] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [resultat, setResultat] = useState<ResultatInscription | null>(null);

  useEffect(() => {
    api
      .pays()
      .then(setPays)
      .catch(() => undefined);
    api
      .connexions()
      .then((c) => setFournisseurs(c.fournisseurs))
      .catch(() => setFournisseurs([]));
  }, []);

  useEffect(() => {
    if (!jeton) return;
    api
      .compte(jeton)
      .then((c) => {
        setCompte(c.email);
        setValeurs((v) => ({ ...v, prenom: v.prenom || c.prenom, nom: v.nom || c.nom, email: c.email }));
      })
      .catch((e) => setErreurGenerale(e instanceof Error ? e.message : 'Recommencez la connexion.'));
  }, [jeton]);

  function continuerAvec(f: Fournisseur) {
    ecrireBrouillon(valeurs);
    window.location.href = `${URL_APPLICATION}/auth/connexion?force=1&origine=inscription&fournisseur=${f}`;
  }

  const particulier = valeurs.typeOrganisation === 'PARTICULIER';
  const souscriptibles = useMemo(
    () => offres.filter((o) => !o.surDevis && o.clientele.includes(valeurs.typeOrganisation)),
    [offres, valeurs.typeOrganisation],
  );
  const offre =
    souscriptibles.find((o) => o.code === valeurs.offre) ?? souscriptibles[1] ?? souscriptibles[0];
  const maj = (champ: keyof typeof valeurs) => (e: { target: { value: string } }) =>
    setValeurs((v) => ({ ...v, [champ]: e.target.value }));

  async function soumettre(e: FormEvent) {
    e.preventDefault();
    setErreurs({});
    setErreurGenerale(null);
    if (etape === 1) {
      if (!particulier && valeurs.organisation.trim().length < 2) {
        setErreurs({ organisation: 'Indiquez le nom.' });
        return;
      }
      setEtape(2);
      window.scrollTo({ top: 0 });
      return;
    }
    setEnvoi(true);
    try {
      const r = await api.inscrire({
        ...valeurs,
        offre: offre?.code ?? valeurs.offre,
        telephone: valeurs.telephone || undefined,
        accepteConditions: accepte,
        ...(compte ? { jeton } : {}),
      });
      setResultat(r);
      window.scrollTo({ top: 0 });
    } catch (err) {
      const champs = erreursParChamp(err);
      setErreurs(champs);
      // L'erreur porte sur la première étape : on y revient pour la montrer.
      if (CHAMPS_ETAPE_1.some((c) => champs[c])) setEtape(1);
      setErreurGenerale(err instanceof Error ? err.message : 'Inscription impossible pour le moment.');
    } finally {
      setEnvoi(false);
    }
  }

  if (resultat) {
    return (
      <CadreConnexion logo={<Logo />}>
        <div className="cadre-message">
          <div className="icone-succes" aria-hidden>
            ✓
          </div>
          <h1>Votre espace est prêt</h1>
          <p>
            Bienvenue sur SIGP. Votre essai de l’offre <strong>{offre?.libelle}</strong> est actif jusqu’au{' '}
            <strong>
              {new Date(resultat.finEssai).toLocaleDateString('fr-FR', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })}
            </strong>
            .
          </p>
          <dl className="recap">
            <div>
              <dt>Identifiant de connexion</dt>
              <dd>{resultat.identifiant}</dd>
            </div>
            <div>
              <dt>Code client</dt>
              <dd>
                <code>{resultat.codeClient}</code>
              </dd>
            </div>
          </dl>
          <a href={URL_APPLICATION} className="bouton bouton-primaire bouton-large">
            Accéder à mon espace
          </a>
          <p className="mention">
            {compte
              ? 'Connectez-vous avec le même bouton Google ou Microsoft. Pour l’application mobile d’inventaire, choisissez un mot de passe avec « Mot de passe oublié ? ».'
              : 'À votre première connexion, nous vous enverrons un lien pour confirmer votre adresse e-mail.'}{' '}
            Conservez votre code client : il vous sera demandé par le support.
          </p>
        </div>
      </CadreConnexion>
    );
  }

  return (
    <CadreConnexion logo={<Logo />}>
      <form className="formulaire" onSubmit={(e) => void soumettre(e)} noValidate>
        <div>
          <h1>Créez votre espace</h1>
          <p className="cadre-chapo">Essai gratuit 14 jours, sans carte bancaire.</p>
        </div>
        {compte ? (
          <p className="compte-prouve">
            <span aria-hidden>✓</span> Compte <strong>{compte}</strong> reconnu. Complétez votre espace.
          </p>
        ) : (
          etape === 1 &&
          fournisseurs && (
            <div className="fournisseurs">
              {FOURNISSEURS.map((f) => {
                const nom = f === 'google' ? 'Google' : 'Microsoft';
                const pret = fournisseurs.includes(f);
                return (
                  <button key={f} type="button" disabled={!pret} onClick={() => continuerAvec(f)}>
                    <LogoFournisseur fournisseur={f} />
                    {pret ? `S’inscrire avec ${nom}` : nom}
                    {!pret && <small>Bientôt</small>}
                  </button>
                );
              })}
              <p className="ou">ou avec votre e-mail</p>
            </div>
          )
        )}
        <ol className="etapes-inscription">
          <li className={etape === 2 ? 'faite' : 'active'} aria-current={etape === 1 ? 'step' : undefined}>
            <span>{etape === 2 ? '✓' : 1}</span> Votre espace
          </li>
          <li className={etape === 2 ? 'active' : undefined} aria-current={etape === 2 ? 'step' : undefined}>
            <span>2</span> Votre compte
          </li>
        </ol>
        {erreurGenerale && (
          <p className="alerte" role="alert">
            {erreurGenerale}
          </p>
        )}
        {etape === 1 && (
          <fieldset key="espace" className="etape-inscription">
            <legend>Vous êtes</legend>
            <div className="choix-type" role="radiogroup" aria-label="Vous êtes">
              {TYPES_CLIENT.map((c) => (
                <label key={c.code} className={valeurs.typeOrganisation === c.code ? 'actif' : undefined}>
                  <input
                    type="radio"
                    name="typeOrganisation"
                    value={c.code}
                    checked={valeurs.typeOrganisation === c.code}
                    onChange={maj('typeOrganisation')}
                  />
                  <span>
                    <strong>{c.titre}</strong>
                    <small>{c.sous}</small>
                  </span>
                </label>
              ))}
            </div>
            {erreurs['typeOrganisation'] && <p className="alerte">{erreurs['typeOrganisation']}</p>}
            {!particulier && (
              <Champ
                libelle={
                  valeurs.typeOrganisation === 'PUBLIC' ? 'Nom de l’organisation' : 'Nom de l’entreprise'
                }
                erreur={erreurs['organisation']}
              >
                <input
                  name="organisation"
                  value={valeurs.organisation}
                  onChange={maj('organisation')}
                  required
                  maxLength={150}
                  autoComplete="organization"
                />
              </Champ>
            )}
            <div className={particulier ? undefined : 'deux-colonnes'}>
              <Champ libelle="Pays" erreur={erreurs['pays']} aide="Autre pays ? Demandez une démo.">
                <select name="pays" value={valeurs.pays} onChange={maj('pays')}>
                  {(pays.length ? pays : [{ code: 'CI', libelle: 'Côte d’Ivoire', devise: 'XOF' }]).map(
                    (p) => (
                      <option key={p.code} value={p.code}>
                        {p.libelle}
                      </option>
                    ),
                  )}
                </select>
              </Champ>
              {!particulier && (
                <Champ libelle="Offre" erreur={erreurs['offre']}>
                  <select name="offre" value={offre?.code ?? valeurs.offre} onChange={maj('offre')}>
                    {souscriptibles.map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.libelle}
                      </option>
                    ))}
                  </select>
                </Champ>
              )}
            </div>
            <Champ libelle="Facturation" erreur={erreurs['periodicite']}>
              <select name="periodicite" value={valeurs.periodicite} onChange={maj('periodicite')}>
                <option value="MENSUELLE">Mensuelle</option>
                <option value="ANNUELLE">
                  Annuelle{economieAnnuelle(offre) && ` (${economieAnnuelle(offre)})`}
                </option>
              </select>
            </Champ>
            {offre && (
              <details className="resume-offre">
                <summary>
                  <span>Offre {offre.libelle}</span>
                  <strong>
                    {valeurs.periodicite === 'ANNUELLE'
                      ? `${prix(offre.prixAnnuel ?? 0)} / an`
                      : `${prix(offre.prixMensuel ?? 0)} / mois`}
                  </strong>
                </summary>
                <ul className="liste-coches">
                  {offre.avantages.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
                <p className="mention">Aucun prélèvement pendant l’essai. Prix HT.</p>
              </details>
            )}
          </fieldset>
        )}
        {etape === 2 && (
          <fieldset key="compte" className="etape-inscription">
            <legend>{particulier ? 'Vous' : 'Votre compte administrateur'}</legend>
            <div className="deux-colonnes">
              <Champ libelle="Prénom" erreur={erreurs['prenom']}>
                <input
                  name="prenom"
                  value={valeurs.prenom}
                  onChange={maj('prenom')}
                  required
                  maxLength={80}
                  autoComplete="given-name"
                />
              </Champ>
              <Champ libelle="Nom" erreur={erreurs['nom']}>
                <input
                  name="nom"
                  value={valeurs.nom}
                  onChange={maj('nom')}
                  required
                  maxLength={80}
                  autoComplete="family-name"
                />
              </Champ>
            </div>
            {!compte && (
              <Champ
                libelle={particulier ? 'E-mail' : 'E-mail professionnel'}
                erreur={erreurs['email']}
                aide="Ce sera votre identifiant de connexion."
              >
                <input
                  name="email"
                  type="email"
                  value={valeurs.email}
                  onChange={maj('email')}
                  required
                  maxLength={200}
                  autoComplete="email"
                />
              </Champ>
            )}
            <Champ libelle="Téléphone (facultatif)" erreur={erreurs['telephone']}>
              <input
                name="telephone"
                type="tel"
                value={valeurs.telephone}
                onChange={maj('telephone')}
                maxLength={30}
                autoComplete="tel"
                placeholder="+225 07 00 00 00 00"
              />
            </Champ>
            {!compte && (
              <ChampMotDePasse
                valeur={valeurs.motDePasse}
                onChange={(v) => setValeurs((x) => ({ ...x, motDePasse: v }))}
                erreur={erreurs['motDePasse']}
              />
            )}

            {/* Champ piège anti-robots : invisible pour les humains. */}
            <input
              className="piege"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden
              name="siteWeb"
              value={valeurs.siteWeb}
              onChange={maj('siteWeb')}
            />
            <label className={erreurs['accepteConditions'] ? 'case en-erreur' : 'case'}>
              <input
                type="checkbox"
                name="accepteConditions"
                checked={accepte}
                onChange={(e) => setAccepte(e.target.checked)}
              />
              <span>
                J’accepte les{' '}
                <a href="#/cgu" target="_blank" rel="noopener">
                  conditions générales d’utilisation et de vente
                </a>{' '}
                et la{' '}
                <a href="#/confidentialite" target="_blank" rel="noopener">
                  politique de confidentialité
                </a>
                .
              </span>
            </label>
          </fieldset>
        )}
        <div className="actions-inscription">
          {etape === 2 && (
            <button type="button" className="bouton bouton-secondaire" onClick={() => setEtape(1)}>
              Retour
            </button>
          )}
          <button type="submit" className="bouton bouton-primaire" disabled={envoi}>
            {etape === 1
              ? 'Continuer'
              : envoi
                ? 'Création de votre espace…'
                : 'Créer mon espace gratuitement'}
          </button>
        </div>
        <p className="mention centre">
          Déjà client ? <a href={URL_APPLICATION}>Se connecter</a>
        </p>
      </form>
    </CadreConnexion>
  );
}

function Demo({ offreInitiale }: { offreInitiale: string | null }) {
  const [valeurs, setValeurs] = useState({
    nom: '',
    organisation: '',
    email: '',
    telephone: '',
    pays: '',
    nombreBiens: '',
    message: '',
    siteWeb: '',
  });
  const [erreurs, setErreurs] = useState<Record<string, string>>({});
  const [erreurGenerale, setErreurGenerale] = useState<string | null>(null);
  const [envoye, setEnvoye] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const maj = (champ: keyof typeof valeurs) => (e: { target: { value: string } }) =>
    setValeurs((v) => ({ ...v, [champ]: e.target.value }));

  async function soumettre(e: FormEvent) {
    e.preventDefault();
    setErreurs({});
    setErreurGenerale(null);
    setEnvoi(true);
    try {
      await api.demanderDemo({ ...valeurs, offre: offreInitiale ?? undefined });
      setEnvoye(true);
    } catch (err) {
      setErreurs(erreursParChamp(err));
      setErreurGenerale(err instanceof Error ? err.message : 'Envoi impossible pour le moment.');
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <section className="section">
      <div className="conteneur grille-inscription">
        <div className="colonne-argument">
          <p className="surtitre">Démonstration</p>
          <h1>Voyons ensemble votre patrimoine</h1>
          <p className="chapo">
            30 minutes en visioconférence avec un expert : votre contexte, vos volumes, vos contraintes
            réglementaires, et une démonstration sur des cas proches des vôtres.
          </p>
          <ul className="liste-coches">
            <li>Administrations : comptabilité-matières, bilan d’ouverture, hébergement souverain</li>
            <li>Groupes : multi-sociétés, consolidation, intégration à votre ERP</li>
            <li>Reprise de vos fichiers existants et plan de déploiement</li>
          </ul>
        </div>
        {envoye ? (
          <div className="carte-formulaire carte-succes">
            <div className="icone-succes" aria-hidden>
              ✓
            </div>
            <h2>Demande reçue</h2>
            <p>Merci. Un conseiller vous recontacte sous un jour ouvré pour convenir d’un créneau.</p>
            <a href="#/" className="bouton bouton-secondaire">
              Retour à l’accueil
            </a>
          </div>
        ) : (
          <form className="formulaire carte-formulaire" onSubmit={(e) => void soumettre(e)} noValidate>
            {erreurGenerale && (
              <p className="alerte" role="alert">
                {erreurGenerale}
              </p>
            )}
            <div className="deux-colonnes">
              <Champ libelle="Nom complet" erreur={erreurs['nom']}>
                <input name="nom" value={valeurs.nom} onChange={maj('nom')} required autoComplete="name" />
              </Champ>
              <Champ libelle="Organisation" erreur={erreurs['organisation']}>
                <input
                  name="organisation"
                  value={valeurs.organisation}
                  onChange={maj('organisation')}
                  required
                  autoComplete="organization"
                />
              </Champ>
            </div>
            <div className="deux-colonnes">
              <Champ libelle="E-mail" erreur={erreurs['email']}>
                <input
                  name="email"
                  type="email"
                  value={valeurs.email}
                  onChange={maj('email')}
                  required
                  autoComplete="email"
                />
              </Champ>
              <Champ libelle="Téléphone" erreur={erreurs['telephone']}>
                <input
                  name="telephone"
                  type="tel"
                  value={valeurs.telephone}
                  onChange={maj('telephone')}
                  autoComplete="tel"
                />
              </Champ>
            </div>
            <div className="deux-colonnes">
              <Champ libelle="Pays (code ISO, ex. CM)" erreur={erreurs['pays']}>
                <input
                  name="pays"
                  value={valeurs.pays}
                  onChange={maj('pays')}
                  maxLength={2}
                  placeholder="CI"
                />
              </Champ>
              <Champ libelle="Nombre de biens (estimation)" erreur={erreurs['nombreBiens']}>
                <select name="nombreBiens" value={valeurs.nombreBiens} onChange={maj('nombreBiens')}>
                  <option value="">—</option>
                  <option>Moins de 1 000</option>
                  <option>1 000 à 10 000</option>
                  <option>10 000 à 100 000</option>
                  <option>Plus de 100 000</option>
                </select>
              </Champ>
            </div>
            <Champ libelle="Votre besoin (facultatif)" erreur={erreurs['message']}>
              <textarea
                name="message"
                rows={4}
                value={valeurs.message}
                onChange={maj('message')}
                maxLength={2000}
              />
            </Champ>
            <input
              className="piege"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden
              name="siteWeb"
              value={valeurs.siteWeb}
              onChange={maj('siteWeb')}
            />
            <button type="submit" className="bouton bouton-primaire bouton-large" disabled={envoi}>
              {envoi ? 'Envoi…' : 'Demander ma démo'}
            </button>
          </form>
        )}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ Communs */

function AppelFinal() {
  return (
    <section className="appel-final">
      <div className="conteneur appel-ligne">
        <div>
          <h2>Prêt à fiabiliser votre patrimoine ?</h2>
          <p>Créez votre espace en 2 minutes et importez vos premiers biens dès aujourd’hui.</p>
        </div>
        <div className="actions">
          <a href="#/inscription" className="bouton bouton-blanc">
            Démarrer l’essai gratuit
          </a>
          <a href="#/demo" className="bouton bouton-contour">
            Parler à un expert
          </a>
        </div>
      </div>
    </section>
  );
}

function PiedDePage() {
  return (
    <footer className="pied">
      <div className="conteneur pied-grille">
        <div>
          <Logo />
          <p>Le logiciel de gestion du patrimoine et des immobilisations pour l’Afrique francophone.</p>
          <div className="pied-editeur">
            <span>Une solution éditée par</span>
            <img
              src="/burinfort-sa.png"
              alt="Burinfort SA — Intégrateur de solutions IT"
              width={150}
              height={40}
            />
          </div>
        </div>
        <div>
          <h4>Produit</h4>
          <a href="#/fonctionnalites">Fonctionnalités</a>
          <a href="#/tarifs">Tarifs</a>
          <a href="#/inscription">Essai gratuit</a>
        </div>
        <div>
          <h4>Contact</h4>
          <a href="#/demo">Demander une démo</a>
          <a href={URL_APPLICATION}>Espace client</a>
        </div>
        <div>
          <h4>Légal</h4>
          <a href="#/cgu">Conditions générales</a>
          <a href="#/confidentialite">Confidentialité</a>
          <a href="#/mentions-legales">Mentions légales</a>
        </div>
      </div>
      <div className="conteneur pied-bas">
        © {new Date().getFullYear()} Burinfort SA · SIGP est une solution Burinfort SA · Prix HT en francs CFA
      </div>
    </footer>
  );
}

/* ------------------------------------------------------------------ Icônes */

function IconeGraphique() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <path d="M3 3v18h18" />
      <path d="M7 15l4-4 3 3 5-6" />
    </svg>
  );
}
function IconeScan() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <path d="M4 7V5a1 1 0 011-1h2M17 4h2a1 1 0 011 1v2M20 17v2a1 1 0 01-1 1h-2M7 20H5a1 1 0 01-1-1v-2" />
      <path d="M8 8h3v3H8zM13 13h3v3h-3zM13 8h3M8 13v3" />
    </svg>
  );
}
function IconeBatiment() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <path d="M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6" />
    </svg>
  );
}
function IconeBouclier() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
      <path d="M9 12l2 2 4-4" />
    </svg>
  );
}
