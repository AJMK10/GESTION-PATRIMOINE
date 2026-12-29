/**
 * Page « Ce que SIGP gère » (#/biens) : les familles de biens que l'application crée au départ
 * (kit de démarrage, migrations V064 et V069), montrées en objets 3D animés plutôt qu'en texte.
 */
import './biens-3d.css';

import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';

import { Boite, deplacer, Disque, Panneau, Plaque, projeter } from './iso-3d.js';
import { reduireAnimations } from './motion.js';
import { AppelFinal3D, EnTetePage3D } from './pages-3d.js';

/* ------------------------------------------------------------------ Les objets */

const Ordinateur = () => (
  <g>
    <Boite x={2} y={12} z={3} l={44} p={2} h={30} c="#1e293b" />
    <Panneau face="y" fixe={14} a={[4, 6]} b={[44, 31]} fill="url(#bi-ecran)" />
    <Panneau face="y" fixe={14} a={[7, 26]} b={[22, 28]} fill="#fff" />
    <Panneau face="y" fixe={14} a={[7, 12]} b={[18, 22]} fill="#93c5fd" />
    <Panneau face="y" fixe={14} a={[20, 12]} b={[41, 22]} fill="#dbeafe" />
    <Boite x={2} y={14} l={44} p={30} h={3} c="#cbd5e1" />
    <Panneau face="z" fixe={3} a={[6, 17]} b={[42, 30]} fill="#94a3b8" />
    <Panneau face="z" fixe={3} a={[18, 33]} b={[30, 41]} fill="#b6c2d1" />
  </g>
);

const Telephone = () => (
  <g>
    <Boite x={30} y={8} l={14} p={3} h={28} c="#0f172a" />
    <Panneau face="y" fixe={11} a={[31.5, 2.5]} b={[42.5, 26]} fill="url(#bi-ecran)" />
    <Panneau face="y" fixe={11} a={[33, 18]} b={[41, 21]} fill="#fff" />
    <Boite x={4} y={20} l={28} p={22} h={2} c="#1e293b" />
    <Panneau face="z" fixe={2} a={[6, 22]} b={[30, 40]} fill="url(#bi-ecran-plat)" />
  </g>
);

const Imprimante = () => (
  <g>
    <Boite x={10} y={8} z={14} l={28} p={3} h={13} c="#f8fafc" />
    <Boite x={4} y={8} l={40} p={32} h={14} c="#e2e8f0" />
    <Panneau face="z" fixe={14} a={[30, 30]} b={[41, 37]} fill="#334155" />
    <Disque centre={[37, 33.5, 14.1]} r={1.3} plan="z" fill="#22c55e" />
    <Panneau face="y" fixe={40} a={[10, 7]} b={[38, 10]} fill="#334155" />
    <Plaque
      p={[
        [12, 40, 8.6],
        [36, 40, 8.6],
        [36, 50, 7],
        [12, 50, 7],
      ]}
      fill="#fff"
      stroke="#cbd5e1"
      strokeWidth={0.4}
    />
  </g>
);

const Bureau = () => (
  <g>
    <Boite x={4} y={6} l={3} p={28} h={18} c="#92400e" />
    <Boite x={30} y={6} z={9} l={11} p={28} h={9} c="#b45309" />
    <Boite x={41} y={6} l={3} p={28} h={18} c="#92400e" />
    <Boite x={2} y={4} z={18} l={44} p={32} h={3} c="#c2410c" haut="#d97706" />
    <Boite x={10} y={8} z={21} l={14} p={10} h={1.5} c="#1e293b" />
    <Boite x={22} y={42} l={4} p={4} h={10} c="#334155" />
    <Boite x={15} y={36} z={10} l={18} p={14} h={3} c="#1d4ed8" />
    <Boite x={15} y={48} z={13} l={18} p={3} h={16} c="#1e40af" />
  </g>
);

