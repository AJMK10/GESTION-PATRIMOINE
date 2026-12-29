import './vitrine-3d.css';

import { type CSSProperties, Fragment, type ReactNode, useEffect, useRef, useState } from 'react';

import { reduireAnimations } from './motion.js';

/**
 * Page d'accueil « 3D » : ordinateur et téléphone dessinés en CSS 3D (aucune bibliothèque, aucun
 * modèle à télécharger), qui affichent de vraies captures de SIGP prises dans un espace de
 * démonstration aux données inventées (jamais les données d'un client).
 * Le mouvement suit le défilement et la souris ; tout s'arrête si l'appareil demande moins d'animations.
 */

const capture = (nom: string): string => `/captures/${nom}.webp`;

/** Progression 0 → 1 d'une section pendant le défilement, posée en variable CSS --p (sans rendu React). */
export function useProgression<T extends HTMLElement>(
  mode: 'traversee' | 'piste',
  surChangement?: (p: number) => void,
): React.RefObject<T | null> {
  const ref = useRef<T>(null);
  const rappel = useRef(surChangement);
  rappel.current = surChangement;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let image = 0;
    const calculer = () => {
      image = 0;
      const r = el.getBoundingClientRect();
      const course = mode === 'piste' ? r.height - window.innerHeight : r.height;
      const p = Math.min(1, Math.max(0, -r.top / Math.max(1, course)));
      el.style.setProperty('--p', p.toFixed(4));
      rappel.current?.(p);
    };
    const demander = () => {
      if (!image) image = requestAnimationFrame(calculer);
    };
    calculer();
    window.addEventListener('scroll', demander, { passive: true });
    window.addEventListener('resize', demander);
    return () => {
      window.removeEventListener('scroll', demander);
      window.removeEventListener('resize', demander);
      cancelAnimationFrame(image);
    };
  }, [mode]);
  return ref;
}

/** Inclinaison qui suit la souris (--mx, --my entre -1 et 1). Rien au toucher ni en mouvement réduit. */
export function useSouris(ref: React.RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el || reduireAnimations()) return;
    const bouger = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', (((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
      el.style.setProperty('--my', (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
    };
    const sortir = () => {
      el.style.setProperty('--mx', '0');
      el.style.setProperty('--my', '0');
    };
    el.addEventListener('pointermove', bouger);
    el.addEventListener('pointerleave', sortir);
    return () => {
      el.removeEventListener('pointermove', bouger);
      el.removeEventListener('pointerleave', sortir);
    };
  }, [ref]);
}

/* ------------------------------------------------------------------ Ouverture */

const TITRE_DEBUT = 'Sachez ce que vous possédez,';
const TITRE_FIN = 'où il se trouve et ce qu’il vaut.';

export function Mots({ texte, depart }: { texte: string; depart: number }) {
  return (
    <>
      {texte.split(' ').map((mot, i) => (
        <Fragment key={i}>
          <span className="v3-mot" aria-hidden style={{ ['--i' as string]: depart + i }}>
            <span>{mot}</span>
          </span>{' '}
        </Fragment>
      ))}
    </>
  );
}

/** Ordinateur portable réaliste vu de face (écran à bordure fine, base en aluminium), avec SIGP à l'écran. */
export function Portable({ ecran }: { ecran?: ReactNode }) {
  return (
    <div className="v3-portable" aria-hidden>
      <div className="v3-portable-scene">
        <div className="v3-couvercle">
          <div className="v3-bord">
            <span className="v3-ecran-camera" />
            <div className="v3-ecran-vitre">
              {ecran ?? (
                <img
                  src={capture('web-accueil-long')}
                  alt=""
                  className="v3-ecran-defile"
                  width={1440}
                  height={2200}
                  decoding="async"
                  fetchPriority="high"
                />
              )}
            </div>
            <span className="v3-ecran-reflet" />
          </div>
        </div>
        <div className="v3-socle">
          <span className="v3-socle-encoche" />
        </div>
      </div>
      <span className="v3-ombre-sol" />
    </div>
  );
}

const CARTES_FLOTTANTES: Array<{ nom: string; classe: string; legende: string }> = [
  { nom: 'carte-evolution', classe: 'v3-flotte-1', legende: 'Valeur du patrimoine, année par année' },
  { nom: 'carte-biens', classe: 'v3-flotte-2', legende: 'Valeur d’achat et valeur actuelle' },
  { nom: 'carte-mouvements', classe: 'v3-flotte-3', legende: 'Qui a reçu quel bien, et quand' },
];

