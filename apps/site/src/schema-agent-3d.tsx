/**
 * Schéma 3D de la page Agent SIGP : un portable en vue éclatée, chaque pièce relevée par l'agent
 * envoie son information vers la fiche du bien dans SIGP. Données d'exemple, aucune vraie machine.
 */
import './schema-agent-3d.css';

import { type CSSProperties, useEffect, useRef, useState } from 'react';

import { Boite, Disque, Panneau, type P3, projeter } from './iso-3d.js';
import { reduireAnimations } from './motion.js';

const ECART = 46;

type Releve = {
  titre: string;
  valeur: string;
  /** Point de la pièce dans la scène et couche du portable (pour l'écartement). */
  point: P3;
  couche?: number;
  /** Position de l'étiquette et côté où elle s'aligne. */
  etiquette: [number, number];
  cote: 'g' | 'd';
  alerte?: boolean;
};

const RELEVES: Releve[] = [
  {
    titre: 'Numéro de série',
    valeur: '5CG2 4417 KX',
    point: [150, 50, 4],
    couche: 0,
    etiquette: [250, 118],
    cote: 'd',
  },
  {
    titre: 'Processeur',
    valeur: '8 cœurs · 2,8 GHz',
    point: [53, 33, 15],
    couche: 2,
    etiquette: [-250, -84],
    cote: 'g',
  },
  { titre: 'Mémoire', valeur: '16 Go', point: [87, 42, 21], couche: 2, etiquette: [250, -52], cote: 'd' },
  {
    titre: 'Disque',
    valeur: 'SSD 512 Go · bon état · 61 % libre',
    point: [118, 25, 14],
    couche: 1,
    etiquette: [250, 10],
    cote: 'd',
  },
  {
    titre: 'Batterie',
    valeur: 'Usure 18 %',
    point: [50, 69, 17],
    couche: 1,
    etiquette: [-250, -8],
    cote: 'g',
  },
  {
    titre: 'Écran',
    valeur: '2 écrans · 14″ et 24″',
    point: [75, -120, 108],
    etiquette: [262, -128],
    cote: 'd',
  },
  { titre: 'Imprimante', valeur: 'Laser réseau', point: [-40, 152, 17], etiquette: [-250, 92], cote: 'g' },
  {
    titre: 'Logiciels installés',
    valeur: '64 logiciels · licences suivies',
    point: [-60, 20, 190],
    etiquette: [-250, -160],
    cote: 'g',
  },
  {
    titre: 'Sécurité',
    valeur: 'Antivirus à jour · pare-feu actif',
    point: [40, -40, 225],
    etiquette: [-250, -226],
    cote: 'g',
  },
  {
    titre: 'Pannes',
    valeur: 'Surchauffe ce matin → maintenance prévenue',
    point: [175, 40, 60],
    etiquette: [250, 64],
    cote: 'd',
    alerte: true,
  },
];

/** Position à l'écran d'un relevé, portable écarté. */
function ancre(r: Releve): [number, number] {
  const [x, y] = projeter(r.point);
  return [x, y - (r.couche ?? 0) * ECART];
}

const CIBLE: [number, number] = [372, -232];

