/** Libellé et couleur de chaque profil, pour l'en-tête et le badge professionnel. */

export interface MetaProfil {
  code: string;
  libelle: string;
  libelleCourt: string;
  couleur: string;
  /** Le plus petit passe devant quand une personne cumule les profils. */
  priorite: number;
}

const METAS: Record<string, MetaProfil> = {
  DIRECTEUR_PATRIMOINE: {
    code: 'DIRECTEUR_PATRIMOINE',
    libelle: 'Directeur du patrimoine',
    libelleCourt: 'Directeur patrimoine',
    couleur: '#ea580c',
    priorite: 10,
  },
  DIRECTEUR_FINANCIER: {
    code: 'DIRECTEUR_FINANCIER',
    libelle: 'Directeur financier',
    libelleCourt: 'Directeur financier',
    couleur: '#2563eb',
    priorite: 20,
  },
  GESTIONNAIRE_PATRIMOINE: {
    code: 'GESTIONNAIRE_PATRIMOINE',
    libelle: 'Gestionnaire patrimoine',
    libelleCourt: 'Gestionnaire',
    couleur: '#0d9488',
    priorite: 30,
  },
  COMPTABLE: {
    code: 'COMPTABLE',
    libelle: 'Comptable',
    libelleCourt: 'Comptable',
    couleur: '#059669',
    priorite: 40,
  },
  ADMIN_SYSTEME: {
    code: 'ADMIN_SYSTEME',
    libelle: 'Administrateur',
    libelleCourt: 'Administrateur',
    couleur: '#dc2626',
    priorite: 0,
  },
  ADMIN_FONCTIONNEL: {
    code: 'ADMIN_FONCTIONNEL',
    libelle: 'Administrateur fonctionnel',
    libelleCourt: 'Admin fonctionnel',
    couleur: '#7c3aed',
    priorite: 55,
  },
  RESPONSABLE_MAINTENANCE: {
    code: 'RESPONSABLE_MAINTENANCE',
    libelle: 'Responsable de l’entretien',
    libelleCourt: 'Entretien',
    couleur: '#b45309',
    priorite: 45,
  },
  GESTIONNAIRE_PARC_AUTO: {
    code: 'GESTIONNAIRE_PARC_AUTO',
    libelle: 'Gestionnaire des véhicules',
    libelleCourt: 'Véhicules',
    couleur: '#1d4ed8',
    priorite: 50,
  },
  MEMBRE_COMMISSION: {
    code: 'MEMBRE_COMMISSION',
    libelle: 'Membre de commission',
    libelleCourt: 'Commission',
    couleur: '#4f46e5',
    priorite: 60,
  },
  AGENT_INVENTAIRE: {
    code: 'AGENT_INVENTAIRE',
    libelle: 'Agent d’inventaire',
    libelleCourt: 'Inventaire',
    couleur: '#0284c7',
    priorite: 70,
  },
  AUDITEUR: {
    code: 'AUDITEUR',
    libelle: 'Auditeur',
    libelleCourt: 'Auditeur',
    couleur: '#be185d',
    priorite: 80,
  },
  DETENTEUR: {
    code: 'DETENTEUR',
    libelle: 'Détenteur',
    libelleCourt: 'Détenteur',
    couleur: '#475569',
    priorite: 90,
  },
};

export function metaProfil(code: string): MetaProfil {
  return (
    METAS[code] ?? {
      code,
      libelle: code.replaceAll('_', ' '),
      libelleCourt: code.replaceAll('_', ' '),
      couleur: '#334155',
      priorite: 100,
    }
  );
}

export function profilPrincipal(profils?: string[] | null): MetaProfil | null {
  const liste = (profils ?? []).filter(Boolean).map(metaProfil);
  if (liste.length === 0) return null;
  return [...liste].sort((a, b) => a.priorite - b.priorite)[0] ?? null;
}

export function libelleProfilCourt(profils?: string[] | null): string {
  return profilPrincipal(profils)?.libelleCourt ?? 'Compte SIGP';
}