const Vehicule = () => (
  <g>
    <Boite x={0} y={12} z={4} l={50} p={24} h={11} c="#2563eb" />
    <Boite x={12} y={14} z={15} l={25} p={20} h={10} c="#3b82f6" />
    <Panneau face="y" fixe={34} a={[14, 17]} b={[24, 23.5]} fill="#dbeafe" />
    <Panneau face="y" fixe={34} a={[25.5, 17]} b={[35, 23.5]} fill="#dbeafe" />
    <Panneau face="x" fixe={37} a={[16, 17]} b={[32, 23.5]} fill="#eff6ff" />
    <Panneau face="x" fixe={50} a={[14, 9]} b={[18, 12]} fill="#fde68a" />
    <Panneau face="x" fixe={50} a={[30, 9]} b={[34, 12]} fill="#fde68a" />
    <Disque centre={[11, 36.2, 5]} r={5.5} plan="y" fill="#0f172a" />
    <Disque centre={[11, 36.4, 5]} r={2.4} plan="y" fill="#94a3b8" />
    <Disque centre={[40, 36.2, 5]} r={5.5} plan="y" fill="#0f172a" />
    <Disque centre={[40, 36.4, 5]} r={2.4} plan="y" fill="#94a3b8" />
  </g>
);

const Machine = () => (
  <g>
    <Boite x={2} y={6} l={44} p={36} h={8} c="#475569" />
    <Boite x={8} y={16} z={8} l={18} p={20} h={3} c="#64748b" />
    <Boite x={12} y={21} z={11} l={9} p={9} h={6} c="#cbd5e1" />
    <Boite x={15} y={14} z={24} l={4} p={4} h={14} c="#94a3b8" />
    <Boite x={30} y={10} z={8} l={10} p={10} h={36} c="#f59e0b" />
    <Panneau face="y" fixe={20} a={[32, 30]} b={[38, 36]} fill="#dc2626" />
    <Boite x={10} y={11} z={38} l={30} p={10} h={7} c="#f59e0b" />
  </g>
);

const Climatisation = () => (
  <g>
    <Boite x={14} y={2} l={34} p={22} h={20} c="#eab308" />
    <Boite x={38} y={8} z={20} l={4} p={4} h={9} c="#475569" />
    {[6, 9, 12, 15].map((z) => (
      <Panneau key={z} face="y" fixe={24} a={[18, z]} b={[34, z + 1.3]} fill="#854d0e" />
    ))}
    <Panneau face="y" fixe={24} a={[38, 6]} b={[45, 16]} fill="#1e293b" />
    <Disque centre={[41.5, 24.1, 13]} r={1.2} plan="y" fill="#22c55e" />
    <Boite x={2} y={28} l={22} p={14} h={17} c="#f1f5f9" />
    <Disque centre={[13, 42.1, 8.5]} r={6} plan="y" fill="#94a3b8" />
    <Disque centre={[13, 42.2, 8.5]} r={4.6} plan="y" fill="#334155" />
    <Disque centre={[13, 42.3, 8.5]} r={1.2} plan="y" fill="#cbd5e1" />
  </g>
);

const Amenagement = () => (
  <g>
    <Boite l={50} p={50} h={2} c="#e2e8f0" />
    {[12.5, 25, 37.5].map((v) => (
      <g key={v}>
        <Plaque
          p={[
            [v, 0, 2.05],
            [v + 0.4, 0, 2.05],
            [v + 0.4, 50, 2.05],
            [v, 50, 2.05],
          ]}
          fill="#cbd5e1"
        />
        <Plaque
          p={[
            [0, v, 2.05],
            [50, v, 2.05],
            [50, v + 0.4, 2.05],
            [0, v + 0.4, 2.05],
          ]}
          fill="#cbd5e1"
        />
      </g>
    ))}
    <Boite x={0} y={0} z={2} l={50} p={3} h={26} c="#f8fafc" />
    <Panneau face="y" fixe={3} a={[14, 11]} b={[40, 23]} fill="#bfdbfe" />
    <Panneau face="y" fixe={3} a={[26.6, 11]} b={[27.4, 23]} fill="#f8fafc" />
    <Boite x={0} y={3} z={2} l={3} p={47} h={26} c="#f1f5f9" />
    <Panneau face="x" fixe={3} a={[18, 2]} b={[30, 20]} fill="#b45309" />
    <Boite x={26} y={30} z={2} l={20} p={12} h={12} c="#2563eb" haut="#f8fafc" />
  </g>
);