export function HeroTroisD({ mention }: { mention: string }) {
  const ref = useProgression<HTMLElement>('traversee');
  useSouris(ref);
  return (
    <section ref={ref} className="v3-hero" aria-labelledby="v3-titre">
      <div className="v3-fond" aria-hidden>
        <span className="v3-grille" />
        <span className="v3-lueur v3-lueur-1" />
        <span className="v3-lueur v3-lueur-2" />
        <span className="v3-diagonale v3-diagonale-1" />
        <span className="v3-diagonale v3-diagonale-2" />
      </div>

      <div className="conteneur v3-hero-haut">
        <p className="v3-etiquette">
          <span className="v3-carre" /> Gestion du patrimoine · Afrique francophone
        </p>
        <h1 id="v3-titre" aria-label={`${TITRE_DEBUT} ${TITRE_FIN}`}>
          <Mots texte={TITRE_DEBUT} depart={0} />
          <span className="v3-titre-accent">
            <Mots texte={TITRE_FIN} depart={4} />
          </span>
        </h1>
      </div>

      <div className="v3-scene-hero">
        <p className="v3-geant" aria-hidden>
          {'SIGP'.split('').map((l, i) => (
            <span key={i} style={{ ['--i' as string]: i }}>
              {l}
            </span>
          ))}
        </p>
        <div className="v3-entree">
          <Portable />
        </div>
        {CARTES_FLOTTANTES.map((c) => (
          <figure key={c.nom} className={`v3-flotte ${c.classe}`} aria-hidden>
            <img src={capture(c.nom)} alt="" loading="lazy" decoding="async" />
            <figcaption>{c.legende}</figcaption>
          </figure>
        ))}
      </div>

      <div className="conteneur v3-hero-bas">
        <p className="v3-chapo">
          Registre des biens, inventaire au téléphone, amortissements SYSCOHADA :
          <span> un seul logiciel.</span>
        </p>
        <div className="v3-actions">
          <a href="#/inscription" className="v3-bouton v3-bouton-plein">
            Démarrer l’essai gratuit
            <span aria-hidden>→</span>
          </a>
          <a href="#/demo" className="v3-bouton v3-bouton-cadre">
            Demander une démo
          </a>
        </div>
        <p className="v3-mention">{mention}</p>
      </div>

      <a href="#v3-telephone" className="v3-defiler" aria-label="Voir la suite">
        <span>Faites défiler</span>
        <i aria-hidden />
      </a>
    </section>
  );
}

/* ------------------------------------------------------------------ Le téléphone qui reste au centre */

const ETAPES_TELEPHONE: Array<{
  image: string;
  titre: string;
  texte: string;
  points: Array<[string, string]>;
}> = [
  {
    image: 'tel-mission',
    titre: 'Choisissez la zone à compter',
    texte:
      'Le téléphone reçoit la liste des biens du bureau ou du site. Elle reste dessus, même sans réseau.',
    points: [
      ['Sans réseau', 'Comptez au sous-sol ou en brousse'],
      ['Zone par zone', 'Bureau, entrepôt, agence'],
    ],
  },
  {
    image: 'tel-scan',
    titre: 'Visez l’étiquette',
    texte: 'La caméra lit le QR code collé sur le bien. Pas besoin d’acheter un lecteur.',
    points: [
      ['QR et code-barres', 'Lecture automatique'],
      ['Position du bien', 'Relevée à chaque scan'],
    ],
  },
  {
    image: 'tel-present',
    titre: 'Le bien est reconnu',
    texte: 'Présent, déplacé ou introuvable : SIGP le sait tout de suite. Ajoutez une photo si besoin.',
    points: [
      ['Présent ou déplacé', 'Le constat est fait pour vous'],
      ['Photo', 'L’état du bien, preuve à l’appui'],
    ],
  },
  {
    image: 'tel-envoi',
    titre: 'Tout arrive au bureau',
    texte: 'Les comptages partent dès que le réseau revient. Le gestionnaire suit l’avancement en direct.',
    points: [
      ['Sans doublon', 'Même si le réseau coupe'],
      ['Écarts trouvés', 'Manquants et biens en trop'],
    ],
  },
];

/** Barre d'état d'un téléphone : heure, réseau, wifi, batterie. */
function BarreEtat() {
  return (
    <div className="v3-statut">
      <span>9:41</span>
      <span className="v3-statut-icones">
        <svg viewBox="0 0 18 12" width="17" height="11">
          <rect x="0" y="8" width="3" height="4" rx="1" fill="currentColor" />
          <rect x="5" y="5.5" width="3" height="6.5" rx="1" fill="currentColor" />
          <rect x="10" y="3" width="3" height="9" rx="1" fill="currentColor" />
          <rect x="15" y="0" width="3" height="12" rx="1" fill="currentColor" />
        </svg>
        <svg viewBox="0 0 16 12" width="15" height="11">
          <path
            d="M8 2.2c2.3 0 4.4.9 6 2.4l1.2-1.3A10.4 10.4 0 0 0 8 .4 10.4 10.4 0 0 0 .8 3.3L2 4.6a8.6 8.6 0 0 1 6-2.4Zm0 3.6c1.3 0 2.5.5 3.4 1.4l1.3-1.3A6.6 6.6 0 0 0 8 4a6.6 6.6 0 0 0-4.7 1.9l1.3 1.3c.9-.9 2.1-1.4 3.4-1.4Zm0 3.5c-.5 0-1 .2-1.3.6L8 11.2l1.3-1.3c-.3-.4-.8-.6-1.3-.6Z"
            fill="currentColor"
          />
        </svg>
        <svg viewBox="0 0 27 12" width="25" height="11">
          <rect
            x=".5"
            y=".5"
            width="22"
            height="11"
            rx="3.2"
            fill="none"
            stroke="currentColor"
            opacity=".45"
          />
          <rect x="2" y="2" width="17" height="8" rx="2" fill="currentColor" />
          <path d="M24.5 4v4c.8-.3 1.4-1.1 1.4-2s-.6-1.7-1.4-2Z" fill="currentColor" opacity=".5" />
        </svg>
      </span>
    </div>
  );
}

