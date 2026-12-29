import './schemas-3d.css';

import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { reduireAnimations } from './motion.js';

/**
 * Schémas en 3D (CSS, sans bibliothèque) : des blocs posés sur un plateau incliné, reliés par un
 * chemin où circulent des points de données. Les étiquettes restent face à la personne qui lit.
 */

type Point = [number, number];
type Disposition = { largeur: number; hauteur: number; rotation: number; points: Point[] };

const INCLINAISON = 56;

/** Position de chaque bloc le long du chemin, en % de sa longueur totale. */
function pourcentages(points: Point[]): number[] {
  const longueurs = points.slice(1).map(([x, y], i) => Math.hypot(x - points[i]![0], y - points[i]![1]));
  const total = longueurs.reduce((a, b) => a + b, 0) || 1;
  let cumul = 0;
  return points.map((_, i) => {
    if (i > 0) cumul += longueurs[i - 1]!;
    return (cumul / total) * 100;
  });
}

const cheminSvg = (points: Point[]): string =>
  points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');

/** Vrai dès que l'élément entre à l'écran (une seule fois). */
function useVisible<T extends HTMLElement>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduireAnimations() || !('IntersectionObserver' in window)) {
      setVisible(true);
      return;
    }
    const o = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setVisible(true);
          o.disconnect();
        }
      },
      { threshold: 0.25 },
    );
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, visible];
}

/** Choisit la disposition large ou étroite selon la largeur de l'écran. */
function useEtroit(): boolean {
  const requete = '(max-width: 700px)';
  const [etroit, setEtroit] = useState(() => window.matchMedia(requete).matches);
  useEffect(() => {
    const m = window.matchMedia(requete);
    const maj = () => setEtroit(m.matches);
    m.addEventListener('change', maj);
    return () => m.removeEventListener('change', maj);
  }, []);
  return etroit;
}

