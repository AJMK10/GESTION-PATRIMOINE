/** Codes dont le statut HTTP n'est pas 422 (guide-api.md §7) ; tous les autres codes métier sont des 422. */
const STATUTS_HTTP: Readonly<Record<string, number>> = {
  REQUETE_INVALIDE: 400,
  ENTITE_DE_TRAVAIL_ABSENTE: 400,
  IDEMPOTENCY_KEY_OBLIGATOIRE: 400,
  NON_AUTHENTIFIE: 401,
  ABONNEMENT_LECTURE_SEULE: 402,
  QUOTA_OFFRE_ATTEINT: 402,
  MODULE_NON_INCLUS: 402,
  ACCES_REFUSE: 403,
  AUTO_ATTRIBUTION_INTERDITE: 403,
  DOUBLE_AUTHENTIFICATION_REQUISE: 403,
  ENTITE_DE_TRAVAIL_NON_AUTORISEE: 403,
  SEPARATION_DES_TACHES: 403,
  SEUIL_DE_VALIDATION_DEPASSE: 403,
  SIGNATAIRE_NON_AUTORISE: 403,
  TERMINAL_REVOQUE: 403,
  ZONE_NON_ASSIGNEE: 403,
  RESSOURCE_INTROUVABLE: 404,
  BIEN_DEJA_ENGAGE: 409,
  CLE_IDEMPOTENCE_REUTILISEE: 409,
  CONFLIT_DE_VERSION: 409,
  DOCUMENT_MODIFIE: 409,
  DOUBLON: 409,
  DOUBLON_NUMERO_SERIE: 409,
  LOT_DEJA_INTEGRE: 409,
  REQUETE_IDEMPOTENTE_EN_COURS: 409,
  TACHE_DEJA_TRAITEE: 409,
  TRAITEMENT_DEFINITIF_EXISTANT: 409,
  VERSION_PERIMEE: 412,
  LIMITE_DE_DEBIT_ATTEINTE: 429,
  QUOTA_ASSISTANT_ATTEINT: 429,
  SERVICE_INDISPONIBLE: 503,
};

export function statutHttpDuCode(code: string): number {
  return STATUTS_HTTP[code] ?? 422;
}

export interface ErreurChamp {
  champ: string;
  code: string;
  message: string;
}

export interface OptionsErreurMetier {
  /** Règle de gestion ou décision violée (RG-xxx, Q-xx), exposée dans le Problem Details. */
  regle?: string;
  erreurs?: ErreurChamp[];
  complements?: Record<string, unknown>;
}

/** Erreur métier au code stable (CodeErreur de l'OpenAPI), traduite en Problem Details par l'API. */
export class ErreurMetier extends Error {
  readonly statut: number;
  readonly regle: string | undefined;
  readonly erreurs: ErreurChamp[] | undefined;
  readonly complements: Record<string, unknown> | undefined;

  constructor(
    readonly code: string,
    message: string,
    options: OptionsErreurMetier = {},
  ) {
    super(message);
    this.name = 'ErreurMetier';
    this.statut = statutHttpDuCode(code);
    this.regle = options.regle;
    this.erreurs = options.erreurs;
    this.complements = options.complements;
  }
}
