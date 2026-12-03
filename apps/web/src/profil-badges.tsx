/** Badges bouclier type « certified » par profil métier. */

export interface MetaProfil {
  code: string;
  sigle: string;
  /** Texte court sur la bande colorée (majuscules). */
  bande: string;
  libelle: string;
  libelleCourt: string;
  /** Dégradé de la bande centrale. */
  bandeDebut: string;
  bandeFin: string;
  priorite: number;
}

const METAS: Record<string, MetaProfil> = {
  DIRECTEUR_PATRIMOINE: {
    code: 'DIRECTEUR_PATRIMOINE',
    sigle: 'DIR',
    bande: 'DIRECTEUR',
    libelle: 'Directeur du patrimoine',
    libelleCourt: 'Directeur patrimoine',
    bandeDebut: '#f59e0b',
    bandeFin: '#ea580c',
    priorite: 10,
  },
  DIRECTEUR_FINANCIER: {
    code: 'DIRECTEUR_FINANCIER',
    sigle: 'DAF',
    bande: 'FINANCIER',
    libelle: 'Directeur financier',
    libelleCourt: 'Directeur financier',
    bandeDebut: '#a78bfa',
    bandeFin: '#2563eb',
    priorite: 20,
  },
  GESTIONNAIRE_PATRIMOINE: {
    code: 'GESTIONNAIRE_PATRIMOINE',
    sigle: 'GEST',
    bande: 'GESTION',
    libelle: 'Gestionnaire patrimoine',
    libelleCourt: 'Gestionnaire',
    bandeDebut: '#22d3ee',
    bandeFin: '#0d9488',
    priorite: 30,
  },
  COMPTABLE: {
    code: 'COMPTABLE',
    sigle: 'CPT',
    bande: 'COMPTABLE',
    libelle: 'Comptable',
    libelleCourt: 'Comptable',
    bandeDebut: '#4ade80',
    bandeFin: '#059669',
    priorite: 40,
  },
  ADMIN_SYSTEME: {
    code: 'ADMIN_SYSTEME',
    sigle: 'ADM',
    bande: 'ADMIN',
    libelle: 'Administrateur système',
    libelleCourt: 'Admin système',
    bandeDebut: '#fb7185',
    bandeFin: '#dc2626',
    priorite: 50,
  },
  ADMIN_FONCTIONNEL: {
    code: 'ADMIN_FONCTIONNEL',
    sigle: 'AFN',
    bande: 'ADMIN',
    libelle: 'Administrateur fonctionnel',
    libelleCourt: 'Admin fonctionnel',
    bandeDebut: '#e879f9',
    bandeFin: '#7c3aed',
    priorite: 55,
  },
  MEMBRE_COMMISSION: {
    code: 'MEMBRE_COMMISSION',
    sigle: 'COM',
    bande: 'COMMISSION',
    libelle: 'Membre de commission',
    libelleCourt: 'Commission',
    bandeDebut: '#c084fc',
    bandeFin: '#4f46e5',
    priorite: 60,
  },
  AGENT_INVENTAIRE: {
    code: 'AGENT_INVENTAIRE',
    sigle: 'INV',
    bande: 'INVENTAIRE',
    libelle: 'Agent d’inventaire',
    libelleCourt: 'Inventaire',
    bandeDebut: '#38bdf8',
    bandeFin: '#0284c7',
    priorite: 70,
  },
  AUDITEUR: {
    code: 'AUDITEUR',
    sigle: 'AUD',
    bande: 'AUDITEUR',
    libelle: 'Auditeur',
    libelleCourt: 'Auditeur',
    bandeDebut: '#f472b6',
    bandeFin: '#be185d',
    priorite: 80,
  },
  DETENTEUR: {
    code: 'DETENTEUR',
    sigle: 'DET',
    bande: 'DETENTEUR',
    libelle: 'Détenteur',
    libelleCourt: 'Détenteur',
    bandeDebut: '#94a3b8',
    bandeFin: '#475569',
    priorite: 90,
  },
};

