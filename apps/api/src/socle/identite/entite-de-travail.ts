import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyRequest } from 'fastify';

import { aLaPermission, type Acteur } from './acteur.js';

export interface ContexteEntite {
  /** Entités effectivement interrogées (une, ou toutes celles où le droit est détenu). */
  entiteIds: string[];
}

export const CLE_PERMISSION = 'sigp:permission';

/** Déclare la permission exigée par la route (matrice RBAC, contrôlée par la garde). */
export const PermissionExigee = (permission: string) => SetMetadata(CLE_PERMISSION, permission);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Entité de travail (US-007) : lue depuis `X-Entite-Id`, jamais déduite.
 * `TOUTES` n'est accepté que sur les routes qui l'autorisent et se limite aux entités
 * où l'acteur détient la permission de la route.
 */
export function resoudreEntiteDeTravail(
  valeur: string | undefined,
  acteur: Acteur,
  permission: string | undefined,
  autoriseToutes: boolean,
): ContexteEntite {
  if (!valeur) {
    throw new ErreurMetier('ENTITE_DE_TRAVAIL_ABSENTE', "L'en-tête X-Entite-Id est obligatoire (US-007).");
  }

  const entitesAutorisees = acteur.entites.map((e) => e.id);
  const permissionEffective = permission && permission !== 'authentifie' ? permission : undefined;
  if (valeur === 'TOUTES') {
    if (!autoriseToutes) {
      throw new ErreurMetier('ENTITE_DE_TRAVAIL_NON_AUTORISEE', 'Cette opération exige une entité précise.');
    }
    const entiteIds = entitesAutorisees.filter(
      (id) => !permissionEffective || aLaPermission(acteur, permissionEffective, id),
    );
    if (entiteIds.length === 0) {
      throw new ErreurMetier('ACCES_REFUSE', `Permission « ${permission} » absente sur toutes les entités.`);
    }
    return { entiteIds };
  }

  if (!UUID.test(valeur) || !entitesAutorisees.includes(valeur)) {
    throw new ErreurMetier('ENTITE_DE_TRAVAIL_NON_AUTORISEE', "Entité hors du périmètre de l'acteur.", {
      regle: 'RG-T01',
    });
  }
  if (typeof permissionEffective === 'string' && !aLaPermission(acteur, permissionEffective, valeur)) {
    throw new ErreurMetier('ACCES_REFUSE', `Permission « ${permission} » absente sur cette entité.`);
  }
  return { entiteIds: [valeur] };
}

export const EntiteDeTravail = createParamDecorator(
  (autoriseToutes: boolean, contexte: ExecutionContext): ContexteEntite => {
    const requete = contexte.switchToHttp().getRequest<FastifyRequest>();
    const permission = Reflect.getMetadata(CLE_PERMISSION, contexte.getHandler()) as string | undefined;
    const entete = requete.headers['x-entite-id'];
    return resoudreEntiteDeTravail(
      typeof entete === 'string' ? entete : undefined,
      requete.acteur as Acteur,
      permission,
      autoriseToutes,
    );
  },
);