const Batiment = () => {
  const etages = [8, 18, 28, 38, 48];
  return (
    <g>
      <Boite x={6} y={6} l={38} p={32} h={60} c="#e2e8f0" />
      {etages.map((z) => (
        <g key={z}>
          {[9, 18, 27].map((y) => (
            <Panneau key={`x${y}`} face="x" fixe={44} a={[y, z]} b={[y + 6, z + 6]} fill="#60a5fa" />
          ))}
          {[10, 18.5, 27, 35.5].map((x) => (
            <Panneau key={`y${x}`} face="y" fixe={38} a={[x, z]} b={[x + 5, z + 6]} fill="#93c5fd" />
          ))}
        </g>
      ))}
      <Panneau face="y" fixe={38} a={[20, 0]} b={[29, 6]} fill="#1e3a8a" />
      <Boite x={6} y={6} z={60} l={38} p={32} h={2} c="#cbd5e1" />
      <Boite x={14} y={12} z={62} l={10} p={8} h={5} c="#94a3b8" />
    </g>
  );
};

const Terrain = () => (
  <g>
    <Boite l={50} p={50} h={3} c="#22c55e" haut="#86efac" />
    <Boite x={14} y={14} z={3} l={3} p={3} h={10} c="#92400e" />
    <Boite x={9} y={9} z={13} l={13} p={13} h={12} c="#16a34a" />
    <Boite x={11} y={11} z={25} l={9} p={9} h={6} c="#22c55e" />
    <Boite x={32} y={8} z={3} l={3} p={3} h={9} c="#ef4444" haut="#fff" />
    {[2, 12, 22, 32, 42].map((v) => (
      <g key={v}>
        <Boite x={v} y={47} z={3} l={2} p={2} h={7} c="#a16207" />
      </g>
    ))}
    {[2, 12, 22, 32].map((v) => (
      <Boite key={`x${v}`} x={47} y={v} z={3} l={2} p={2} h={7} c="#a16207" />
    ))}
    <Plaque
      p={[
        [2, 49, 8],
        [49, 49, 8],
        [49, 49, 9],
        [2, 49, 9],
      ]}
      fill="#ca8a04"
    />
    <Plaque
      p={[
        [49, 2, 8],
        [49, 49, 8],
        [49, 49, 9],
        [49, 2, 9],
      ]}
      fill="#a16207"
    />
  </g>
);

const Logiciel = () => (
  <g>
    <Boite x={10} y={32} l={28} p={14} h={2} c="#1e293b" />
    <Panneau face="z" fixe={2} a={[14, 35]} b={[20, 40]} fill="#fbbf24" />
    <g className="bi-plane">
      <Boite x={4} y={16} z={12} l={42} p={3} h={32} c="#ffffff" />
      <Panneau face="y" fixe={19} a={[4, 40]} b={[46, 44]} fill="#2563eb" />
      {[
        [8, 34, 30],
        [12, 30, 40],
        [12, 26, 34],
        [8, 22, 26],
        [12, 18, 38],
      ].map(([x, z, fin]) => (
        <Panneau
          key={z}
          face="y"
          fixe={19}
          a={[x!, z!]}
          b={[fin!, z! + 1.6]}
          fill={z === 26 ? '#60a5fa' : '#cbd5e1'}
        />
      ))}
    </g>
  </g>
);

const Caisses = () => (
  <g>
    <Boite x={4} y={8} l={22} p={22} h={18} c="#d6a46a" />
    <Panneau face="z" fixe={18.05} a={[13.5, 8]} b={[16.5, 30]} fill="#b7834a" />
    <Boite x={8} y={12} z={18} l={15} p={15} h={12} c="#e0b47c" />
    <Boite x={26} y={24} l={22} p={22} h={14} c="#c99456" />
    <Panneau face="z" fixe={14.05} a={[26, 33.5]} b={[48, 36.5]} fill="#a97738" />
  </g>
);

