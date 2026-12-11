import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import { ErreurMetier } from '@sigp/shared-kernel';
import type { FastifyRequest } from 'fastify';

import { LIBELLES_MODULES, moduleDePermission } from '../modules-offre.js';
import { aLaPermission, type Acteur } from './acteur.js';

export interface ContexteEntite {
  /** Entités effectivement interrogées (une, ou toutes celles où le droit est détenu). */
  entiteIds: string[];
}

export const CLE_PERMISSION = 'sigp:permission';

/** Déclare la permission exigée par la route (matrice RBAC, contrôlée par la garde). */
export const PermissionExigee = (permission: string) => SetMetadata(CLE_PERMISSION, permission);

export const CLE_MODULE = 'sigp:module';

/**
 * Déclare le module d'offre SaaS exigé par la route, lorsque son droit est partagé avec le socle
 * (ex. comptes de service BI protégés par les droits « utilisateur »). Complète PermissionExigee.
 */
export const ModuleExige = (module: string) => SetMetadata(CLE_MODULE, module);

/** Refuse si l'offre d'une des entités interrogées n'inclut pas le module (null = sans abonnement). */
export function verifierModule(
  acteur: Acteur,
  entiteIds: readonly string[],
  module: string | undefined,
): void {
  if (!module) return;
  for (const id of entiteIds) {
    const inclus = acteur.modulesParEntite?.[id];
    if (inclus && !inclus.includes(module)) {
      throw new ErreurMetier(
        'MODULE_NON_INCLUS',
        `Fonction du module « ${LIBELLES_MODULES[module] ?? module} », non incluse dans votre offre. Passez à l’offre supérieure.`,
        { complements: { module } },
      );
    }
  }
}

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
    // Droit retiré par l'offre SaaS (et non par le profil) : message commercial explicite.
    const module = moduleDePermission(permissionEffective);
    const inclus = acteur.modulesParEntite?.[valeur];
    if (module && inclus && !inclus.includes(module)) {
      throw new ErreurMetier(
        'MODULE_NON_INCLUS',
        `Fonction du module « ${LIBELLES_MODULES[module] ?? module} », non incluse dans votre offre. Passez à l’offre supérieure.`,
        { complements: { module } },
      );
    }
    throw new ErreurMetier('ACCES_REFUSE', `Permission « ${permission} » absente sur cette entité.`);
  }
  return { entiteIds: [valeur] };
}

export const EntiteDeTravail = createParamDecorator(
  (autoriseToutes: boolean, contexte: ExecutionContext): ContexteEntite => {
    const requete = contexte.switchToHttp().getRequest<FastifyRequest>();
    const permission = Reflect.getMetadata(CLE_PERMISSION, contexte.getHandler()) as string | undefined;
    const module = Reflect.getMetadata(CLE_MODULE, contexte.getHandler()) as string | undefined;
    const entete = requete.headers['x-entite-id'];
    const resolu = resoudreEntiteDeTravail(
      typeof entete === 'string' ? entete : undefined,
      requete.acteur as Acteur,
      permission,
      autoriseToutes,
    );
    verifierModule(requete.acteur as Acteur, resolu.entiteIds, module);
    return resolu;
  },
);