/** Les quatre couches du portable, de la coque du bas au clavier. */
function Couches() {
  return (
    <>
      <g className="sa-couche" style={{ '--n': 0 } as CSSProperties}>
        <g className="sa-flotte">
          <Boite l={150} p={100} h={8} c="#94a3b8" />
          <Panneau face="x" fixe={150} a={[36, 2]} b={[64, 6.5]} fill="#fff" />
          {[38, 41, 43, 46, 49, 51, 54, 57, 60].map((y) => (
            <Panneau key={y} face="x" fixe={150.1} a={[y, 3]} b={[y + 1.2, 5.5]} fill="#0f172a" />
          ))}
        </g>
      </g>
      <g className="sa-couche" style={{ '--n': 1 } as CSSProperties}>
        <g className="sa-flotte">
          <Boite x={6} y={6} z={8} l={138} p={88} h={2} c="#cbd5e1" />
          <Boite x={10} y={52} z={10} l={80} p={36} h={7} c="#334155" />
          <Panneau face="z" fixe={17.05} a={[16, 58]} b={[52, 66]} fill="#22c55e" />
          <Boite x={100} y={14} z={10} l={36} p={22} h={3.5} c="#0f172a" />
          <Panneau face="z" fixe={13.6} a={[104, 18]} b={[122, 30]} fill="#e2e8f0" />
        </g>
      </g>
      <g className="sa-couche" style={{ '--n': 2 } as CSSProperties}>
        <g className="sa-flotte">
          <Boite x={6} y={6} z={8} l={138} p={88} h={3} c="#0f766e" />
          {[24, 44, 64, 84].map((y) => (
            <Panneau key={y} face="z" fixe={11.05} a={[12, y]} b={[134, y + 0.8]} fill="#14b8a6" />
          ))}
          <Boite x={40} y={20} z={11} l={26} p={26} h={4} c="#cbd5e1" />
          <Panneau face="z" fixe={15.05} a={[45, 25]} b={[61, 41]} fill="#94a3b8" />
          <Boite x={80} y={20} z={11} l={5} p={44} h={10} c="#16a34a" />
          <Boite x={90} y={20} z={11} l={5} p={44} h={10} c="#16a34a" />
          <Disque centre={[120, 72, 11.2]} r={11} plan="z" fill="#1e293b" />
          <Disque centre={[120, 72, 11.4]} r={4} plan="z" fill="#475569" />
        </g>
      </g>
      <g className="sa-couche" style={{ '--n': 3 } as CSSProperties}>
        <g className="sa-flotte">
          <Boite x={0} y={0} z={8} l={150} p={100} h={5} c="#cbd5e1" />
          {Array.from({ length: 4 }, (_, rang) =>
            Array.from({ length: 12 }, (_, col) => (
              <Panneau
                key={`${rang}-${col}`}
                face="z"
                fixe={13.05}
                a={[14 + col * 10, 10 + rang * 10]}
                b={[21.5 + col * 10, 17.5 + rang * 10]}
                fill="#f8fafc"
              />
            )),
          )}
          <Panneau face="z" fixe={13.05} a={[55, 60]} b={[95, 88]} fill="#e2e8f0" />
        </g>
      </g>
    </>
  );
}

function Ecran() {
  return (
    <g className="sa-flotte sa-ecran">
      <Boite x={0} y={-124} z={58} l={150} p={4} h={96} c="#1e293b" />
      <Panneau face="y" fixe={-120} a={[6, 64]} b={[144, 148]} fill="url(#sa-ecran)" />
      <Panneau face="y" fixe={-120} a={[6, 140]} b={[144, 148]} fill="#1e3a8a" />
      <Panneau face="y" fixe={-120} a={[14, 100]} b={[70, 132]} fill="#dbeafe" />
      <Panneau face="y" fixe={-120} a={[78, 100]} b={[136, 132]} fill="#93c5fd" />
      <Panneau face="y" fixe={-120} a={[14, 72]} b={[136, 94]} fill="#bfdbfe" />
    </g>
  );
}

function Imprimante() {
  return (
    <g className="sa-flotte">
      <Boite x={-56} y={136} l={34} p={28} h={14} c="#e2e8f0" />
      <Boite x={-50} y={136} z={14} l={22} p={3} h={10} c="#f8fafc" />
      <Panneau face="y" fixe={164} a={[-50, 7]} b={[-28, 9.5]} fill="#334155" />
    </g>
  );
}