const Television = () => (
  <g>
    <Boite x={16} y={22} l={18} p={8} h={2} c="#334155" />
    <Boite x={23} y={23} z={2} l={4} p={3} h={7} c="#475569" />
    <Boite x={2} y={20} z={8} l={46} p={3} h={28} c="#0f172a" />
    <Panneau face="y" fixe={23} a={[4, 10]} b={[46, 34]} fill="url(#bi-ecran)" />
    <Plaque
      p={[
        [6, 23.05, 11],
        [20, 23.05, 24],
        [32, 23.05, 11],
      ]}
      fill="#1e40af"
    />
    <Disque centre={[38, 23.1, 28]} r={3} plan="y" fill="#fde68a" />
    <Boite x={8} y={32} l={34} p={5} h={3} c="#1e293b" />
  </g>
);

const Electromenager = () => (
  <g>
    <Boite x={2} y={4} l={20} p={20} h={48} c="#f1f5f9" />
    <Panneau face="y" fixe={24} a={[2, 32]} b={[22, 32.6]} fill="#94a3b8" />
    <Panneau face="y" fixe={24} a={[18, 36]} b={[19.2, 46]} fill="#64748b" />
    <Panneau face="y" fixe={24} a={[18, 20]} b={[19.2, 29]} fill="#64748b" />
    <Boite x={24} y={18} l={22} p={22} h={24} c="#ffffff" />
    <Panneau face="y" fixe={40} a={[24, 19]} b={[46, 24]} fill="#e2e8f0" />
    <Disque centre={[41, 40.1, 21.5]} r={1.3} plan="y" fill="#2563eb" />
    <Disque centre={[35, 40.1, 10]} r={7} plan="y" fill="#cbd5e1" />
    <Disque centre={[35, 40.2, 10]} r={5.2} plan="y" fill="#1e293b" />
    <Disque centre={[33.5, 40.3, 11.5]} r={1.6} plan="y" fill="#475569" />
  </g>
);

const Outils = () => (
  <g>
    <Boite x={38} y={8} l={8} p={1.5} h={12} c="#64748b" />
    <Boite x={41} y={8.2} z={12} l={2} p={1} h={26} c="#a16207" />
    <Boite x={38} y={8} z={38} l={8} p={2} h={2} c="#1e293b" />
    <Boite x={4} y={20} l={30} p={16} h={12} c="#dc2626" />
    <Boite x={4} y={20} z={12} l={30} p={16} h={2} c="#b91c1c" />
    <Boite x={14} y={27} z={14} l={10} p={2} h={3} c="#1e293b" />
    <Panneau face="y" fixe={36} a={[16, 6]} b={[22, 9]} fill="#fbbf24" />
  </g>
);

const Canape = () => (
  <g>
    <Boite x={2} y={12} l={46} p={5} h={22} c="#475569" />
    <Boite x={0} y={12} l={4} p={26} h={15} c="#475569" />
    <Boite x={2} y={17} l={46} p={21} h={9} c="#64748b" />
    <Boite x={5} y={18} z={9} l={20} p={17} h={4} c="#94a3b8" />
    <Boite x={25} y={18} z={9} l={20} p={17} h={4} c="#94a3b8" />
    <Boite x={46} y={12} l={4} p={26} h={15} c="#475569" />
  </g>
);

const Bijoux = () => {
  const [cx, cy] = projeter([25, 25, 34]);
  return (
    <g>
      <Boite x={8} y={22} l={30} p={20} h={10} c="#9d174d" />
      <Panneau face="z" fixe={10.05} a={[11, 25]} b={[35, 39]} fill="#500724" />
      <Disque centre={[23, 32, 14]} r={5} plan="x" fill="#fbbf24" />
      <Disque centre={[23.1, 32, 14]} r={3.6} plan="x" fill="#500724" />
      <g className="bi-plane">
        <g transform={`translate(${cx} ${cy})`}>
          <polygon points="-13,-8 -8,-14 8,-14 13,-8" fill="#a5f3fc" />
          <polygon points="-13,-8 0,-8 0,7" fill="#22d3ee" />
          <polygon points="0,-8 13,-8 0,7" fill="#0891b2" />
          <polyline points="-8,-14 -4,-8 0,-14 4,-8 8,-14" fill="none" stroke="#ecfeff" strokeWidth={0.7} />
          <path
            className="bi-eclat"
            d="M14 -20 l1.4 3.6 3.6 1.4 -3.6 1.4 -1.4 3.6 -1.4 -3.6 -3.6 -1.4 3.6 -1.4z"
            fill="#fff"
          />
        </g>
      </g>
    </g>
  );
};

