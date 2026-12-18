import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';

import { reduireAnimations } from './motion.js';

/**
 * Sections en photos du site vitrine : diaporama plein écran, bandes qui défilent, cartes « Pour qui ? »,
 * nouveautés avec photo qui suit la lecture, bandeau en parallaxe.
 * Photos libres (CC0 et CC BY) rangées dans public/photos, crédits dans public/photos/CREDITS.md.
 * Si le visiteur demande moins d'animations : pas de défilement automatique, pas de zoom, pas de parallaxe.
 */

const photo = (nom: string): string => `/photos/${nom}.webp`;

/** Décale un fond au défilement (parallaxe), via la variable CSS --decalage. */
function useParallaxe<T extends HTMLElement>(force = 0.25): React.RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reduireAnimations()) return;
    let image = 0;
    const calculer = () => {
      image = 0;
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) return;
      const centre = r.top + r.height / 2 - window.innerHeight / 2;
      el.style.setProperty('--decalage', `${(-centre * force).toFixed(1)}px`);
    };
    const surDefilement = () => {
      if (!image) image = requestAnimationFrame(calculer);
    };
    calculer();
    window.addEventListener('scroll', surDefilement, { passive: true });
    window.addEventListener('resize', surDefilement);
    return () => {
      cancelAnimationFrame(image);
      window.removeEventListener('scroll', surDefilement);
      window.removeEventListener('resize', surDefilement);
    };
  }, [force]);
  return ref;
}

/* ------------------------------------------------------------------ Diaporama d'accueil */

const DIAPOS: Array<{ photo: string; pour: string; legende: string }> = [
  { photo: 'abidjan-nuit', pour: 'vos bureaux', legende: 'Abidjan, le Plateau' },
  { photo: 'entrepot', pour: 'vos entrepôts et vos stocks', legende: 'Entrepôt' },
  { photo: 'route', pour: 'vos véhicules', legende: 'Sur la route d’Abidjan' },
  { photo: 'maison-chaume', pour: 'votre maison', legende: 'Maison individuelle' },
  { photo: 'abidjan-plateau', pour: 'vos bâtiments publics', legende: 'Abidjan vue du ciel' },
];
const DUREE_DIAPO = 6500;
const TITRE = 'Sachez ce que vous possédez, où il se trouve et ce qu’il vaut.';

export function HeroDiaporama({ mention }: { mention: string }) {
  const [rang, setRang] = useState(0);
  const [pause, setPause] = useState(reduireAnimations);
  const ref = useParallaxe<HTMLElement>(0.3);

  useEffect(() => {
    if (pause) return;
    const t = window.setTimeout(() => setRang((r) => (r + 1) % DIAPOS.length), DUREE_DIAPO);
    return () => window.clearTimeout(t);
  }, [rang, pause]);

  const diapo = DIAPOS[rang] ?? DIAPOS[0]!;
  return (
    <section
      ref={ref}
      className={pause ? 'diaporama en-pause' : 'diaporama'}
      style={{ ['--duree' as string]: `${DUREE_DIAPO}ms` }}
      aria-roledescription="carrousel"
      aria-label="Ce que SIGP vous aide à gérer"
    >
      <div className="diaporama-photos" aria-hidden>
        {DIAPOS.map((d, i) => (
          <img
            key={d.photo}
            src={photo(d.photo)}
            alt=""
            className={i === rang ? 'actif' : undefined}
            loading={i === 0 ? 'eager' : 'lazy'}
            decoding="async"
          />
        ))}
      </div>
      <div className="diaporama-voile" aria-hidden />

      <div className="conteneur diaporama-contenu">
        <p className="surtitre surtitre-clair">Gestion du patrimoine · Afrique francophone</p>
        <h1 aria-label={TITRE}>
          {TITRE.split(' ').map((mot, i) => (
            <span key={i} className="mot" aria-hidden style={{ ['--i' as string]: i }}>
              {mot}{' '}
            </span>
          ))}
        </h1>
        <p className="diaporama-pour" aria-live="polite">
          Un seul logiciel pour <strong key={diapo.pour}>{diapo.pour}</strong>
        </p>
        <p className="chapo">
          Registre des biens, inventaire par QR code depuis le téléphone, carte de vos sites, amortissements
          SYSCOHADA : pour les particuliers, les entreprises et les administrations.
        </p>
        <div className="actions">
          <a href="#/inscription" className="bouton bouton-primaire">
            Démarrer l’essai gratuit
          </a>
          <a href="#/demo" className="bouton bouton-verre">
            Demander une démo
          </a>
        </div>
        <p className="mention mention-claire">{mention}</p>
      </div>

      <div className="conteneur diaporama-commandes">
        <span className="diaporama-legende" key={diapo.legende}>
          {diapo.legende}
        </span>
        <div className="diaporama-points">
          {DIAPOS.map((d, i) => (
            <button
              key={d.photo}
              type="button"
              className={i === rang ? 'actif' : i < rang ? 'vu' : undefined}
              aria-label={`Photo ${i + 1} sur ${DIAPOS.length} : ${d.legende}`}
              aria-current={i === rang}
              onClick={() => setRang(i)}
            >
              <span />
            </button>
          ))}
        </div>
        <button
          type="button"
          className="diaporama-pause"
          onClick={() => setPause((p) => !p)}
          aria-label={
            pause ? 'Relancer le défilement des photos' : 'Mettre en pause le défilement des photos'
          }
        >
          {pause ? (
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
              <path d="M8 5v14l11-7z" fill="currentColor" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
              <path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor" />
            </svg>
          )}
        </button>
      </div>
      <a href="#pour-qui" className="diaporama-suite" aria-label="Voir la suite">
        <span />
      </a>
    </section>
  );
}