/** Téléphone réaliste (cadre en titane, îlot, boutons), qui affiche l'application mobile SIGP. */
export function Telephone({ etape }: { etape: number }) {
  return (
    <div className="v3-mobile" aria-hidden>
      <span className="v3-mobile-epaisseur e1" />
      <span className="v3-mobile-epaisseur e2" />
      <span className="v3-mobile-epaisseur e3" />
      <div className="v3-mobile-cadre">
        <span className="v3-mobile-bouton action" />
        <span className="v3-mobile-bouton vol-haut" />
        <span className="v3-mobile-bouton vol-bas" />
        <span className="v3-mobile-bouton marche" />
        <div className="v3-mobile-verre">
          <div className="v3-mobile-ecran">
            <BarreEtat />
            {ETAPES_TELEPHONE.map((e, i) => (
              <img
                key={e.image}
                src={capture(e.image)}
                alt=""
                width={600}
                height={1298}
                loading="lazy"
                decoding="async"
                className={i === etape ? 'actif' : i < etape ? 'passe' : undefined}
              />
            ))}
            {etape === 1 && <span className="v3-mobile-balayage" />}
            {etape === 2 && <span className="v3-mobile-bip" />}
            <span className="v3-mobile-ilot" />
            <span className="v3-mobile-accueil" />
            <span className="v3-mobile-reflet" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function TelephoneFixe() {
  const total = ETAPES_TELEPHONE.length;
  const [etape, setEtape] = useState(0);
  const ref = useProgression<HTMLElement>('piste', (p) => {
    const i = Math.min(total - 1, Math.floor(p * total));
    setEtape((avant) => (avant === i ? avant : i));
  });

  /** Clic sur une étape : on fait défiler jusqu'à elle. */
  const allerA = (i: number) => {
    const el = ref.current;
    if (!el) return;
    const course = el.offsetHeight - window.innerHeight;
    const haut = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({
      top: haut + ((i + 0.5) / total) * course,
      behavior: reduireAnimations() ? 'auto' : 'smooth',
    });
  };

  const active = ETAPES_TELEPHONE[etape] ?? ETAPES_TELEPHONE[0]!;
  return (
    <section
      ref={ref}
      id="v3-telephone"
      className="v3-tel"
      style={{ ['--n' as string]: total } as CSSProperties}
      aria-labelledby="v3-tel-titre"
    >
      <div className="v3-tel-fixe">
        <div className="v3-fond" aria-hidden>
          <span className="v3-grille" />
          <span className="v3-lueur v3-lueur-3" />
        </div>
        <div className="conteneur v3-tel-grille">
          <div className="v3-tel-gauche">
            <p className="v3-etiquette">
              <span className="v3-carre" /> Inventaire au téléphone
            </p>
            <h2 id="v3-tel-titre">Comptez vos biens avec un simple téléphone</h2>
            <ol className="v3-tel-etapes">
              {ETAPES_TELEPHONE.map((e, i) => (
                <li key={e.image} className={i === etape ? 'actif' : i < etape ? 'fait' : undefined}>
                  <button
                    type="button"
                    onClick={() => allerA(i)}
                    aria-current={i === etape ? 'step' : undefined}
                  >
                    <span className="v3-num">{String(i + 1).padStart(2, '0')}</span>
                    <span className="v3-tel-etape-texte">
                      <strong>{e.titre}</strong>
                      <span>{e.texte}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </div>

          <div className="v3-tel-centre">
            <span className="v3-orbite o1" aria-hidden />
            <span className="v3-orbite o2" aria-hidden />
            <span className="v3-orbite o3" aria-hidden />
            <Telephone etape={etape} />
          </div>

          <div className="v3-tel-droite" aria-hidden>
            <p className="v3-compteur">
              <b key={etape}>{String(etape + 1).padStart(2, '0')}</b>
              <span>/ {String(total).padStart(2, '0')}</span>
            </p>
            <div className="v3-points" key={etape}>
              {active.points.map(([titre, texte], i) => (
                <div key={titre} className="v3-point" style={{ ['--i' as string]: i }}>
                  <span className="v3-point-repere" />
                  <strong>{titre}</strong>
                  <span>{texte}</span>
                </div>
              ))}
            </div>
            <div className="v3-jauge">
              <span />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