/** Petits pictos flottants : fenêtre de logiciel, bouclier, alerte. */
function Pictos() {
  const [lx, ly] = projeter([-60, 20, 190]);
  const [sx, sy] = projeter([40, -40, 225]);
  const [ax, ay] = projeter([175, 40, 60]);
  return (
    <>
      <g className="sa-picto">
        <g transform={`translate(${lx} ${ly}) matrix(0.866 0.5 0 1 0 0)`}>
          <rect x={-30} y={-22} width={60} height={44} rx={5} fill="#fff" stroke="#bfdbfe" />
          <rect x={-30} y={-22} width={60} height={9} rx={4} fill="#2563eb" />
          {[0, 1, 2].map((i) => (
            <g key={i}>
              <rect
                x={-24 + i * 17}
                y={-6}
                width={12}
                height={12}
                rx={3}
                fill={['#60a5fa', '#f59e0b', '#22c55e'][i]}
              />
              <rect x={-24 + i * 17} y={10} width={12} height={2.5} rx={1} fill="#cbd5e1" />
            </g>
          ))}
        </g>
      </g>
      <g className="sa-picto" style={{ animationDelay: '-1.2s' }}>
        <g transform={`translate(${sx} ${sy})`}>
          <path d="M0 -26 L22 -18 V2 C22 16 11 24 0 29 C-11 24 -22 16 -22 2 V-18 Z" fill="#2563eb" />
          <path d="M0 -26 L22 -18 V2 C22 16 11 24 0 29 Z" fill="#1d4ed8" />
          <path d="M-9 1 l6 6 12 -13" stroke="#fff" strokeWidth={4} fill="none" strokeLinecap="round" />
        </g>
      </g>
      <g className="sa-picto sa-alerte" style={{ animationDelay: '-0.6s' }}>
        <g transform={`translate(${ax} ${ay})`}>
          <path
            d="M0 -18 L18 14 H-18 Z"
            fill="#f59e0b"
            stroke="#fff"
            strokeWidth={2.5}
            strokeLinejoin="round"
          />
          <rect x={-1.8} y={-6} width={3.6} height={11} rx={1.5} fill="#fff" />
          <circle cx={0} cy={9} r={2} fill="#fff" />
        </g>
      </g>
    </>
  );
}

function NoeudSigp() {
  const [x, y] = CIBLE;
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className="sa-noeud">
        <Boite x={-30} y={-30} z={-26} l={60} p={60} h={26} c="#2563eb" haut="#3b82f6" />
        <g transform="translate(0 0) matrix(0.866 0.5 -0.866 0.5 0 0)">
          <rect x={-12} y={-12} width={24} height={24} rx={6} fill="#fff" />
          <path d="M-6 -3 L0 -7 L6 -3 L0 1 Z M-6 2 L0 6 L6 2" stroke="#2563eb" strokeWidth={2} fill="none" />
        </g>
        <text x={0} y={64} textAnchor="middle" className="sa-noeud-nom">
          SIGP
        </text>
      </g>
    </g>
  );
}

function chemin(r: Releve): string {
  const [x, y] = ancre(r);
  const [cx, cy] = CIBLE;
  const mx = (x + cx) / 2;
  const my = Math.min(y, cy) - 70;
  return `M${x.toFixed(1)} ${y.toFixed(1)} Q${mx.toFixed(1)} ${my.toFixed(1)} ${cx} ${cy}`;
}

