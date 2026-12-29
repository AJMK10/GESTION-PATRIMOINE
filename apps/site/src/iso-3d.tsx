/**
 * Dessin isométrique en SVG : des volumes (boîtes, plaques, disques) posés dans un repère 3D et
 * projetés à 30°. Sert aux objets de la page « Ce que SIGP gère » et au schéma de l'agent.
 * Repère : x part vers la droite-bas, y vers la gauche-bas, z vers le haut.
 */
import type { SVGProps } from 'react';

export type P3 = [number, number, number];

const COS = 0.866;

export function projeter([x, y, z]: P3): [number, number] {
  return [(x - y) * COS, (x + y) * 0.5 - z];
}

export const points = (liste: P3[]): string =>
  liste
    .map((p) => {
      const [a, b] = projeter(p);
      return `${a.toFixed(1)},${b.toFixed(1)}`;
    })
    .join(' ');

/** Couleur éclaircie (t > 0) ou assombrie (t < 0). */
export function nuance(hex: string, t: number): string {
  const n = parseInt(hex.slice(1), 16);
  const canaux = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) =>
    Math.round(t >= 0 ? c + (255 - c) * t : c * (1 + t)),
  );
  return `#${canaux.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

type Teinte = { c: string; haut?: string; className?: string };

/** Un pavé : on dessine les trois faces visibles (dessus, face droite, face gauche). */
export function Boite({
  x = 0,
  y = 0,
  z = 0,
  l,
  p,
  h,
  c,
  haut,
  className,
}: { x?: number; y?: number; z?: number; l: number; p: number; h: number } & Teinte) {
  return (
    <g className={className}>
      <polygon
        points={points([
          [x + l, y, z],
          [x + l, y + p, z],
          [x + l, y + p, z + h],
          [x + l, y, z + h],
        ])}
        fill={nuance(c, -0.22)}
      />
      <polygon
        points={points([
          [x, y + p, z],
          [x + l, y + p, z],
          [x + l, y + p, z + h],
          [x, y + p, z + h],
        ])}
        fill={nuance(c, -0.08)}
      />
      <polygon
        points={points([
          [x, y, z + h],
          [x + l, y, z + h],
          [x + l, y + p, z + h],
          [x, y + p, z + h],
        ])}
        fill={haut ?? nuance(c, 0.14)}
      />
    </g>
  );
}

/** Une surface plane quelconque (écran, fenêtre, porte…). */
export function Plaque({ p, ...reste }: { p: P3[] } & Omit<SVGProps<SVGPolygonElement>, 'points'>) {
  return <polygon points={points(p)} {...reste} />;
}

/** Rectangle posé sur une face : `face` dit quel axe est constant. */
export function Panneau({
  face,
  a,
  b,
  fixe,
  fill,
  className,
}: {
  face: 'x' | 'y' | 'z';
  a: [number, number];
  b: [number, number];
  fixe: number;
  fill: string;
  className?: string;
}) {
  const [a1, a2] = a;
  const [b1, b2] = b;
  const coins: P3[] =
    face === 'y'
      ? [
          [a1, fixe, a2],
          [b1, fixe, a2],
          [b1, fixe, b2],
          [a1, fixe, b2],
        ]
      : face === 'x'
        ? [
            [fixe, a1, a2],
            [fixe, b1, a2],
            [fixe, b1, b2],
            [fixe, a1, b2],
          ]
        : [
            [a1, a2, fixe],
            [b1, a2, fixe],
            [b1, b2, fixe],
            [a1, b2, fixe],
          ];
  return <Plaque p={coins} fill={fill} className={className} />;
}

/** Un disque (roue, hublot, ventilateur) dans le plan d'une face. */
export function Disque({
  centre: [cx, cy, cz],
  r,
  plan,
  fill,
  className,
}: {
  centre: P3;
  r: number;
  plan: 'x' | 'y' | 'z';
  fill: string;
  className?: string;
}) {
  const liste: P3[] = [];
  for (let i = 0; i < 24; i++) {
    const t = (i / 24) * Math.PI * 2;
    const u = Math.cos(t) * r;
    const v = Math.sin(t) * r;
    liste.push(
      plan === 'z' ? [cx + u, cy + v, cz] : plan === 'y' ? [cx + u, cy, cz + v] : [cx, cy + u, cz + v],
    );
  }
  return <Plaque p={liste} fill={fill} className={className} />;
}

/** Translation SVG d'un point 3D (pour poser un groupe ailleurs dans la scène). */
export function deplacer(p: P3, echelle = 1): string {
  const [a, b] = projeter(p);
  return `translate(${a.toFixed(1)} ${b.toFixed(1)})${echelle !== 1 ? ` scale(${echelle})` : ''}`;
}
