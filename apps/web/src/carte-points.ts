import type { LieuCarte } from './api.js';

export interface Position {
  latitude: number;
  longitude: number;
}

/** Un point de la carte : tous les lieux qui partagent exactement la même position. */
export interface PointCarte extends Position {
  cle: string;
  lieux: LieuCarte[];
  nbBiens: number;
}

export function regrouperParPosition(lieux: readonly LieuCarte[]): PointCarte[] {
  const points = new Map<string, PointCarte>();
  for (const lieu of lieux) {
    if (lieu.latitude === undefined || lieu.longitude === undefined) continue;
    // Un bâtiment vide qui reprend la position de son site n'apporte rien à la carte.
    if (lieu.positionDe && lieu.nbBiens === 0) continue;
    const cle = `${lieu.latitude}|${lieu.longitude}`;
    const point = points.get(cle);
    if (point) {
      point.lieux.push(lieu);
      point.nbBiens += lieu.nbBiens;
    } else {
      points.set(cle, {
        cle,
        latitude: lieu.latitude,
        longitude: lieu.longitude,
        lieux: [lieu],
        nbBiens: lieu.nbBiens,
      });
    }
  }
  return [...points.values()];
}

/** Lieux sans position : ceux qui contiennent des biens d'abord, les sites entiers à part. */
export function lieuxAPlacer(lieux: readonly LieuCarte[]): { lieux: LieuCarte[]; sites: LieuCarte[] } {
  const sans = lieux
    .filter((l) => l.latitude === undefined)
    .sort((a, b) => b.nbBiens - a.nbBiens || a.libelle.localeCompare(b.libelle, 'fr'));
  return {
    lieux: sans.filter((l) => l.niveau === 'LOCAL' || (l.niveau !== 'SITE' && l.nbBiens > 0)),
    sites: sans.filter((l) => l.niveau === 'SITE'),
  };
}

const COTE_D_IVOIRE: [number, number, number] = [7.54, -5.55, 7];

const CENTRES: Record<string, [number, number, number]> = {
  CI: COTE_D_IVOIRE,
  SN: [14.5, -14.45, 7],
  BF: [12.24, -1.56, 7],
  ML: [14.5, -4.5, 6],
  BJ: [9.31, 2.32, 7],
  TG: [8.62, 0.82, 7],
  NE: [15.5, 8.1, 6],
  GW: [11.8, -15.18, 8],
};

/** Vue de départ d'une carte encore vide : latitude, longitude, zoom. */
export function centreDuPays(pays?: string): [number, number, number] {
  return (pays && CENTRES[pays]) || COTE_D_IVOIRE;
}