/** Les familles créées au départ dans l'application (mêmes libellés que dans SIGP). */
type Famille = { code: string; nom: string; objet: () => ReactNode; mois: number | null; qr: boolean };

const ORGANISATIONS: Famille[] = [
  { code: 'INFO', nom: 'Matériel informatique', objet: Ordinateur, mois: 36, qr: true },
  { code: 'TEL', nom: 'Téléphones et tablettes', objet: Telephone, mois: 36, qr: true },
  { code: 'BUR', nom: 'Matériel de bureau', objet: Imprimante, mois: 60, qr: true },
  { code: 'MOB', nom: 'Mobilier', objet: Bureau, mois: 120, qr: true },
  { code: 'VEH', nom: 'Véhicules', objet: Vehicule, mois: 60, qr: true },
  { code: 'MAT', nom: 'Machines et outillage', objet: Machine, mois: 60, qr: true },
  { code: 'CLIM', nom: 'Climatiseurs et groupes électrogènes', objet: Climatisation, mois: 60, qr: true },
  { code: 'AGE', nom: 'Aménagements et installations', objet: Amenagement, mois: 120, qr: true },
  { code: 'BAT', nom: 'Bâtiments', objet: Batiment, mois: 240, qr: true },
  { code: 'TER', nom: 'Terrains', objet: Terrain, mois: null, qr: false },
  { code: 'LOG', nom: 'Logiciels et licences', objet: Logiciel, mois: 36, qr: false },
  { code: 'DIV', nom: 'Autres équipements', objet: Caisses, mois: 60, qr: true },
];

const PARTICULIERS: Famille[] = [
  { code: 'TEL', nom: 'Téléphones et tablettes', objet: Telephone, mois: 36, qr: true },
  { code: 'INFO', nom: 'Ordinateurs', objet: Ordinateur, mois: 36, qr: true },
  { code: 'TV', nom: 'Télévision et son', objet: Television, mois: 60, qr: true },
  { code: 'ELEC', nom: 'Électroménager', objet: Electromenager, mois: 60, qr: true },
  { code: 'CLIM', nom: 'Climatiseurs et groupes électrogènes', objet: Climatisation, mois: 60, qr: true },
  { code: 'OUT', nom: 'Outils et jardin', objet: Outils, mois: 60, qr: true },
  { code: 'MOB', nom: 'Meubles', objet: Canape, mois: 120, qr: true },
  { code: 'BIJ', nom: 'Bijoux et objets de valeur', objet: Bijoux, mois: null, qr: false },
  { code: 'DIV', nom: 'Autres objets', objet: Caisses, mois: 60, qr: true },
];

const duree = (mois: number | null): string => (mois === null ? 'Non amorti' : `${mois / 12} ans`);

/** Dégradés partagés par tous les écrans dessinés. */
function Definitions() {
  return (
    <svg width="0" height="0" className="bi-defs" aria-hidden>
      <defs>
        <linearGradient id="bi-ecran" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3b82f6" />
          <stop offset="1" stopColor="#1e3a8a" />
        </linearGradient>
        <linearGradient id="bi-ecran-plat" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#60a5fa" />
          <stop offset="1" stopColor="#1d4ed8" />
        </linearGradient>
      </defs>
    </svg>
  );
}

/* ------------------------------------------------------------------ Petit QR dessiné */

const MOTIF_QR = ['1110101', '1010011', '1110110', '0001010', '1101111', '0110101', '1011101'];

function MiniQr() {
  return (
    <svg viewBox="0 0 7 7" className="bi-qr-motif" aria-hidden>
      {MOTIF_QR.flatMap((ligne, y) =>
        [...ligne].map((v, x) =>
          v === '1' ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} /> : null,
        ),
      )}
    </svg>
  );
}