export function SchemaAgent3D() {
  const bloc = useRef<HTMLDivElement>(null);
  const [eclate, setEclate] = useState(false);
  const [actif, setActif] = useState(0);
  const [survol, setSurvol] = useState<number | null>(null);
  const anime = !reduireAnimations();

  useEffect(() => {
    const el = bloc.current;
    if (!el || !anime || !('IntersectionObserver' in window)) {
      setEclate(true);
      return;
    }
    const o = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setEclate(true);
          o.disconnect();
        }
      },
      { threshold: 0.3 },
    );
    o.observe(el);
    return () => o.disconnect();
  }, [anime]);

  // Un relevé après l'autre est mis en avant, tant que la personne ne pointe rien.
  useEffect(() => {
    if (!eclate || !anime || survol !== null) return;
    const t = window.setInterval(() => setActif((a) => (a + 1) % RELEVES.length), 2400);
    return () => window.clearInterval(t);
  }, [eclate, anime, survol]);

  const enAvant = survol ?? actif;

  return (
    <div ref={bloc} className={eclate ? 'sa-bloc eclate' : 'sa-bloc'}>
      <div className="sa-scene">
        <svg
          viewBox="-400 -300 830 470"
          role="img"
          aria-label="Vue éclatée d'un ordinateur : chaque pièce relevée par l'agent part vers la fiche du bien dans SIGP."
        >
          <defs>
            <linearGradient id="sa-ecran" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#3b82f6" />
              <stop offset="1" stopColor="#1e3a8a" />
            </linearGradient>
            <radialGradient id="sa-sol">
              <stop offset="0" stopColor="#dbeafe" />
              <stop offset="1" stopColor="#dbeafe" stopOpacity={0} />
            </radialGradient>
          </defs>
          <ellipse cx={20} cy={80} rx={260} ry={80} fill="url(#sa-sol)" />
          {RELEVES.map((r, i) => (
            <path
              key={`c${i}`}
              d={chemin(r)}
              className={i === enAvant ? 'sa-trajet actif' : 'sa-trajet'}
              style={{ '--k': i } as CSSProperties}
            />
          ))}
          <Ecran />
          <path
            d={`M${projeter([-22, 150, 4]).join(' ')} C -60 120 -20 140 ${projeter([0, 90, 4]).join(' ')}`}
            className="sa-cable"
          />
          <Imprimante />
          <Couches />
          <Pictos />
          <NoeudSigp />
          {eclate &&
            anime &&
            RELEVES.map((r, i) => (
              <circle
                key={`p${i}`}
                r={i === enAvant ? 5 : 3.2}
                className={i === enAvant ? 'sa-paquet actif' : 'sa-paquet'}
              >
                <animateMotion
                  dur="2.4s"
                  begin={`${1.6 + i * 0.37}s`}
                  repeatCount="indefinite"
                  path={chemin(r)}
                />
              </circle>
            ))}
          {RELEVES.map((r, i) => {
            const [ax, ay] = ancre(r);
            const [ex, ey] = r.etiquette;
            const coude = r.cote === 'd' ? ex - 18 : ex + 18;
            return (
              <g
                key={`e${i}`}
                className={i === enAvant ? 'sa-releve actif' : 'sa-releve'}
                style={{ '--k': i } as CSSProperties}
                onPointerEnter={() => setSurvol(i)}
                onPointerLeave={() => setSurvol(null)}
              >
                <polyline points={`${ax},${ay} ${coude},${ey} ${ex},${ey}`} className="sa-trait" />
                <circle cx={ax} cy={ay} r={9} className="sa-onde" />
                <circle cx={ax} cy={ay} r={4} className={r.alerte ? 'sa-point alerte' : 'sa-point'} />
                <circle cx={ex} cy={ey} r={11} className={r.alerte ? 'sa-numero alerte' : 'sa-numero'} />
                <text x={ex} y={ey + 4} textAnchor="middle" className="sa-chiffre">
                  {i + 1}
                </text>
                <text
                  x={r.cote === 'd' ? ex + 18 : ex - 18}
                  y={ey + 5}
                  textAnchor={r.cote === 'd' ? 'start' : 'end'}
                  className="sa-libelle"
                >
                  {r.titre}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <aside className="sa-fiche" aria-label="Fiche du bien dans SIGP (exemple)">
        <header>
          <span className="sa-fiche-logo" aria-hidden />
          <div>
            <small>Fiche du bien · exemple</small>
            <strong>PC-COMPTA-03</strong>
          </div>
          <span className="sa-direct">Relevé à l’instant</span>
        </header>
        <ol>
          {RELEVES.map((r, i) => (
            <li
              key={r.titre}
              className={`${i === enAvant ? 'actif' : ''}${r.alerte ? ' alerte' : ''}`}
              style={{ '--k': i } as CSSProperties}
              onPointerEnter={() => setSurvol(i)}
              onPointerLeave={() => setSurvol(null)}
            >
              <span className="sa-fiche-num">{i + 1}</span>
              <span className="sa-fiche-titre">{r.titre}</span>
              <span className="sa-fiche-valeur">{r.valeur}</span>
            </li>
          ))}
        </ol>
        <p className="sa-jamais">
          <strong>Jamais relevé :</strong>
          {['Fichiers', 'Sites visités', 'Écran', 'Clavier'].map((t) => (
            <span key={t}>{t}</span>
          ))}
        </p>
      </aside>
    </div>
  );
}