/** Plateau 3D mis à l'échelle de la place disponible. */
function Plateau({
  disposition,
  marge,
  children,
  className,
}: {
  disposition: Disposition;
  marge: number;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const o = new ResizeObserver(([e]) => setPlace(e?.contentRect.width ?? 0));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const { largeur, hauteur, rotation } = disposition;
  const r = (Math.abs(rotation) * Math.PI) / 180;
  const i = (INCLINAISON * Math.PI) / 180;
  const largeurVue = largeur * Math.cos(r) + hauteur * Math.sin(r);
  const hauteurVue = (largeur * Math.sin(r) + hauteur * Math.cos(r)) * Math.cos(i) + marge;
  const echelle = place ? Math.min(1, (place - 8) / largeurVue) : 1;
  return (
    <div
      ref={ref}
      className={`iso-scene ${className ?? ''}`}
      style={{ height: hauteurVue * echelle, ['--echelle' as string]: echelle } as CSSProperties}
    >
      <div className="iso-zoom" style={{ transform: `translate(-50%, -50%) scale(${echelle})` }}>
        <div
          className="iso-plateau"
          style={
            {
              width: largeur,
              height: hauteur,
              transform: `rotateX(${INCLINAISON}deg) rotateZ(${rotation}deg)`,
              ['--contre' as string]: `rotateZ(${-rotation}deg) rotateX(${-INCLINAISON}deg)`,
            } as CSSProperties
          }
        >
          {children}
        </div>
      </div>
    </div>
  );
}

/** Bloc en relief : quatre côtés, un dessus, une ombre, et une étiquette tournée vers la personne. */
function Bloc({
  point,
  actif,
  rang,
  icone,
  etiquette,
  style,
}: {
  point: Point;
  actif: boolean;
  rang: number;
  icone: ReactNode;
  etiquette: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <div
      className={actif ? 'iso-bloc actif' : 'iso-bloc'}
      style={{ left: point[0], top: point[1], ['--rang' as string]: rang, ...style } as CSSProperties}
    >
      <span className="iso-ombre" />
      <span className="iso-face avant" />
      <span className="iso-face gauche" />
      <span className="iso-dessus">{icone}</span>
      <div className="iso-etiquette">{etiquette}</div>
    </div>
  );
}

function Chemin({ points, largeur, hauteur }: { points: Point[]; largeur: number; hauteur: number }) {
  const d = cheminSvg(points);
  return (
    <svg className="iso-chemin" viewBox={`0 0 ${largeur} ${hauteur}`} width={largeur} height={hauteur}>
      <path d={d} className="iso-chemin-fond" />
      <path d={d} className="iso-chemin-flux" />
    </svg>
  );
}

/* Icônes (Lucide, licence ISC) */
const Icone = ({ children }: { children: ReactNode }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {children}
  </svg>
);
const ICONES = {
  tableur: (
    <Icone>
      <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" />
      <path d="M14 2v5a1 1 0 0 0 1 1h5" />
      <path d="M8 13h2M14 13h2M8 17h2M14 17h2" />
    </Icone>
  ),
  bien: (
    <Icone>
      <path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z" />
      <path d="M12 22V12" />
      <polyline points="3.29 7 12 12 20.71 7" />
      <path d="m7.5 4.27 9 5.15" />
    </Icone>
  ),
  qr: (
    <Icone>
      <rect x="3" y="3" width="5" height="5" rx="1" />
      <rect x="16" y="3" width="5" height="5" rx="1" />
      <rect x="3" y="16" width="5" height="5" rx="1" />
      <path d="M21 16h-3a2 2 0 0 0-2 2v3M21 21v.01M12 7v3a2 2 0 0 1-2 2H7M3 12h.01M12 3h.01M12 16v.01M16 12h1M21 12v.01M12 21v-1" />
    </Icone>
  ),
  telephone: (
    <Icone>
      <rect x="5" y="2" width="14" height="20" rx="2" />
      <path d="M12 18h.01" />
    </Icone>
  ),
  rapprochement: (
    <Icone>
      <circle cx="5" cy="6" r="3" />
      <path d="M12 6h5a2 2 0 0 1 2 2v7" />
      <path d="m15 9-3-3 3-3" />
      <circle cx="19" cy="18" r="3" />
      <path d="M12 18H7a2 2 0 0 1-2-2V9" />
      <path d="m9 15 3 3-3 3" />
    </Icone>
  ),
  ecritures: (
    <Icone>
      <path d="M12 5v16M16 13h2M16 9h2M6 13h2M6 9h2" />
      <path d="M20.001 19A2 2 0 0 0 22 17V5a2 2 0 0 0-1.999-2L16 3.002A5 5 0 0 0 12 5a5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 1.999 2H8a5 5 0 0 1 4 2 5 5 0 0 1 4-2z" />
    </Icone>
  ),
  liasse: (
    <Icone>
      <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" />
      <path d="M14 2v5a1 1 0 0 0 1 1h5M10 9H8M16 13H8M16 17H8" />
    </Icone>
  ),
};

/* ================================================================== Comment ça marche */

const ETAPES = [
  {
    titre: 'Importez votre parc',
    court: 'Import',
    texte:
      'Reprenez vos fichiers Excel : contrôle ligne par ligne, rejets expliqués, biens créés avec leur valeur et leur historique.',
    icone: ICONES.tableur,
  },
  {
    titre: 'Étiquetez vos biens',
    court: 'Étiquettes',
    texte:
      'Chaque bien reçoit un code unique et une étiquette QR imprimable, rattachée à son lieu et à la personne qui l’utilise.',
    icone: ICONES.qr,
  },
  {
    titre: 'Inventoriez au téléphone',
    court: 'Inventaire',
    texte:
      'Vos agents scannent les étiquettes, même sans réseau. Présent, déplacé, abîmé : chaque constat est daté et localisé.',
    icone: ICONES.telephone,
  },
  {
    titre: 'Rapprochez et comptabilisez',
    court: 'Comptabilité',
    texte:
      'SIGP compare le registre et le terrain, fait valider les écarts, calcule les amortissements et prépare les écritures.',
    icone: ICONES.ecritures,
  },
] as const;

/** Petits objets posés au-dessus des blocs (illustrations, aucune donnée réelle). */
function ObjetTableur() {
  return (
    <div className="objet objet-tableur">
      <b>patrimoine.xlsx</b>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} style={{ ['--i' as string]: i } as CSSProperties} />
      ))}
    </div>
  );
}
function ObjetEtiquette() {
  return (
    <div className="objet objet-etiquette">
      <i className="objet-qr" />
      <span>
        <b>SIGP</b>
        <small>INFO-2026-000128</small>
      </span>
    </div>
  );
}
function ObjetTelephone() {
  return (
    <div className="objet objet-telephone">
      <i className="objet-qr" />
      <span className="objet-balayage" />
      <small>✓ Présent</small>
    </div>
  );
}
function ObjetCompta() {
  return (
    <div className="objet objet-compta">
      <b>Écriture</b>
      <small>681 · Dotations</small>
      <small>284 · Amortissements</small>
      <span className="objet-barres">
        <i style={{ height: '45%' }} />
        <i style={{ height: '70%' }} />
        <i style={{ height: '55%' }} />
        <i style={{ height: '90%' }} />
      </span>
    </div>
  );
}
const OBJETS = [ObjetTableur, ObjetEtiquette, ObjetTelephone, ObjetCompta];