export function metaProfil(code: string): MetaProfil {
  return (
    METAS[code] ?? {
      code,
      sigle: code.slice(0, 3).toUpperCase(),
      bande: code.slice(0, 8).toUpperCase(),
      libelle: code.replaceAll('_', ' '),
      libelleCourt: code.replaceAll('_', ' '),
      bandeDebut: '#64748b',
      bandeFin: '#334155',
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

interface ProprietesBadge {
  code: string;
  /** Taille compacte (sidebar / topbar). */
  court?: boolean;
  className?: string;
}

/** Bouclier « certified » SVG, distinct par couleur de bande. */
export function BadgeProfil({ code, court = false, className }: ProprietesBadge) {
  const meta = metaProfil(code);
  const id = `bp-${meta.code.replaceAll('_', '-').toLowerCase()}-${court ? 'c' : 'f'}`;
  const largeur = court ? 56 : 92;
  const hauteur = court ? 72 : 118;

  return (
    <span
      className={['badge-bouclier', court ? 'badge-bouclier-compact' : '', className]
        .filter(Boolean)
        .join(' ')}
      title={meta.libelle}
    >
      <svg
        width={largeur}
        height={hauteur}
        viewBox="0 0 120 154"
        role="img"
        aria-label={`${meta.libelle} — certifié SIGP`}
      >
        <defs>
          <linearGradient id={`${id}-corps`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#2a3a4d" />
            <stop offset="48%" stopColor="#243446" />
            <stop offset="52%" stopColor="#1c2a3a" />
            <stop offset="100%" stopColor="#162232" />
          </linearGradient>
          <linearGradient id={`${id}-bande`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={meta.bandeDebut} />
            <stop offset="100%" stopColor={meta.bandeFin} />
          </linearGradient>
          <filter id={`${id}-ombre`} x="-12%" y="-8%" width="124%" height="120%">
            <feDropShadow dx="0" dy="2" stdDeviation="2.2" floodColor="#0f172a" floodOpacity="0.35" />
          </filter>
        </defs>

        {/* Contour blanc + corps */}
        <path
          d="M60 6
             C78 6 98 10 106 16
             L106 70
             C106 104 86 128 60 146
             C34 128 14 104 14 70
             L14 16
             C22 10 42 6 60 6 Z"
          fill="#f8fafc"
          filter={`url(#${id}-ombre)`}
        />
        <path
          d="M60 11
             C76 11 94 14.5 101 19.5
             L101 70
             C101 100 83 121.5 60 138
             C37 121.5 19 100 19 70
             L19 19.5
             C26 14.5 44 11 60 11 Z"
          fill={`url(#${id}-corps)`}
        />

        {/* Icône haut — viseur */}
        <g fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round">
          <path d="M48 28 h-6 v6" />
          <path d="M72 28 h6 v6" />
          <path d="M48 48 h-6 v-6" />
          <path d="M72 48 h6 v-6" />
        </g>

        {/* Bande colorée */}
        <rect x="19" y="58" width="82" height="26" fill={`url(#${id}-bande)`} />
        {/* Léger reflet */}
        <rect x="19" y="58" width="41" height="26" fill="#fff" opacity="0.12" />

        <text
          x="60"
          y="76"
          textAnchor="middle"
          fill="#fff"
          fontFamily="Segoe UI, system-ui, sans-serif"
          fontSize={meta.bande.length > 8 ? 11 : 13}
          fontWeight="800"
          letterSpacing="0.5"
        >
          {meta.bande}
        </text>

        <text
          x="60"
          y="102"
          textAnchor="middle"
          fill="#fff"
          fontFamily="Segoe UI, system-ui, sans-serif"
          fontSize="9"
          fontWeight="600"
          letterSpacing="2.4"
        >
          CERTIFIÉ
        </text>

        {/* Check bas */}
        <path
          d="M50 118 L57 125 L72 108"
          fill="none"
          stroke="#fff"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {!court && <span className="badge-bouclier-caption">{meta.libelle}</span>}
    </span>
  );
}

interface ProprietesBadges {
  profils?: string[] | null;
  principalSeul?: boolean;
  court?: boolean;
  className?: string;
}

export function BadgesProfils({
  profils,
  principalSeul = false,
  court = false,
  className,
}: ProprietesBadges) {
  const codes = principalSeul
    ? ([profilPrincipal(profils)?.code].filter(Boolean) as string[])
    : [...(profils ?? [])].filter(Boolean).sort((a, b) => metaProfil(a).priorite - metaProfil(b).priorite);

  if (codes.length === 0) {
    return (
      <span className={['badges-profils', className].filter(Boolean).join(' ')}>
        <BadgeProfil code="DETENTEUR" court={court} />
      </span>
    );
  }

  return (
    <span className={['badges-profils', className].filter(Boolean).join(' ')}>
      {codes.map((c) => (
        <BadgeProfil key={c} code={c} court={court} />
      ))}
    </span>
  );
}