/* ------------------------------------------------------------------ Le tapis roulant */

const SUR_LE_TAPIS = [Ordinateur, Vehicule, Imprimante, Machine, Telephone, Bureau, Climatisation, Caisses];
const LONGUEUR = 600;
const PAS = 2.6;

function TapisRoulant() {
  const fin = projeter([LONGUEUR, 0, 0]);
  const duree = SUR_LE_TAPIS.length * PAS;
  const style = {
    '--dx': `${fin[0]}px`,
    '--dy': `${fin[1]}px`,
    '--duree': `${duree}s`,
  } as CSSProperties;
  const rouleaux = Array.from({ length: 30 }, (_, i) => i * 24 - 40);
  return (
    <div className="bi-tapis" style={style}>
      <svg
        viewBox="-110 -95 710 490"
        role="img"
        aria-label="Des biens de toutes sortes passent sous le portique SIGP et ressortent étiquetés."
      >
        <ellipse cx={250} cy={210} rx={420} ry={90} fill="url(#bi-sol)" />
        <defs>
          <radialGradient id="bi-sol">
            <stop offset="0" stopColor="#dbeafe" />
            <stop offset="1" stopColor="#dbeafe" stopOpacity={0} />
          </radialGradient>
          <clipPath id="bi-tapis-dessus">
            <polygon
              points={[
                projeter([-40, 0, 0]),
                projeter([660, 0, 0]),
                projeter([660, 60, 0]),
                projeter([-40, 60, 0]),
              ]
                .map((p) => p.join(','))
                .join(' ')}
            />
          </clipPath>
        </defs>
        <Boite x={-40} y={0} z={-14} l={700} p={60} h={14} c="#334155" haut="#1e293b" />
        <g clipPath="url(#bi-tapis-dessus)">
          <g className="bi-rouleaux">
            {rouleaux.map((x) => (
              <Plaque
                key={x}
                p={[
                  [x, 0, 0],
                  [x + 2, 0, 0],
                  [x + 2, 60, 0],
                  [x, 60, 0],
                ]}
                fill="#475569"
              />
            ))}
          </g>
        </g>
        {/* Pied arrière du portique, derrière les objets */}
        <Boite x={300} y={-16} z={-14} l={14} p={10} h={112} c="#1d4ed8" />
        {SUR_LE_TAPIS.map((Objet, i) => (
          <g key={i} className="bi-sur-tapis" style={{ '--i': i } as CSSProperties}>
            <g transform={deplacer([-34, 8, 0], 0.86)}>
              <Objet />
            </g>
            <g className="bi-tapis-badge" transform={deplacer([-10, 32, 62])}>
              <rect x={-11} y={-11} width={22} height={22} rx={4} fill="#fff" stroke="#bfdbfe" />
              <g transform="translate(-7 -7) scale(2)">
                {MOTIF_QR.flatMap((ligne, y) =>
                  [...ligne].map((v, x) =>
                    v === '1' ? (
                      <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#0b1f3a" />
                    ) : null,
                  ),
                )}
              </g>
              <circle cx={11} cy={-11} r={6} fill="#22c55e" />
              <path d="M8.3 -11 l2 2 3.6 -4" stroke="#fff" strokeWidth={1.6} fill="none" />
            </g>
          </g>
        ))}
        {/* Faisceau de lecture, pied avant et traverse du portique, devant les objets */}
        <Plaque
          className="bi-faisceau"
          p={[
            [306, -6, 96],
            [306, 66, 96],
            [306, 66, 0],
            [306, -6, 0],
          ]}
          fill="url(#bi-lumiere)"
        />
        <defs>
          <linearGradient id="bi-lumiere" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#60a5fa" stopOpacity={0.55} />
            <stop offset="1" stopColor="#60a5fa" stopOpacity={0.04} />
          </linearGradient>
        </defs>
        <Boite x={300} y={66} z={-14} l={14} p={10} h={112} c="#2563eb" />
        <Boite x={300} y={-16} z={98} l={14} p={92} h={16} c="#2563eb" />
        <Panneau face="y" fixe={76} a={[300, 100]} b={[314, 112]} fill="#1d4ed8" />
        <g transform={`${deplacer([314, 30, 106])} matrix(0.866 -0.5 0 1 0 0)`}>
          <text className="bi-portique-nom" x={0} y={4} textAnchor="middle">
            SIGP
          </text>
        </g>
        <Panneau face="x" fixe={314.1} a={[-12, 99.5]} b={[72, 100.5]} fill="#93c5fd" className="bi-led" />
      </svg>
    </div>
  );
}

