import type { PermissionEffective } from '@sigp/contracts';

export interface EntiteDeLActeur {
  id: string;
  code: string;
  raisonSociale: string;
  typeOrganisation: 'PARTICULIER' | 'PRIVE' | 'PUBLIC';
}

export interface PermissionBrute {
  permission: string;
  entiteId: string;
  origine: 'PROFIL' | 'DELEGATION';
  delegationId: string | null;
}

/** Utilisateur résolu pour la requête : identité, entités autorisées, droits par entité. */
export interface Acteur {
  /** Équipe d'exploitation de la plateforme : console seulement, aucun accès aux espaces clients. */
  plateforme?: true;
  utilisateurId: string;
  agentId: string;
  identifiant: string;
  nomComplet: string;
  email: string;
  profils: string[];
  entites: EntiteDeLActeur[];
  /** Dernière entité mémorisée, si elle fait encore partie du périmètre. */
  derniereEntiteId: string | null;
  permissions: PermissionBrute[];
  /** Double authentification exigée : mfa_force ou profil sensible actif (SEC-01, F-ADM-01). */
  mfaExigee?: boolean;
  /**
   * Modules SaaS inclus dans l'offre, par entité (null = pas d'abonnement, aucune restriction).
   * Les permissions ci-dessus sont déjà filtrées en conséquence.
   */
  modulesParEntite?: Record<string, string[] | null>;
  /** Offre SaaS souscrite, par entité (null = pas d'abonnement). */
  offreParEntite?: Record<string, { code: string; libelle: string } | null>;
  /**
   * Appel d'un logiciel tiers avec une clé d'accès (matrice n° 48) : il agit au nom de la personne
   * qui a créé la clé, limité à une entité et aux droits de la clé.
   */
  cleApi?: { id: string; prefixe: string; libelle: string };
}

/** Regroupe les droits bruts au format du contrat (une entrée par permission et par origine). */
export function permissionsEffectives(
  brutes: readonly PermissionBrute[],
  entiteId: string,
): PermissionEffective[] {
  const groupes = new Map<string, PermissionEffective>();
  for (const brute of brutes.filter((p) => p.entiteId === entiteId)) {
    const cle = `${brute.permission}|${brute.origine}|${brute.delegationId ?? ''}`;
    const existant = groupes.get(cle);
    if (existant) {
      existant.perimetre.entiteIds?.push(brute.entiteId);
    } else {
      groupes.set(cle, {
        permission: brute.permission,
        perimetre: { entiteIds: [brute.entiteId], inclureSousStructures: true },
        origine: brute.origine,
        ...(brute.delegationId ? { delegationId: brute.delegationId } : {}),
      });
    }
  }
  return [...groupes.values()];
}

export function aLaPermission(acteur: Acteur, permission: string, entiteId: string): boolean {
  return acteur.permissions.some((p) => p.permission === permission && p.entiteId === entiteId);
}