const DISPOSITION_ETAPES: Disposition = {
  largeur: 700,
  hauteur: 300,
  rotation: -16,
  points: [
    [80, 215],
    [253, 95],
    [426, 215],
    [600, 95],
  ],
};
const DUREE_ETAPE = 5200;

export function CommentCaMarche3D() {
  const [actif, setActif] = useState(0);
  const [pause, setPause] = useState(false);
  const [ref, visible] = useVisible<HTMLDivElement>();
  useEffect(() => {
    if (pause || !visible || reduireAnimations()) return;
    const t = setTimeout(() => setActif((a) => (a + 1) % ETAPES.length), DUREE_ETAPE);
    return () => clearTimeout(t);
  }, [actif, pause, visible]);
  const d = DISPOSITION_ETAPES;
  const pct = useMemo(() => pourcentages(d.points), [d]);

  return (
    <section className="section schema" id="comment-ca-marche">
      <div className="conteneur">
        <div className="titre-section" data-apparition>
          <p className="surtitre">Comment ça marche</p>
          <h2>De votre fichier Excel à la liasse fiscale, en quatre étapes</h2>
          <p>SIGP accompagne tout le cycle : vous n’avez qu’à suivre le fil.</p>
        </div>
        <div
          ref={ref}
          className={visible ? 'schema-etapes visible' : 'schema-etapes'}
          onMouseEnter={() => setPause(true)}
          onMouseLeave={() => setPause(false)}
        >
          <ol className="schema-liste" role="tablist" aria-label="Étapes">
            {ETAPES.map((e, i) => (
              <li key={e.titre}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={actif === i}
                  className={actif === i ? 'actif' : i < actif ? 'fait' : undefined}
                  onClick={() => setActif(i)}
                >
                  <span className="schema-num">{String(i + 1).padStart(2, '0')}</span>
                  <span className="schema-textes">
                    <strong>{e.titre}</strong>
                    <span>{e.texte}</span>
                  </span>
                  {actif === i && (
                    <span
                      className={`schema-progression${pause ? ' en-pause' : ''}`}
                      style={{ animationDuration: `${DUREE_ETAPE}ms` }}
                    />
                  )}
                </button>
              </li>
            ))}
          </ol>

          <div className="schema-cadre" role="tabpanel" aria-label={ETAPES[actif]!.titre}>
            <Plateau disposition={d} marge={260}>
              <span className="iso-sol" />
              <Chemin points={d.points} largeur={d.largeur} hauteur={d.hauteur} />
              <span
                className="iso-paquet iso-paquet-guide"
                style={{ offsetPath: `path('${cheminSvg(d.points)}')`, offsetDistance: `${pct[actif]}%` }}
              />
              {ETAPES.map((e, i) => {
                const Objet = OBJETS[i]!;
                return (
                  <Bloc
                    key={e.titre}
                    point={d.points[i]!}
                    actif={i === actif}
                    rang={i}
                    icone={e.icone}
                    etiquette={
                      <>
                        <Objet />
                        <span className="iso-titre">
                          <em>{String(i + 1).padStart(2, '0')}</em> {e.court}
                        </span>
                      </>
                    }
                  />
                );
              })}
            </Plateau>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ================================================================== Circuit de la donnée */

const NOEUDS = [
  { titre: 'Bien', sous: 'Registre unique', icone: ICONES.bien },
  { titre: 'Étiquette QR', sous: 'Code unique', icone: ICONES.qr },
  { titre: 'Scan mobile', sous: 'Même sans réseau', icone: ICONES.telephone },
  { titre: 'Rapprochement', sous: 'Écarts validés', icone: ICONES.rapprochement },
  { titre: 'Écritures', sous: 'SYSCOHADA révisé', icone: ICONES.ecritures },
  { titre: 'Liasse', sous: 'Notes 3A · 3C · 3D', icone: ICONES.liasse },
] as const;

const CIRCUIT_LARGE: Disposition = {
  largeur: 1020,
  hauteur: 300,
  rotation: -20,
  points: NOEUDS.map((_, i) => [80 + i * 172, i % 2 ? 95 : 205] as Point),
};
const CIRCUIT_ETROIT: Disposition = {
  largeur: 300,
  hauteur: 1000,
  rotation: -10,
  points: NOEUDS.map((_, i) => [i % 2 ? 205 : 95, 80 + i * 168] as Point),
};
const DUREE_CIRCUIT = 6;
const NB_PAQUETS = 3;

export function CircuitDonnee3D() {
  const etroit = useEtroit();
  const d = etroit ? CIRCUIT_ETROIT : CIRCUIT_LARGE;
  const pct = useMemo(() => pourcentages(d.points), [d]);
  const [ref, visible] = useVisible<HTMLDivElement>();
  const chemin = `path('${cheminSvg(d.points)}')`;
  const ecart = DUREE_CIRCUIT / NB_PAQUETS;

  return (
    <section className="section schema schema-circuit">
      <div className="conteneur">
        <div className="titre-section" data-apparition>
          <p className="surtitre">Traçabilité de bout en bout</p>
          <h2>Du terrain jusqu’aux états financiers, sans ressaisie</h2>
          <p>
            Chaque information suit le même fil : ce qui est scanné sur le terrain alimente directement la
            comptabilité.
          </p>
        </div>
        <div ref={ref} className={visible ? 'schema-circuit-cadre visible' : 'schema-circuit-cadre'}>
          <Plateau disposition={d} marge={etroit ? 160 : 150} className={etroit ? 'etroit' : undefined}>
            <span className="iso-sol" />
            <Chemin points={d.points} largeur={d.largeur} hauteur={d.hauteur} />
            {Array.from({ length: NB_PAQUETS }, (_, i) => (
              <span
                key={i}
                className="iso-paquet iso-paquet-boucle"
                style={{
                  offsetPath: chemin,
                  animationDuration: `${DUREE_CIRCUIT}s`,
                  animationDelay: `${-i * ecart}s`,
                }}
              />
            ))}
            {NOEUDS.map((n, i) => (
              <Bloc
                key={n.titre}
                point={d.points[i]!}
                actif={false}
                rang={i}
                icone={n.icone}
                style={{
                  ['--passage' as string]: `${((pct[i]! / 100) * DUREE_CIRCUIT) % ecart}s`,
                  ['--cadence' as string]: `${ecart}s`,
                }}
                etiquette={
                  <span className="iso-titre iso-titre-circuit">
                    <em>{i + 1}</em>
                    <b>{n.titre}</b>
                    <small>{n.sous}</small>
                  </span>
                }
              />
            ))}
          </Plateau>
          <ol className="sr-only">
            {NOEUDS.map((n) => (
              <li key={n.titre}>
                {n.titre} : {n.sous}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