/* ------------------------------------------------------------------ Les vitrines */

function Vitrine({ famille, i }: { famille: Famille; i: number }) {
  const Objet = famille.objet;
  return (
    <li className="bi-vitrine" style={{ '--i': i } as CSSProperties}>
      <div className="bi-scene">
        <svg viewBox="-66 -84 132 152" aria-hidden>
          <Boite x={-8} y={-8} z={-5} l={66} p={66} h={5} c="#e2e8f0" haut="#f8fbff" />
          <ellipse className="bi-ombre" cx={0} cy={26} rx={30} ry={13} fill="#94a3b8" opacity={0.25} />
          <g className="bi-objet">
            <Objet />
          </g>
        </svg>
        {famille.qr && (
          <span className="bi-etiquette" aria-hidden>
            <MiniQr />
          </span>
        )}
        <span className="bi-balayage" aria-hidden />
      </div>
      <h3>{famille.nom}</h3>
      <p className="bi-puces">
        <span className={famille.qr ? 'bi-puce qr' : 'bi-puce'}>
          {famille.qr ? 'Étiquette QR' : 'Sans étiquette'}
        </span>
        <span className="bi-puce">{duree(famille.mois)}</span>
      </p>
    </li>
  );
}

function VitrinePlus({ i }: { i: number }) {
  return (
    <li className="bi-vitrine bi-vitrine-plus" style={{ '--i': i } as CSSProperties}>
      <div className="bi-scene">
        <span className="bi-plus" aria-hidden>
          +
        </span>
      </div>
      <h3>Vos propres familles</h3>
      <p className="bi-puces">
        <span className="bi-puce">À votre mesure</span>
      </p>
    </li>
  );
}

export function PageBiens() {
  const [particulier, setParticulier] = useState(false);
  const familles = particulier ? PARTICULIERS : ORGANISATIONS;
  // Les vitrines se posent une à une quand la grille arrive à l'écran (et à chaque bascule).
  const grille = useRef<HTMLDivElement>(null);
  const [vu, setVu] = useState(false);
  useEffect(() => {
    const el = grille.current;
    if (!el || reduireAnimations() || !('IntersectionObserver' in window)) {
      setVu(true);
      return;
    }
    const o = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setVu(true);
          o.disconnect();
        }
      },
      { threshold: 0.15 },
    );
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return (
    <>
      <Definitions />
      <EnTetePage3D
        etiquette="Ce que SIGP gère"
        debut="Tout ce que vous possédez,"
        accent="suivi au même endroit."
        texte="Du téléphone au bâtiment, chaque bien a sa fiche, son étiquette et son amortissement."
      />

      <section className="bi-section-tapis" aria-label="Tous les biens passent par SIGP">
        <div className="conteneur">
          <TapisRoulant />
        </div>
      </section>

      <section className="section bi-catalogue">
        <div className="conteneur">
          <div className="titre-section" data-apparition>
            <p className="surtitre">Prêtes dès l’ouverture</p>
            <h2>{familles.length} familles de biens, déjà réglées</h2>
          </div>
          <div className="bi-bascule" data-apparition>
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
          </div>
          <div ref={grille}>
            <ul
              className={`bi-grille${particulier ? ' particulier' : ''}${vu ? ' vu' : ''}`}
              key={String(particulier)}
            >
              {familles.map((f, i) => (
                <Vitrine key={f.code} famille={f} i={i} />
              ))}
              <VitrinePlus i={familles.length} />
            </ul>
          </div>
        </div>
      </section>

      <AppelFinal3D />
    </>
  );
}
