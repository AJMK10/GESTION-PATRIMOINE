import type { ButtonHTMLAttributes, ReactNode } from 'react';

const feather = {
  width: 16,
  height: 16,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true as const,
};

export type ActionIcone =
  | 'ajouter'
  | 'modifier'
  | 'supprimer'
  | 'voir'
  | 'imprimer'
  | 'suspendre'
  | 'reactiver'
  | 'photo'
  | 'valider'
  | 'ouvrir'
  | 'rapprocher'
  | 'comptabilite'
  | 'scanner'
  | 'creer'
  | 'enregistrer'
  | 'calendrier'
  | 'cle'
  | 'courriel'
  | 'deconnecter'
  | 'bouclier'
  | 'personne'
  | 'signature';

/** Icônes Feather pour les actions métier. */
export function Icone({ nom, taille = 16 }: { nom: ActionIcone; taille?: number }) {
  const props = { ...feather, width: taille, height: taille };
  switch (nom) {
    case 'ajouter':
      return (
        <svg {...props}>
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </svg>
      );
    case 'modifier':
      return (
        <svg {...props}>
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      );
    case 'supprimer':
      return (
        <svg {...props}>
          <polyline points="3 6 5 6 21 6" />
          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
        </svg>
      );
    case 'voir':
      return (
        <svg {...props}>
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      );
    case 'imprimer':
      return (
        <svg {...props}>
          <polyline points="6 9 6 2 18 2 18 9" />
          <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
          <rect x="6" y="14" width="12" height="8" />
        </svg>
      );
    case 'suspendre':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="10" />
          <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
        </svg>
      );
    case 'reactiver':
      return (
        <svg {...props}>
          <polyline points="23 4 23 10 17 10" />
          <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
        </svg>
      );
    case 'photo':
      return (
        <svg {...props}>
          <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
          <circle cx="12" cy="13" r="4" />
        </svg>
      );
    case 'valider':
      return (
        <svg {...props}>
          <polyline points="20 6 9 17 4 12" />
        </svg>
      );
    case 'ouvrir':
      return (
        <svg {...props}>
          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
          <polyline points="15 3 21 3 21 9" />
          <line x1="10" y1="14" x2="21" y2="3" />
        </svg>
      );
    case 'rapprocher':
      return (
        <svg {...props}>
          <polyline points="16 3 21 3 21 8" />
          <line x1="4" y1="20" x2="21" y2="3" />
          <polyline points="21 16 21 21 16 21" />
          <line x1="15" y1="15" x2="21" y2="21" />
          <line x1="4" y1="4" x2="9" y2="9" />
        </svg>
      );
    case 'comptabilite':
      return (
        <svg {...props}>
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
          <line x1="8" y1="7" x2="16" y2="7" />
          <line x1="8" y1="11" x2="16" y2="11" />
          <line x1="8" y1="15" x2="12" y2="15" />
        </svg>
      );
    case 'scanner':
      return (
        <svg {...props}>
          <path d="M3 7V5a2 2 0 0 1 2-2h2" />
          <path d="M17 3h2a2 2 0 0 1 2 2v2" />
          <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
          <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
          <line x1="7" y1="12" x2="17" y2="12" />
        </svg>
      );
    case 'creer':
      return (
        <svg {...props}>
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </svg>
      );
    case 'enregistrer':
      return (
        <svg {...props}>
          <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
          <polyline points="17 21 17 13 7 13 7 21" />
          <polyline points="7 3 7 8 15 8" />
        </svg>
      );
    case 'calendrier':
      return (
        <svg {...props}>
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      );
    case 'cle':
      return (
        <svg {...props}>
          <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4" />
        </svg>
      );
    case 'courriel':
      return (
        <svg {...props}>
          <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
          <polyline points="22,6 12,13 2,6" />
        </svg>
      );
    case 'deconnecter':
      return (
        <svg {...props}>
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <polyline points="16 17 21 12 16 7" />
          <line x1="21" y1="12" x2="9" y2="12" />
        </svg>
      );
    case 'bouclier':
      return (
        <svg {...props}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
      );
    case 'personne':
      return (
        <svg {...props}>
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </svg>
      );
    case 'signature':
      return (
        <svg {...props}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <polyline points="9 15 11 17 15 13" />
        </svg>
      );
    default:
      return null;
  }
}

const VARIANTES: Record<ActionIcone, string> = {
  ajouter: 'btn-icone btn-icone-primary',
  modifier: 'btn-icone btn-icone-info',
  supprimer: 'btn-icone btn-icone-danger',
  voir: 'btn-icone btn-icone-secondary',
  imprimer: 'btn-icone btn-icone-secondary',
  suspendre: 'btn-icone btn-icone-danger',
  reactiver: 'btn-icone btn-icone-success',
  photo: 'btn-icone btn-icone-secondary',
  valider: 'btn-icone btn-icone-success',
  ouvrir: 'btn-icone btn-icone-success',
  rapprocher: 'btn-icone btn-icone-warning',
  comptabilite: 'btn-icone btn-icone-info',
  scanner: 'btn-icone btn-icone-primary',
  creer: 'btn-icone btn-icone-primary',
  enregistrer: 'btn-icone btn-icone-success',
  calendrier: 'btn-icone btn-icone-info',
  cle: 'btn-icone btn-icone-secondary',
  courriel: 'btn-icone btn-icone-secondary',
  deconnecter: 'btn-icone btn-icone-warning',
  bouclier: 'btn-icone btn-icone-warning',
  personne: 'btn-icone btn-icone-info',
  signature: 'btn-icone btn-icone-secondary',
};

const LIBELLES: Record<ActionIcone, string> = {
  ajouter: 'Ajouter',
  modifier: 'Modifier',
  supprimer: 'Désactiver',
  voir: 'Voir',
  imprimer: 'Imprimer',
  suspendre: 'Suspendre',
  reactiver: 'Réactiver',
  photo: 'Photo',
  valider: 'Valider',
  ouvrir: 'Ouvrir',
  rapprocher: 'Rapprocher',
  comptabilite: 'Comptabilité',
  scanner: 'Scanner',
  creer: 'Créer',
  enregistrer: 'Enregistrer',
  calendrier: 'Prolonger',
  cle: 'Mot de passe',
  courriel: 'E-mail',
  deconnecter: 'Déconnecter',
  bouclier: 'Sécurité',
  personne: 'Gérer',
  signature: 'Signature',
};

type PropsBouton = ButtonHTMLAttributes<HTMLButtonElement> & {
  action: ActionIcone;
  /** Affiche le libellé à côté de l’icône (en-tête / CTA). */
  avecLibelle?: boolean;
  libelle?: string;
  children?: ReactNode;
};

/** Bouton d’action compact à icône (AdminKit). */
export function BoutonIcone({
  action,
  avecLibelle = false,
  libelle,
  className,
  title,
  children,
  type = 'button',
  ...rest
}: PropsBouton) {
  const texte = libelle ?? LIBELLES[action];
  return (
    <button
      type={type}
      className={[VARIANTES[action], avecLibelle ? 'btn-icone-texte' : '', className]
        .filter(Boolean)
        .join(' ')}
      title={title ?? texte}
      aria-label={texte}
      {...rest}
    >
      <Icone nom={action} />
      {avecLibelle ? <span>{texte}</span> : null}
      {children}
    </button>
  );
}

/** Date du jour ISO (désactivations). */
export function dateEffetAujourdhui(): string {
  return new Date().toISOString().slice(0, 10);
}