/* ------------------------------------------------------------------ Bandes de photos qui défilent */

const BANDE_HAUT: Array<[string, string]> = [
  ['bureau', 'Postes de travail'],
  ['archives', 'Archives et dossiers'],
  ['pont-hauban', 'Ouvrages et bâtiments'],
  ['comptabilite', 'Comptabilité'],
  ['maison-ocre', 'Maisons'],
  ['telephone', 'Inventaire au téléphone'],
  ['ville-trafic', 'Immeubles et véhicules'],
];
const BANDE_BAS: Array<[string, string]> = [
  ['entrepot', 'Stocks et entrepôts'],
  ['travail', 'Équipes'],
  ['pont-de-gaulle', 'Flotte automobile'],
  ['plans', 'Plans et projets'],
  ['abidjan-marcory', 'Sites et terrains'],
  ['ordinateur', 'Parc informatique'],
  ['famille', 'Patrimoine familial'],
];

function Bande({ photos, sens }: { photos: Array<[string, string]>; sens: 'gauche' | 'droite' }) {
  // La liste est doublée pour boucler sans saut ; la copie est cachée aux lecteurs d'écran.
  return (
    <div className={`bande-photos bande-${sens}`}>
      <ul>
        {[...photos, ...photos].map(([nom, legende], i) => (
          <li key={i} aria-hidden={i >= photos.length || undefined}>
            <img src={photo(nom)} alt="" loading="lazy" decoding="async" />
            <span>{legende}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function BandesPhotos() {
  return (
    <section className="section-bandes" aria-label="Tout ce qui peut être suivi dans SIGP">
      <div className="conteneur titre-section" data-apparition>
        <p className="surtitre">Tout ce que vous possédez</p>
        <h2>Du stylo au bâtiment, chaque bien a sa fiche</h2>
      </div>
      <Bande photos={BANDE_HAUT} sens="gauche" />
      <Bande photos={BANDE_BAS} sens="droite" />
    </section>
  );
}

/* ------------------------------------------------------------------ Pour qui ? */

const PUBLICS: Array<{ photo: string; titre: string; texte: string; points: string[]; lien: string }> = [
  {
    photo: 'famille',
    titre: 'Particuliers',
    texte: 'Votre maison, vos véhicules, vos objets de valeur et vos papiers, au même endroit.',
    points: [
      'Offre Particulier, simple et petite',
      'Seulement les rubriques utiles',
      'Photos et factures rangées',
    ],
    lien: '#/inscription?offre=PARTICULIER',
  },
  {
    photo: 'equipe',
    titre: 'Entreprises',
    texte: 'Du parc informatique à la flotte : un registre fiable et des comptes justes.',
    points: ['Amortissements SYSCOHADA', 'Inventaire par QR code', 'Comptes pour toute l’équipe'],
    lien: '#/inscription',
  },
  {
    photo: 'abidjan-plateau',
    titre: 'Administrations et organisations',
    texte: 'Ministères, collectivités, ONG : plusieurs services ou entités, un seul outil.',
    points: ['Comptabilité-matières UEMOA', 'Plusieurs entités et sites', 'Traçabilité pour l’audit'],
    lien: '#/demo',
  },
];

export function PourQui() {
  return (
    <section className="section" id="pour-qui">
      <div className="conteneur">
        <div className="titre-section" data-apparition>
          <p className="surtitre">Pour qui ?</p>
          <h2>Que vous gériez une maison ou un ministère</h2>
          <p>À l’inscription, vous dites qui vous êtes : SIGP s’adapte et ne montre que ce qui vous sert.</p>
        </div>
        <div className="publics">
          {PUBLICS.map((p, i) => (
            <a
              key={p.titre}
              href={p.lien}
              className="public"
              data-apparition
              style={{ ['--delai' as string]: `${i * 140}ms` }}
            >
              <img src={photo(p.photo)} alt="" loading="lazy" decoding="async" />
              <div className="public-texte">
                <h3>{p.titre}</h3>
                <p>{p.texte}</p>
                <ul>
                  {p.points.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
                <span className="public-lien">Commencer →</span>
              </div>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ Nouveautés : la photo suit la lecture */

const NOUVEAUTES: Array<{ photo: string; titre: string; texte: string }> = [
  {
    photo: 'bureau',
    titre: 'Simple au quotidien',
    texte:
      'Un menu court : Accueil, Biens, Inventaire, Réglages. Un bien s’ajoute en une seule page, et un guide vous accompagne pas à pas.',
  },
  {
    photo: 'travail',
    titre: 'Une seule personne suffit',
    texte:
      'Les mouvements courants sont validés par une seule personne. Pour les sorties de biens et la comptabilité, une deuxième personne reste demandée.',
  },
  {
    photo: 'abidjan-marcory',
    titre: 'La carte de vos biens',
    texte: 'Vos sites et vos biens sur une carte : vous voyez d’un coup d’œil ce qui se trouve où.',
  },
  {
    photo: 'plans',
    titre: 'L’administrateur a la main',
    texte:
      'La personne qui crée l’espace a accès à tout. Elle crée les comptes de son équipe et choisit ce que chacun peut faire.',
  },
  {
    photo: 'ordinateur',
    titre: 'Matricules et badges',
    texte: 'Chaque agent reçoit un matricule attribué automatiquement et un badge professionnel à imprimer.',
  },
  {
    photo: 'telephone',
    titre: 'De l’aide sans quitter l’application',
    texte: 'Posez votre question depuis SIGP : l’équipe Burinfort vous répond directement.',
  },
  {
    photo: 'ville-trafic',
    titre: 'Payer en Mobile Money ou par carte',
    texte:
      'Abonnement réglé en ligne sur la page sécurisée de Paystack. Connexion avec Google ou Microsoft : bientôt.',
  },
];

export function Nouveautes() {
  const [actif, setActif] = useState(0);
  const refs = useRef<Array<HTMLElement | null>>([]);

  useEffect(() => {
    if (!('IntersectionObserver' in window)) return;
    const o = new IntersectionObserver(
      (entrees) => {
        for (const e of entrees) {
          if (e.isIntersecting) setActif(Number((e.target as HTMLElement).dataset.rang));
        }
      },
      { rootMargin: '-45% 0px -45% 0px' },
    );
    refs.current.forEach((el) => el && o.observe(el));
    return () => o.disconnect();
  }, []);

  return (
    <section className="section nouveautes">
      <div className="conteneur">
        <div className="titre-section" data-apparition>
          <p className="surtitre">Nouveau dans SIGP</p>
          <h2>Plus simple, pour tout le monde</h2>
        </div>
        <div className="nouveautes-grille">
          <div className="nouveautes-photo" aria-hidden>
            {NOUVEAUTES.map((n, i) => (
              <img
                key={n.photo}
                src={photo(n.photo)}
                alt=""
                loading="lazy"
                decoding="async"
                className={i === actif ? 'actif' : undefined}
              />
            ))}
            <span className="nouveautes-compteur">
              {String(actif + 1).padStart(2, '0')} / {String(NOUVEAUTES.length).padStart(2, '0')}
            </span>
          </div>
          <ol className="nouveautes-liste">
            {NOUVEAUTES.map((n, i) => (
              <li
                key={n.titre}
                ref={(el) => {
                  refs.current[i] = el;
                }}
                data-rang={i}
                className={i === actif ? 'actif' : undefined}
              >
                <img
                  src={photo(n.photo)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="nouveaute-vignette"
                />
                <span className="nouveaute-numero" aria-hidden>
                  {String(i + 1).padStart(2, '0')}
                </span>
                <h3>{n.titre}</h3>
                <p>{n.texte}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ Bandeau photo en parallaxe */

export function BandeauPhoto({
  nom,
  children,
  className,
}: {
  nom: string;
  children: ReactNode;
  className?: string;
}) {
  const ref = useParallaxe<HTMLElement>(0.22);
  const style: CSSProperties = { ['--photo' as string]: `url(${photo(nom)})` };
  return (
    <section ref={ref} className={className ? `bandeau-photo ${className}` : 'bandeau-photo'} style={style}>
      {children}
    </section>
  );
}
