import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';

import {
  appeler,
  ErreurApi,
  type BienResume,
  type CampagneInventaire,
  type DossierSortie,
  type Ecriture,
  type ImmobilisationEnCours,
  type OperationValorisation,
  type PageBienResume,
  type TraitementDotation,
} from './api.js';
import { AlerteFlash } from './flash.js';
import { useActualisation } from './use-actualisation.js';

type EtatPhase = 'fait' | 'en_cours' | 'a_faire' | 'bloque' | 'na';

type PhaseId =
  'inventaire' | 'rapprochement' | 'suite-terrain' | 'ecritures' | 'dotation' | 'lot-export' | 'gmao' | 'iec';

type Proprietes = {
  entiteId: string;
  filtresInitiaux?: Record<string, string>;
  onNaviguer: (vue: string, filtres?: Record<string, string>) => void;
};

type OrdreTravailCourt = {
  id: string;
  numero?: string | null;
  bienId: string;
  statut: string;
  libelle?: string;
  creeLe?: string;
};

type ContexteDonnees = {
  biens: BienResume[];
  campagnes: CampagneInventaire[];
  dossiers: DossierSortie[];
  iecs: ImmobilisationEnCours[];
  valorisations: OperationValorisation[];
  ecritures: Ecriture[];
  dotations: TraitementDotation[];
  ots: OrdreTravailCourt[];
};

type ObjetLie = {
  id: string;
  type: string;
  libelle: string;
  statut: string;
  vue: string;
  filtres?: Record<string, string>;
  date?: string;
};

type EvenementProcedure = {
  id: string;
  date: string;
  titre: string;
  detail: string;
  phaseId: PhaseId;
  vue: string;
  filtres?: Record<string, string>;
};

type PhaseProcedure = {
  id: PhaseId;
  ordre: number;
  code: string;
  libelle: string;
  description: string;
  etat: EtatPhase;
  resume: string;
  date?: string;
  vue: string;
  filtres?: Record<string, string>;
};

type JalonCertification = {
  phaseId: PhaseId;
  libelle: string;
  date?: string;
};

type ProcedureAvancement = {
  libelle: string;
  phaseCourante?: PhaseProcedure;
  phases: PhaseProcedure[];
  evenements: EvenementProcedure[];
  objets: ObjetLie[];
  pct: number;
  certifiee: boolean;
  dateCertification?: string;
  jalons: JalonCertification[];
};

type NiveauValidation = 'brouillon' | 'en_cours' | 'en_validation' | 'valide' | 'bloque';

type TypeOperation = 'campagne' | 'sortie' | 'valorisation' | 'iec' | 'ecriture' | 'dotation' | 'ot';

type OperationSuivi = {
  id: string;
  type: TypeOperation;
  typeLibelle: string;
  reference: string;
  detail: string;
  bienLabel?: string;
  bienId?: string;
  phaseId: PhaseId;
  phaseLibelle: string;
  statut: string;
  niveau: NiveauValidation;
  date?: string;
  vue: string;
  filtres?: Record<string, string>;
};

const ORDRE_FLUX_DEFAUT: PhaseId[] = [
  'inventaire',
  'rapprochement',
  'suite-terrain',
  'ecritures',
  'dotation',
  'lot-export',
  'gmao',
];

function libelleNiveau(niveau: NiveauValidation): string {
  switch (niveau) {
    case 'valide':
      return 'Validé';
    case 'en_validation':
      return 'En validation';
    case 'en_cours':
      return 'En cours';
    case 'bloque':
      return 'Bloqué / rejeté';
    default:
      return 'Brouillon';
  }
}

function badgeNiveau(niveau: NiveauValidation): string {
  switch (niveau) {
    case 'valide':
      return 'badge-ok';
    case 'en_validation':
      return 'badge-warn';
    case 'en_cours':
      return 'badge-info';
    case 'bloque':
      return 'badge-danger';
    default:
      return 'badge-info';
  }
}

function niveauDepuisStatuts(
  statut: string,
  groupes: {
    valide?: string[];
    en_validation?: string[];
    en_cours?: string[];
    bloque?: string[];
  },
): NiveauValidation {
  const s = statut.toUpperCase();
  if (groupes.bloque?.includes(s)) return 'bloque';
  if (groupes.valide?.includes(s)) return 'valide';
  if (groupes.en_validation?.includes(s)) return 'en_validation';
  if (groupes.en_cours?.includes(s)) return 'en_cours';
  return 'brouillon';
}

function libellePhase(id: PhaseId): string {
  switch (id) {
    case 'inventaire':
      return 'Inventaire';
    case 'rapprochement':
      return 'Rapprochement';
    case 'suite-terrain':
      return 'Suite terrain';
    case 'iec':
      return 'IEC';
    case 'ecritures':
      return 'Écritures';
    case 'dotation':
      return 'Dotation';
    case 'lot-export':
      return 'Lot / export';
    case 'gmao':
      return 'GMAO';
    default:
      return id;
  }
}

/** Registre de toutes les opérations live, avec niveau de validation et phase. */
export function construireRegistreOperations(data: ContexteDonnees, bienIdFiltre?: string): OperationSuivi[] {
  const bienDe = (bienId?: string | null) => {
    if (!bienId) return undefined;
    const b = data.biens.find((x) => x.id === bienId);
    return b ? `${b.codeBien} — ${b.libelle}` : bienId.slice(0, 8);
  };

  const lignes: OperationSuivi[] = [];

  for (const c of data.campagnes) {
    const niveau = niveauDepuisStatuts(c.statut, {
      valide: ['CLOTUREE', 'VALIDEE'],
      en_validation: ['RAPPROCHEMENT', 'COMPTAGE_TERMINE'],
      en_cours: ['OUVERTE', 'EN_COURS', 'PREPARATION'],
      bloque: ['ANNULEE'],
    });
    const phaseId: PhaseId = ['CLOTUREE', 'VALIDEE', 'RAPPROCHEMENT', 'COMPTAGE_TERMINE'].includes(c.statut)
      ? 'rapprochement'
      : 'inventaire';
    lignes.push({
      id: `camp-${c.id}`,
      type: 'campagne',
      typeLibelle: 'Campagne inventaire',
      reference: libelleCourt(c),
      detail: c.libelle ?? c.statut,
      phaseId,
      phaseLibelle: libellePhase(phaseId),
      statut: c.statut,
      niveau,
      date: dateIso(c.dateCloture ?? c.dateOuverture ?? c.creeLe),
      vue: 'campagnes',
      filtres: { campagneId: c.id },
    });
  }

  for (const d of data.dossiers) {
    const ligneBienId = (d.lignes ?? []).find((l) => l.bienId)?.bienId;
    if (bienIdFiltre && !(d.lignes ?? []).some((l) => l.bienId === bienIdFiltre)) continue;
    lignes.push({
      id: `dso-${d.id}`,
      type: 'sortie',
      typeLibelle: 'Dossier sortie',
      reference: libelleCourt(d),
      detail: d.statut,
      bienId: ligneBienId,
      bienLabel: bienDe(ligneBienId),
      phaseId: 'suite-terrain',
      phaseLibelle: libellePhase('suite-terrain'),
      statut: d.statut,
      niveau: niveauDepuisStatuts(d.statut, {
        valide: ['EXECUTE', 'CLOTURE'],
        en_validation: ['EN_EXAMEN', 'APPROUVE'],
        en_cours: ['PROPOSE'],
        bloque: ['REJETE', 'ANNULE'],
      }),
      date: dateIso(d.dateValidation ?? d.creeLe),
      vue: 'dossiers-sortie',
      filtres: { dossierId: d.id },
    });
  }

  for (const o of data.valorisations) {
    if (bienIdFiltre && o.bienId !== bienIdFiltre) continue;
    lignes.push({
      id: `ova-${o.id}`,
      type: 'valorisation',
      typeLibelle: 'Valorisation',
      reference: libelleCourt(o),
      detail: `${o.type} · ${o.statut}`,
      bienId: o.bienId,
      bienLabel: bienDe(o.bienId),
      phaseId: 'suite-terrain',
      phaseLibelle: libellePhase('suite-terrain'),
      statut: o.statut,
      niveau: niveauDepuisStatuts(o.statut, {
        valide: ['VALIDEE'],
        en_validation: ['SOUMISE', 'EN_VALIDATION'],
        en_cours: ['BROUILLON'],
        bloque: ['REJETEE', 'ANNULEE'],
      }),
      date: dateIso(o.dateValidation ?? o.creeLe),
      vue: 'valorisation',
      filtres: { operationId: o.id },
    });
  }

  for (const i of data.iecs) {
    if (bienIdFiltre && !(i.biensCreesIds ?? []).includes(bienIdFiltre)) continue;
    lignes.push({
      id: `iec-${i.id}`,
      type: 'iec',
      typeLibelle: 'IEC',
      reference: libelleCourt(i),
      detail: i.statut,
      phaseId: 'iec',
      phaseLibelle: libellePhase('iec'),
      statut: i.statut,
      niveau: niveauDepuisStatuts(i.statut, {
        valide: ['CLOTUREE', 'MISE_EN_SERVICE', 'MIS_EN_SERVICE'],
        en_validation: ['PARTIELLEMENT_MISE_EN_SERVICE'],
        en_cours: ['OUVERTE'],
        bloque: ['ANNULEE'],
      }),
      date: dateIso(i.creeLe),
      vue: 'iec',
      filtres: { iecId: i.id },
    });
  }

  for (const e of data.ecritures) {
    const phaseId: PhaseId =
      e.lotExportId || ['EXPORTEE', 'INTEGREE'].includes(e.statut) ? 'lot-export' : 'ecritures';
    lignes.push({
      id: `ecr-${e.id}`,
      type: 'ecriture',
      typeLibelle: 'Écriture',
      reference: e.numero,
      detail: `${e.evenement} · ${e.statut}`,
      phaseId,
      phaseLibelle: libellePhase(phaseId),
      statut: e.statut,
      niveau: niveauDepuisStatuts(e.statut, {
        valide: ['EXPORTEE', 'INTEGREE', 'VALIDEE'],
        en_validation: ['GENEREE'],
        en_cours: ['BROUILLON'],
        bloque: ['REJETEE', 'ANNULEE'],
      }),
      date: dateIso(e.creeLe ?? e.dateComptable),
      vue: 'ecritures',
    });
  }

  for (const t of data.dotations) {
    lignes.push({
      id: `dot-${t.id}`,
      type: 'dotation',
      typeLibelle: 'Dotation',
      reference: libelleCourt(t),
      detail: `${t.mode} · ${t.statut}`,
      phaseId: 'dotation',
      phaseLibelle: libellePhase('dotation'),
      statut: t.statut,
      niveau: niveauDepuisStatuts(t.statut, {
        valide: ['COMPTABILISE', 'TERMINE'],
        en_validation: ['A_VALIDER', 'TERMINE_SIMULATION'],
        en_cours: ['EN_COURS'],
        bloque: ['REJETE', 'ECHEC', 'ANNULE'],
      }),
      date: dateIso(t.termineLe ?? t.lanceLe ?? t.creeLe),
      vue: 'dotations',
      filtres: { traitementId: t.id },
    });
  }

  for (const o of data.ots) {
    if (bienIdFiltre && o.bienId !== bienIdFiltre) continue;
    lignes.push({
      id: `ot-${o.id}`,
      type: 'ot',
      typeLibelle: 'Ordre de travail',
      reference: o.numero ?? o.id.slice(0, 8),
      detail: o.libelle ?? o.statut,
      bienId: o.bienId,
      bienLabel: bienDe(o.bienId),
      phaseId: 'gmao',
      phaseLibelle: libellePhase('gmao'),
      statut: o.statut,
      niveau: niveauDepuisStatuts(o.statut, {
        valide: ['CLOTURE', 'CLOS', 'TERMINE', 'VALIDE'],
        en_validation: ['A_VALIDER', 'EN_VALIDATION'],
        en_cours: ['OUVERT', 'EN_COURS', 'PLANIFIE'],
        bloque: ['ANNULE', 'REJETE'],
      }),
      date: dateIso(o.creeLe),
      vue: 'gmao',
      filtres: { bienId: o.bienId, onglet: 'ot' },
    });
  }

  lignes.sort((a, b) => {
    const ta = a.date ? new Date(a.date).getTime() : 0;
    const tb = b.date ? new Date(b.date).getTime() : 0;
    return tb - ta;
  });

  return lignes;
}

function IconCertificatBadge({ size = 64 }: { size?: number }) {
  const uid = useId().replace(/:/g, '');
  const gradId = `sigp-cert-grad-${uid}`;
  const dents = Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 === 0 ? 30 : 25.5;
    return `${32 + Math.cos(a) * r},${32 + Math.sin(a) * r}`;
  }).join(' ');

  return (
    <svg
      width={size}
      height={Math.round(size * 1.12)}
      viewBox="0 0 64 72"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden
    >
      <defs>
        <linearGradient id={gradId} x1="18" y1="6" x2="46" y2="58" gradientUnits="userSpaceOnUse">
          <stop stopColor="#34d399" />
          <stop offset="0.55" stopColor="#16a34a" />
          <stop offset="1" stopColor="#15803d" />
        </linearGradient>
      </defs>
      <path d="M26 46 L22 68 L32 58 L42 68 L38 46 Z" fill={`url(#${gradId})`} />
      <path d="M24 48 L20 66 L30 57 Z" fill="#166534" opacity="0.35" />
      <path d="M40 48 L44 66 L34 57 Z" fill="#166534" opacity="0.35" />
      <polygon points={dents} fill={`url(#${gradId})`} />
      <circle cx="32" cy="32" r="20" fill={`url(#${gradId})`} />
      <circle cx="32" cy="32" r="17.5" fill="none" stroke="#fff" strokeWidth="2.4" />
      <path
        d="M22.5 32.5 L28.8 38.8 L42 25.5"
        stroke="#fff"
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconPhase({ id }: { id: PhaseId }) {
  const common = {
    width: 22,
    height: 22,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
  };
  switch (id) {
    case 'inventaire':
      return (
        <svg {...common}>
          <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
          <rect x="9" y="3" width="6" height="4" rx="1" />
          <path d="M9 12h6M9 16h4" />
        </svg>
      );
    case 'rapprochement':
      return (
        <svg {...common}>
          <circle cx="8" cy="12" r="3" />
          <circle cx="16" cy="12" r="3" />
          <path d="M11 12h2" />
        </svg>
      );
    case 'suite-terrain':
      return (
        <svg {...common}>
          <path d="M3 7h6l2 3h10v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
          <path d="M9 7V5a2 2 0 0 1 2-2h2" />
        </svg>
      );
    case 'iec':
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="14" rx="2" />
          <path d="M8 22h8M12 18v4" />
        </svg>
      );
    case 'ecritures':
      return (
        <svg {...common}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6M8 13h8M8 17h5" />
        </svg>
      );
    case 'dotation':
      return (
        <svg {...common}>
          <path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
        </svg>
      );
    case 'lot-export':
      return (
        <svg {...common}>
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <path d="m7 10 5 5 5-5M12 15V3" />
        </svg>
      );
    case 'gmao':
      return (
        <svg {...common}>
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94z" />
        </svg>
      );
    default:
      return null;
  }
}

function libelleCourt(item: {
  code?: string;
  codeBien?: string;
  numero?: string | null;
  identifiantProvisoire?: string;
  libelle?: string;
}): string {
  return item.numero || item.code || item.codeBien || item.identifiantProvisoire || item.libelle || '—';
}

function dateIso(valeur?: string | null): string | undefined {
  return valeur || undefined;
}

function formaterDate(valeur?: string): string {
  if (!valeur) return '—';
  const d = new Date(valeur);
  if (Number.isNaN(d.getTime())) return valeur;
  return d.toLocaleString('fr-FR');
}

async function safeListe<T>(entiteId: string, chemin: string): Promise<T[]> {
  try {
    const page = await appeler<{ donnees?: T[] }>(chemin, { entiteId });
    return (page.donnees as T[] | undefined) ?? [];
  } catch {
    return [];
  }
}

function evaluerCampagne(c?: CampagneInventaire): EtatPhase {
  if (!c) return 'a_faire';
  if (['CLOTUREE', 'VALIDEE'].includes(c.statut)) return 'fait';
  if (c.statut === 'ANNULEE') return 'bloque';
  if (['OUVERTE', 'EN_COURS', 'COMPTAGE_TERMINE', 'RAPPROCHEMENT', 'PREPARATION'].includes(c.statut)) {
    return 'en_cours';
  }
  return 'en_cours';
}

function evaluerRapprochement(c?: CampagneInventaire): EtatPhase {
  if (!c) return 'a_faire';
  if (['CLOTUREE', 'VALIDEE'].includes(c.statut)) return 'fait';
  if (['RAPPROCHEMENT', 'COMPTAGE_TERMINE'].includes(c.statut)) return 'en_cours';
  if (['OUVERTE', 'EN_COURS', 'PREPARATION'].includes(c.statut)) return 'a_faire';
  if (c.statut === 'ANNULEE') return 'bloque';
  return 'a_faire';
}

function evaluerDotation(t?: TraitementDotation): EtatPhase {
  if (!t) return 'a_faire';
  if (['COMPTABILISE', 'TERMINE'].includes(t.statut)) return 'fait';
  if (['REJETE', 'ECHEC', 'ANNULE'].includes(t.statut)) return 'bloque';
  if (['EN_COURS', 'TERMINE_SIMULATION', 'A_VALIDER'].includes(t.statut)) return 'en_cours';
  return 'en_cours';
}

function evaluerEcritures(ecritures: Ecriture[]): EtatPhase {
  if (ecritures.length === 0) return 'a_faire';
  if (ecritures.some((e) => ['EXPORTEE', 'INTEGREE', 'VALIDEE', 'GENEREE'].includes(e.statut))) return 'fait';
  if (ecritures.some((e) => e.statut === 'REJETEE')) return 'bloque';
  return 'en_cours';
}

function evaluerLot(ecritures: Ecriture[]): EtatPhase {
  if (ecritures.some((e) => e.lotExportId || ['EXPORTEE', 'INTEGREE'].includes(e.statut))) return 'fait';
  if (ecritures.some((e) => ['VALIDEE', 'GENEREE'].includes(e.statut))) return 'en_cours';
  if (ecritures.some((e) => e.statut === 'REJETEE')) return 'bloque';
  return 'a_faire';
}

/** Reconstruit l’avancement de la procédure de continuité à partir des objets live. */
export function reconstruireProcedure(data: ContexteDonnees, bienIdFiltre?: string): ProcedureAvancement {
  const bien = bienIdFiltre ? data.biens.find((b) => b.id === bienIdFiltre) : undefined;

  const campagne =
    data.campagnes.find((c) =>
      ['CLOTUREE', 'VALIDEE', 'RAPPROCHEMENT', 'COMPTAGE_TERMINE'].includes(c.statut),
    ) ??
    data.campagnes.find((c) => !['ANNULEE'].includes(c.statut)) ??
    data.campagnes[0];

  const dossiers = bienIdFiltre
    ? data.dossiers.filter((d) => (d.lignes ?? []).some((l) => l.bienId === bienIdFiltre))
    : data.dossiers;
  const dossier =
    dossiers.find((d) => ['EXECUTE', 'CLOTURE', 'APPROUVE', 'EN_EXAMEN'].includes(d.statut)) ?? dossiers[0];

  const ovas = bienIdFiltre
    ? data.valorisations.filter((o) => o.bienId === bienIdFiltre)
    : data.valorisations;
  const ova =
    ovas.find((o) => o.statut === 'VALIDEE') ??
    ovas.find((o) => ['SOUMISE', 'EN_VALIDATION', 'BROUILLON'].includes(o.statut)) ??
    ovas[0];

  const iecs = bienIdFiltre
    ? data.iecs.filter((i) => (i.biensCreesIds ?? []).includes(bienIdFiltre))
    : data.iecs;
  const iec =
    iecs.find((i) => ['CLOTUREE', 'MISE_EN_SERVICE', 'MIS_EN_SERVICE'].includes(i.statut)) ?? iecs[0];

  const dot =
    data.dotations.find((t) => ['COMPTABILISE', 'TERMINE'].includes(t.statut)) ??
    data.dotations.find((t) => !['ANNULE'].includes(t.statut)) ??
    data.dotations[0];

  const ecrProc = data.ecritures.filter(
    (e) =>
      e.sourceType === 'TRAITEMENT_DOTATION' ||
      e.evenement === 'DOTATION' ||
      (ova && e.sourceId === ova.id) ||
      e.evenement === 'REEVALUATION' ||
      e.evenement === 'DEPENSE_ULTERIEURE' ||
      e.evenement === 'VALORISATION_BIEN_ANCIEN' ||
      e.evenement === 'SORTIE',
  );

  const ots = bienIdFiltre ? data.ots.filter((o) => o.bienId === bienIdFiltre) : data.ots;
  const ot =
    ots.find((o) => ['CLOTURE', 'CLOS', 'TERMINE', 'VALIDE'].includes(o.statut)) ??
    ots.find((o) => !['ANNULE', 'REJETE'].includes(o.statut)) ??
    ots[0];

  // Phase suite terrain : sortie OU valorisation
  let suiteEtat: EtatPhase = 'a_faire';
  let suiteResume = 'Aucune sortie ni valorisation';
  let suiteDate: string | undefined;
  let suiteVue = 'valorisation';
  let suiteFiltres: Record<string, string> | undefined = bienIdFiltre ? { bienId: bienIdFiltre } : undefined;

  const sortieFaite =
    dossiers.some((d) => ['EXECUTE', 'CLOTURE'].includes(d.statut)) || bien?.statut === 'SORTI';
  const sortieEnCours = dossiers.some((d) =>
    ['BROUILLON', 'PROPOSE', 'EN_EXAMEN', 'APPROUVE'].includes(d.statut),
  );
  const ovaFaite = ovas.some((o) => o.statut === 'VALIDEE');
  const ovaEnCours = ovas.some((o) => ['BROUILLON', 'SOUMISE', 'EN_VALIDATION'].includes(o.statut));

  if (sortieFaite || ovaFaite) {
    suiteEtat = 'fait';
    if (ovaFaite && ova) {
      suiteResume = `Valorisation ${libelleCourt(ova)} · ${ova.statut}`;
      suiteDate = dateIso(ova.dateValidation ?? ova.creeLe);
      suiteVue = 'valorisation';
      suiteFiltres = { operationId: ova.id };
    } else if (dossier) {
      suiteResume = `Sortie ${libelleCourt(dossier)} · ${dossier.statut}`;
      suiteDate = dateIso(dossier.dateValidation ?? dossier.creeLe);
      suiteVue = 'dossiers-sortie';
      suiteFiltres = { dossierId: dossier.id };
    }
  } else if (sortieEnCours || ovaEnCours) {
    suiteEtat = 'en_cours';
    if (ovaEnCours && ova) {
      suiteResume = `Valorisation ${libelleCourt(ova)} · ${ova.statut}`;
      suiteVue = 'valorisation';
      suiteFiltres = { operationId: ova.id };
    } else if (dossier) {
      suiteResume = `Sortie ${libelleCourt(dossier)} · ${dossier.statut}`;
      suiteVue = 'dossiers-sortie';
      suiteFiltres = { dossierId: dossier.id };
    }
  }

  const iecEtat: EtatPhase = !iec
    ? 'na'
    : ['CLOTUREE', 'MISE_EN_SERVICE', 'MIS_EN_SERVICE'].includes(iec.statut)
      ? 'fait'
      : iec.statut === 'OUVERTE' || iec.statut === 'PARTIELLEMENT_MISE_EN_SERVICE'
        ? 'en_cours'
        : 'a_faire';

  const gmaoEtat: EtatPhase = !ot
    ? 'a_faire'
    : ['CLOTURE', 'CLOS', 'TERMINE', 'VALIDE'].includes(ot.statut)
      ? 'fait'
      : ['ANNULE', 'REJETE'].includes(ot.statut)
        ? 'bloque'
        : 'en_cours';

  const phases: PhaseProcedure[] = [
    {
      id: 'inventaire',
      ordre: 1,
      code: 'inventaire',
      libelle: 'Inventaire',
      description: 'Campagne d’inventaire physique',
      etat: evaluerCampagne(campagne),
      resume: campagne ? `${libelleCourt(campagne)} · ${campagne.statut}` : 'Aucune campagne',
      date: dateIso(campagne?.dateCloture ?? campagne?.dateOuverture ?? campagne?.creeLe),
      vue: 'campagnes',
      filtres: campagne ? { campagneId: campagne.id } : undefined,
    },
    {
      id: 'rapprochement',
      ordre: 2,
      code: 'rapprochement',
      libelle: 'Rapprochement',
      description: 'Rapprochement inventaire / écarts puis ERP',
      etat: evaluerRapprochement(campagne),
      resume: campagne ? `${libelleCourt(campagne)} · ${campagne.statut}` : 'En attente inventaire',
      date: dateIso(campagne?.dateCloture ?? campagne?.creeLe),
      vue: 'rapprochements',
    },
    {
      id: 'suite-terrain',
      ordre: 3,
      code: 'suite',
      libelle: 'Suite terrain',
      description: 'Sortie / réforme ou valorisation (révision, etc.)',
      etat: suiteEtat,
      resume: suiteResume,
      date: suiteDate,
      vue: suiteVue,
      filtres: suiteFiltres,
    },
    {
      id: 'iec',
      ordre: 4,
      code: 'iec',
      libelle: 'IEC',
      description: 'Branche mise en service (si applicable)',
      etat: iecEtat,
      resume: iec ? `${libelleCourt(iec)} · ${iec.statut}` : 'Non applicable',
      date: dateIso(iec?.creeLe),
      vue: 'iec',
      filtres: iec ? { iecId: iec.id } : undefined,
    },
    {
      id: 'ecritures',
      ordre: 5,
      code: 'ecritures',
      libelle: 'Écritures',
      description: 'Génération des écritures métier',
      etat: evaluerEcritures(ecrProc),
      resume:
        ecrProc.length > 0
          ? `${ecrProc.length} écriture(s) · ${ecrProc[0]!.numero} (${ecrProc[0]!.statut})`
          : 'Aucune écriture procédure',
      date: dateIso(ecrProc[0]?.creeLe),
      vue: 'ecritures',
    },
    {
      id: 'dotation',
      ordre: 6,
      code: 'dotation',
      libelle: 'Dotation',
      description: 'Traitement de dotation / comptabilisation',
      etat: evaluerDotation(dot),
      resume: dot ? `${libelleCourt(dot)} · ${dot.statut} · ${dot.mode}` : 'Aucun DOT',
      date: dateIso(dot?.termineLe ?? dot?.lanceLe ?? dot?.creeLe),
      vue: 'dotations',
      filtres: dot ? { traitementId: dot.id } : undefined,
    },
    {
      id: 'lot-export',
      ordre: 7,
      code: 'lot',
      libelle: 'Lot / export',
      description: 'Export lot CSV / intégration ERP',
      etat: evaluerLot(ecrProc),
      resume: ecrProc.some((e) => e.lotExportId)
        ? 'Lot export présent'
        : ecrProc.length > 0
          ? 'Écritures prêtes — export à confirmer'
          : 'Pas encore de lot',
      date: dateIso(ecrProc.find((e) => e.lotExportId)?.creeLe ?? ecrProc[0]?.creeLe),
      vue: 'ecritures',
    },
    {
      id: 'gmao',
      ordre: 8,
      code: 'gmao',
      libelle: 'GMAO',
      description: 'Suite cycle de vie — ordres de travail',
      etat: gmaoEtat,
      resume: ot ? `${ot.numero ?? ot.libelle ?? ot.id.slice(0, 8)} · ${ot.statut}` : 'Aucun OT',
      date: dateIso(ot?.creeLe),
      vue: 'gmao',
      filtres: bienIdFiltre ? { bienId: bienIdFiltre, onglet: 'ot' } : { onglet: 'ot' },
    },
  ];

  const evenements: EvenementProcedure[] = [];
  if (campagne) {
    evenements.push({
      id: `camp-${campagne.id}`,
      date: campagne.dateCloture ?? campagne.dateOuverture ?? campagne.creeLe ?? '',
      titre: `Inventaire ${libelleCourt(campagne)}`,
      detail: `Statut ${campagne.statut}`,
      phaseId: 'inventaire',
      vue: 'campagnes',
      filtres: { campagneId: campagne.id },
    });
    if (['RAPPROCHEMENT', 'VALIDEE', 'CLOTUREE'].includes(campagne.statut)) {
      evenements.push({
        id: `rapp-${campagne.id}`,
        date: campagne.dateCloture ?? campagne.creeLe ?? '',
        titre: 'Rapprochement inventaire',
        detail: `Campagne ${campagne.statut}`,
        phaseId: 'rapprochement',
        vue: 'rapprochements',
      });
    }
  }
  for (const d of dossiers.slice(0, 5)) {
    evenements.push({
      id: `dso-${d.id}`,
      date: d.dateValidation ?? d.creeLe ?? '',
      titre: `Dossier sortie ${libelleCourt(d)}`,
      detail: d.statut,
      phaseId: 'suite-terrain',
      vue: 'dossiers-sortie',
      filtres: { dossierId: d.id },
    });
  }
  for (const o of ovas.slice(0, 5)) {
    evenements.push({
      id: `ova-${o.id}`,
      date: o.dateValidation ?? o.creeLe ?? '',
      titre: `Valorisation ${libelleCourt(o)}`,
      detail: `${o.type} · ${o.statut}`,
      phaseId: 'suite-terrain',
      vue: 'valorisation',
      filtres: { operationId: o.id },
    });
  }
  if (iec) {
    evenements.push({
      id: `iec-${iec.id}`,
      date: iec.creeLe ?? '',
      titre: `IEC ${libelleCourt(iec)}`,
      detail: iec.statut,
      phaseId: 'iec',
      vue: 'iec',
      filtres: { iecId: iec.id },
    });
  }
  for (const e of ecrProc.slice(0, 8)) {
    evenements.push({
      id: `ecr-${e.id}`,
      date: e.creeLe ?? e.dateComptable ?? '',
      titre: `Écriture ${e.numero}`,
      detail: `${e.evenement} · ${e.statut}${e.lotExportId ? ' · lot' : ''}`,
      phaseId: e.lotExportId || ['EXPORTEE', 'INTEGREE'].includes(e.statut) ? 'lot-export' : 'ecritures',
      vue: 'ecritures',
    });
  }
  if (dot) {
    evenements.push({
      id: `dot-${dot.id}`,
      date: dot.termineLe ?? dot.lanceLe ?? dot.creeLe ?? '',
      titre: `Dotation ${libelleCourt(dot)}`,
      detail: `${dot.mode} · ${dot.statut}`,
      phaseId: 'dotation',
      vue: 'dotations',
      filtres: { traitementId: dot.id },
    });
  }
  for (const o of ots.slice(0, 5)) {
    evenements.push({
      id: `ot-${o.id}`,
      date: o.creeLe ?? '',
      titre: `OT ${o.numero ?? o.id.slice(0, 8)}`,
      detail: `${o.statut}${o.libelle ? ` · ${o.libelle}` : ''}`,
      phaseId: 'gmao',
      vue: 'gmao',
      filtres: { bienId: o.bienId, onglet: 'ot' },
    });
  }

  evenements.sort((a, b) => {
    const ta = a.date ? new Date(a.date).getTime() : 0;
    const tb = b.date ? new Date(b.date).getTime() : 0;
    return tb - ta;
  });

  const objets: ObjetLie[] = [];
  if (campagne) {
    objets.push({
      id: campagne.id,
      type: 'Campagne',
      libelle: libelleCourt(campagne),
      statut: campagne.statut,
      vue: 'campagnes',
      filtres: { campagneId: campagne.id },
      date: campagne.dateCloture ?? campagne.creeLe,
    });
  }
  if (dossier) {
    objets.push({
      id: dossier.id,
      type: 'Dossier sortie',
      libelle: libelleCourt(dossier),
      statut: dossier.statut,
      vue: 'dossiers-sortie',
      filtres: { dossierId: dossier.id },
      date: dossier.dateValidation ?? dossier.creeLe,
    });
  }
  if (ova) {
    objets.push({
      id: ova.id,
      type: 'Valorisation',
      libelle: libelleCourt(ova),
      statut: ova.statut,
      vue: 'valorisation',
      filtres: { operationId: ova.id },
      date: ova.dateValidation ?? ova.creeLe,
    });
  }
  if (dot) {
    objets.push({
      id: dot.id,
      type: 'Dotation',
      libelle: libelleCourt(dot),
      statut: dot.statut,
      vue: 'dotations',
      filtres: { traitementId: dot.id },
      date: dot.termineLe ?? dot.lanceLe,
    });
  }
  for (const e of ecrProc.slice(0, 3)) {
    objets.push({
      id: e.id,
      type: 'Écriture',
      libelle: e.numero,
      statut: e.statut,
      vue: 'ecritures',
      date: e.creeLe,
    });
  }
  if (ot) {
    objets.push({
      id: ot.id,
      type: 'OT',
      libelle: ot.numero ?? ot.id.slice(0, 8),
      statut: ot.statut,
      vue: 'gmao',
      filtres: { bienId: ot.bienId, onglet: 'ot' },
      date: ot.creeLe,
    });
  }
  if (iec) {
    objets.push({
      id: iec.id,
      type: 'IEC',
      libelle: libelleCourt(iec),
      statut: iec.statut,
      vue: 'iec',
      filtres: { iecId: iec.id },
      date: iec.creeLe,
    });
  }

  const phasesSuivies = phases.filter((p) => p.etat !== 'na');
  const phasesFaites = phasesSuivies.filter((p) => p.etat === 'fait');
  const nbFait = phasesFaites.length;
  const pct = phasesSuivies.length ? Math.round((nbFait / phasesSuivies.length) * 100) : 0;
  const phaseCourante =
    phasesSuivies.find((p) => p.etat === 'en_cours') ??
    phasesSuivies.find((p) => p.etat === 'a_faire' || p.etat === 'bloque');

  const jalons: JalonCertification[] = phasesFaites.map((p) => ({
    phaseId: p.id,
    libelle: p.libelle,
    date: p.date,
  }));

  const datesJalons = jalons
    .map((j) => (j.date ? new Date(j.date).getTime() : NaN))
    .filter((t) => !Number.isNaN(t));
  const certifiee = phasesSuivies.length > 0 && nbFait === phasesSuivies.length;
  const dateCertification =
    certifiee && datesJalons.length > 0 ? new Date(Math.max(...datesJalons)).toISOString() : undefined;

  return {
    libelle: bien ? `Continuité patrimoine — zoom ${bien.codeBien}` : 'Continuité patrimoine 2026',
    phaseCourante,
    phases,
    evenements,
    objets,
    pct,
    certifiee,
    dateCertification,
    jalons,
  };
}

/** Cockpit d’évolution de la procédure métier (Pilotage). */
export function PipelineParcours({ entiteId, filtresInitiaux, onNaviguer }: Proprietes) {
  const [donnees, setDonnees] = useState<ContexteDonnees | null>(null);
  const [bienZoom, setBienZoom] = useState(filtresInitiaux?.bienId ?? '');
  const [message, setMessage] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);
  const [majLe, setMajLe] = useState<string | null>(null);
  const [filtreNiveauOp, setFiltreNiveauOp] = useState<'tous' | NiveauValidation>('tous');
  const [filtreTypeOp, setFiltreTypeOp] = useState<'tous' | TypeOperation>('tous');
  const [rechercheOp, setRechercheOp] = useState('');
  const [opSelectionneeId, setOpSelectionneeId] = useState<string | null>(null);
  const [phaseDepliee, setPhaseDepliee] = useState<PhaseId | null>(null);
  const [listeBiensOuverte, setListeBiensOuverte] = useState(false);
  const [filtreListeBien, setFiltreListeBien] = useState('');
  const bienPickerRef = useRef<HTMLDivElement | null>(null);

  const charger = useCallback(async () => {
    setMessage(null);
    try {
      const [pageBiens, campagnes, dossiers, iecs, valorisations, ecritures, dotations, ots] =
        await Promise.all([
          appeler<PageBienResume>('/api/v1/biens?page=1&taille=100&bienParentId=null', { entiteId }),
          safeListe<CampagneInventaire>(entiteId, '/api/v1/campagnes-inventaire?taille=50'),
          safeListe<DossierSortie>(entiteId, '/api/v1/dossiers-sortie?taille=50'),
          safeListe<ImmobilisationEnCours>(entiteId, '/api/v1/immobilisations-en-cours?taille=50'),
          safeListe<OperationValorisation>(entiteId, '/api/v1/operations-valorisation?taille=50'),
          safeListe<Ecriture>(entiteId, '/api/v1/ecritures?taille=50'),
          safeListe<TraitementDotation>(entiteId, '/api/v1/traitements-dotation?taille=50'),
          safeListe<OrdreTravailCourt>(entiteId, '/api/v1/ordres-travail?taille=100'),
        ]);

      setDonnees({
        biens: (pageBiens.donnees as BienResume[] | undefined) ?? [],
        campagnes,
        dossiers,
        iecs,
        valorisations,
        ecritures,
        dotations,
        ots,
      });
      setMajLe(new Date().toLocaleTimeString('fr-FR'));
    } catch (e: unknown) {
      setMessage(e instanceof ErreurApi ? e.message : 'Chargement du cockpit impossible.');
    } finally {
      setChargement(false);
    }
  }, [entiteId]);

  useEffect(() => {
    setChargement(true);
    void charger();
  }, [charger]);

  useActualisation(charger);

  useEffect(() => {
    if (filtresInitiaux?.bienId) setBienZoom(filtresInitiaux.bienId);
  }, [filtresInitiaux?.bienId]);

  const procedure = useMemo(
    () => (donnees ? reconstruireProcedure(donnees, bienZoom || undefined) : null),
    [donnees, bienZoom],
  );

  const operations = useMemo(
    () => (donnees ? construireRegistreOperations(donnees, bienZoom || undefined) : []),
    [donnees, bienZoom],
  );

  const operationsFiltrees = useMemo(() => {
    const q = rechercheOp.trim().toLowerCase();
    return operations.filter((op) => {
      if (filtreNiveauOp !== 'tous' && op.niveau !== filtreNiveauOp) return false;
      if (filtreTypeOp !== 'tous' && op.type !== filtreTypeOp) return false;
      if (!q) return true;
      return (
        op.reference.toLowerCase().includes(q) ||
        op.detail.toLowerCase().includes(q) ||
        op.typeLibelle.toLowerCase().includes(q) ||
        (op.bienLabel ?? '').toLowerCase().includes(q) ||
        op.statut.toLowerCase().includes(q) ||
        op.phaseLibelle.toLowerCase().includes(q)
      );
    });
  }, [operations, filtreNiveauOp, filtreTypeOp, rechercheOp]);

  const opSelectionnee = useMemo(
    () => operations.find((op) => op.id === opSelectionneeId) ?? null,
    [operations, opSelectionneeId],
  );

  useEffect(() => {
    if (opSelectionneeId && !operationsFiltrees.some((op) => op.id === opSelectionneeId)) {
      setOpSelectionneeId(null);
    }
  }, [operationsFiltrees, opSelectionneeId]);

  const statsOps = useMemo(() => {
    const base = {
      total: operations.length,
      valide: 0,
      en_validation: 0,
      en_cours: 0,
      brouillon: 0,
      bloque: 0,
    };
    for (const op of operations) base[op.niveau] += 1;
    return base;
  }, [operations]);

  const schemaParPhase = useMemo(() => {
    const ordre: PhaseId[] = [...ORDRE_FLUX_DEFAUT, 'iec'];
    return ordre
      .map((phaseId) => {
        const ops = operationsFiltrees.filter((op) => op.phaseId === phaseId);
        const validees = ops.filter((op) => op.niveau === 'valide').length;
        const actives = ops.filter((op) => op.niveau === 'en_cours' || op.niveau === 'en_validation').length;
        const bloquees = ops.filter((op) => op.niveau === 'bloque').length;
        return {
          phaseId,
          libelle: libellePhase(phaseId),
          ops,
          validees,
          actives,
          bloquees,
          etatColonne:
            ops.length === 0
              ? 'vide'
              : bloquees > 0
                ? 'bloque'
                : actives > 0
                  ? 'cours'
                  : validees === ops.length
                    ? 'ok'
                    : 'mixte',
        };
      })
      .filter((col) => col.phaseId !== 'iec' || col.ops.length > 0);
  }, [operationsFiltrees]);

  const biensListe = donnees?.biens ?? [];

  const biensPartitionnes = useMemo(() => {
    if (!donnees) return { actifs: [] as BienResume[], certifies: [] as BienResume[] };
    const q = filtreListeBien.trim().toLowerCase();
    const base = donnees.biens.filter(
      (b) => !q || b.codeBien.toLowerCase().includes(q) || b.libelle.toLowerCase().includes(q),
    );
    const actifs: BienResume[] = [];
    const certifies: BienResume[] = [];
    for (const b of base.slice(0, 100)) {
      const av = reconstruireProcedure(donnees, b.id);
      if (av.certifiee) certifies.push(b);
      else actifs.push(b);
    }
    return { actifs, certifies };
  }, [donnees, filtreListeBien]);

  const bienZoomLibelle = useMemo(() => {
    if (!bienZoom) return 'Tous les biens';
    const b = biensListe.find((x) => x.id === bienZoom);
    if (!b) return 'Bien sélectionné';
    const certifie = biensPartitionnes.certifies.some((x) => x.id === bienZoom);
    return `${certifie ? '✓ ' : ''}${b.codeBien} — ${b.libelle}`;
  }, [bienZoom, biensListe, biensPartitionnes.certifies]);

  useEffect(() => {
    if (!listeBiensOuverte) return;
    const onDoc = (e: MouseEvent) => {
      if (!bienPickerRef.current?.contains(e.target as Node)) setListeBiensOuverte(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [listeBiensOuverte]);

  function choisirBien(id: string) {
    setBienZoom(id);
    setOpSelectionneeId(null);
    setListeBiensOuverte(false);
    setFiltreListeBien('');
  }

  return (
    <div className="contenu">
      <div className="ak-card">
        <div className="ak-card-header">
          <div>
            <h1>Cockpit opérations</h1>
            <p>Schéma du parcours : chaque étape et les opérations qui s’y trouvent, avec leur validation.</p>
          </div>
          <div className="pipeline-schema-meta">
            {procedure?.certifiee ? (
              <span className="pipeline-cert-badge" title="Procédure validée de bout en bout">
                Certifiée
              </span>
            ) : null}
            <span>{statsOps.total} op.</span>
            <span>{procedure ? `${procedure.pct}% parcours` : '—'}</span>
            {majLe ? <span>maj {majLe}</span> : null}
          </div>
        </div>
        <div className="ak-card-body">
          <AlerteFlash message={message} />

          {chargement && !procedure ? (
            <p className="etat">Chargement de la procédure…</p>
          ) : !procedure ? (
            <div className="empty-state">
              <strong>Procédure indisponible</strong>
              <span>Impossible d’agréger les objets métier.</span>
            </div>
          ) : (
            <>
              <div
                className={`pipeline-bien-resume ${
                  procedure.certifiee ? 'pipeline-bien-certifiee' : 'notif-info'
                }`}
              >
                <div className="pipeline-bien-resume-top">
                  <div>
                    <strong>{procedure.libelle}</strong>
                    <span>
                      {procedure.certifiee
                        ? `Procédure validée${
                            procedure.dateCertification
                              ? ` le ${formaterDate(procedure.dateCertification)}`
                              : ''
                          }`
                        : procedure.phaseCourante
                          ? `Phase courante : ${procedure.phaseCourante.libelle}`
                          : 'Procédure en cours'}
                      {bienZoom ? ' · zoom bien' : ' · vue entité'}
                    </span>
                  </div>
                  {procedure.certifiee ? (
                    <div className="pipeline-cert-seal" aria-label="Certification procédure">
                      <IconCertificatBadge size={64} />
                      <em>Certifiée</em>
                    </div>
                  ) : null}
                </div>
                <div className="avancement-barre" style={{ marginTop: '0.55rem' }} aria-hidden>
                  <span style={{ width: `${procedure.pct}%` }} />
                </div>
              </div>

              <div className="ops-schema">
                <div className="ops-schema-toolbar">
                  <div className="ops-schema-legend" role="group" aria-label="Filtrer par validation">
                    {(
                      [
                        ['tous', 'Toutes', statsOps.total],
                        ['en_validation', 'En validation', statsOps.en_validation],
                        ['en_cours', 'En cours', statsOps.en_cours],
                        ['valide', 'Validées', statsOps.valide],
                        ['bloque', 'Bloquées', statsOps.bloque],
                      ] as const
                    ).map(([id, label, n]) => (
                      <button
                        key={id}
                        type="button"
                        className={`ops-leg-chip ops-leg-${id}${filtreNiveauOp === id ? ' actif' : ''}`}
                        onClick={() => setFiltreNiveauOp(id)}
                      >
                        {label} <em>{n}</em>
                      </button>
                    ))}
                  </div>
                  <div className="ops-schema-tools">
                    <select
                      value={filtreTypeOp}
                      onChange={(e) => setFiltreTypeOp(e.target.value as 'tous' | TypeOperation)}
                      aria-label="Type d’opération"
                    >
                      <option value="tous">Tous types</option>
                      <option value="campagne">Campagnes</option>
                      <option value="sortie">Sorties</option>
                      <option value="valorisation">Valorisations</option>
                      <option value="iec">IEC</option>
                      <option value="ecriture">Écritures</option>
                      <option value="dotation">Dotations</option>
                      <option value="ot">OT</option>
                    </select>
                    <div
                      className={`ops-bien-picker${
                        bienZoom && biensPartitionnes.certifies.some((b) => b.id === bienZoom)
                          ? ' certifie'
                          : ''
                      }`}
                      ref={bienPickerRef}
                    >
                      <button
                        type="button"
                        className="ops-bien-picker-trigger"
                        aria-haspopup="listbox"
                        aria-expanded={listeBiensOuverte}
                        onClick={() => setListeBiensOuverte((v) => !v)}
                      >
                        <span>{bienZoomLibelle}</span>
                        <em aria-hidden>▾</em>
                      </button>
                      {listeBiensOuverte ? (
                        <div className="ops-bien-picker-panel" role="listbox">
                          <input
                            autoFocus
                            className="ops-bien-picker-search"
                            value={filtreListeBien}
                            onChange={(e) => setFiltreListeBien(e.target.value)}
                            placeholder="Rechercher un bien…"
                          />
                          <button
                            type="button"
                            role="option"
                            className={`ops-bien-option${bienZoom === '' ? ' actif' : ''}`}
                            onClick={() => choisirBien('')}
                          >
                            Tous les biens
                          </button>
                          <div className="ops-bien-groupe">
                            <header>En cours ({biensPartitionnes.actifs.length})</header>
                            {biensPartitionnes.actifs.length === 0 ? (
                              <p className="etat">Aucun</p>
                            ) : (
                              biensPartitionnes.actifs.map((b) => (
                                <button
                                  key={b.id}
                                  type="button"
                                  role="option"
                                  className={`ops-bien-option${bienZoom === b.id ? ' actif' : ''}`}
                                  onClick={() => choisirBien(b.id)}
                                >
                                  {b.codeBien} — {b.libelle}
                                </button>
                              ))
                            )}
                          </div>
                          <div className="ops-bien-groupe ops-bien-groupe-certifie">
                            <header>
                              Certifiés ({biensPartitionnes.certifies.length})<span>parcours validé</span>
                            </header>
                            {biensPartitionnes.certifies.length === 0 ? (
                              <p className="etat">Aucun bien certifié</p>
                            ) : (
                              biensPartitionnes.certifies.map((b) => (
                                <button
                                  key={b.id}
                                  type="button"
                                  role="option"
                                  className={`ops-bien-option certifie${bienZoom === b.id ? ' actif' : ''}`}
                                  onClick={() => choisirBien(b.id)}
                                >
                                  <span className="ops-bien-cert-mark" aria-hidden>
                                    ✓
                                  </span>
                                  <span>
                                    {b.codeBien} — {b.libelle}
                                  </span>
                                </button>
                              ))
                            )}
                          </div>
                        </div>
                      ) : null}
                    </div>
                    <input
                      className="ops-schema-search"
                      value={rechercheOp}
                      onChange={(e) => setRechercheOp(e.target.value)}
                      placeholder="Référence, bien…"
                    />
                  </div>
                </div>

                <div className="ops-schema-rail" aria-hidden>
                  {schemaParPhase.map((col, index) => (
                    <div key={col.phaseId} className="ops-schema-rail-item">
                      {index > 0 ? <i className="ops-schema-rail-line" /> : null}
                      <button
                        type="button"
                        className={`ops-schema-rail-dot ops-rail-${col.etatColonne}${
                          opSelectionnee?.phaseId === col.phaseId ? ' focus' : ''
                        }`}
                        title={col.libelle}
                        onClick={() => {
                          const el = document.getElementById(`ops-col-${col.phaseId}`);
                          el?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
                        }}
                      >
                        <span>{index + 1}</span>
                      </button>
                      <em>{col.libelle}</em>
                    </div>
                  ))}
                </div>

                <div className="ops-schema-scroll" aria-label="Schéma multi-opérations">
                  <div className="ops-schema-track">
                    {schemaParPhase.map((col, index) => {
                      const limite = phaseDepliee === col.phaseId ? col.ops.length : 5;
                      const visibles = col.ops.slice(0, limite);
                      const reste = col.ops.length - visibles.length;
                      return (
                        <div key={col.phaseId} className="ops-schema-etape">
                          {index > 0 ? <div className="ops-schema-fleche" aria-hidden /> : null}
                          <section
                            id={`ops-col-${col.phaseId}`}
                            className={`ops-schema-col ops-col-${col.etatColonne}${
                              opSelectionnee?.phaseId === col.phaseId ? ' focus' : ''
                            }`}
                          >
                            <header className="ops-schema-col-head">
                              <span className="ops-schema-ordre">{index + 1}</span>
                              <div>
                                <strong>{col.libelle}</strong>
                                <span>
                                  {col.ops.length === 0
                                    ? 'Aucune opération'
                                    : `${col.ops.length} op. · ${col.validees} validée(s)`}
                                </span>
                              </div>
                              <span className="ops-schema-icon">
                                <IconPhase id={col.phaseId} />
                              </span>
                            </header>
                            {col.ops.length > 0 ? (
                              <div className="ops-schema-meters" aria-hidden>
                                <span className="ok" style={{ flex: Math.max(col.validees, 0.01) }} />
                                <span className="cours" style={{ flex: Math.max(col.actives, 0.01) }} />
                                <span className="bloque" style={{ flex: Math.max(col.bloquees, 0.01) }} />
                              </div>
                            ) : null}
                            <div className="ops-schema-cards">
                              {col.ops.length === 0 ? (
                                <p className="ops-schema-empty">En attente</p>
                              ) : (
                                visibles.map((op) => (
                                  <button
                                    key={op.id}
                                    type="button"
                                    className={`ops-card ops-card-${op.niveau}${
                                      opSelectionneeId === op.id ? ' actif' : ''
                                    }`}
                                    onClick={() => setOpSelectionneeId(op.id)}
                                    onDoubleClick={() => onNaviguer(op.vue, op.filtres)}
                                    title={`${op.typeLibelle} · ${op.statut} — double-clic pour ouvrir`}
                                  >
                                    <span className="ops-card-type">{op.typeLibelle}</span>
                                    <strong>{op.reference}</strong>
                                    {op.bienLabel ? (
                                      <span className="ops-card-bien">{op.bienLabel}</span>
                                    ) : null}
                                    <span className={`badge ${badgeNiveau(op.niveau)}`}>
                                      {libelleNiveau(op.niveau)}
                                    </span>
                                    <time>{formaterDate(op.date)}</time>
                                  </button>
                                ))
                              )}
                              {reste > 0 ? (
                                <button
                                  type="button"
                                  className="ops-schema-more"
                                  onClick={() => setPhaseDepliee(col.phaseId)}
                                >
                                  +{reste} autres
                                </button>
                              ) : null}
                              {phaseDepliee === col.phaseId && col.ops.length > 5 ? (
                                <button
                                  type="button"
                                  className="ops-schema-more"
                                  onClick={() => setPhaseDepliee(null)}
                                >
                                  Réduire
                                </button>
                              ) : null}
                            </div>
                          </section>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {opSelectionnee ? (
                  <div className="ops-detail">
                    <div className="ops-detail-main">
                      <span className="ops-card-type">{opSelectionnee.typeLibelle}</span>
                      <h2>{opSelectionnee.reference}</h2>
                      <p className="etat">{opSelectionnee.detail}</p>
                      <div className="ops-detail-meta">
                        <span className="pipeline-ops-phase">{opSelectionnee.phaseLibelle}</span>
                        <span className={`badge ${badgeNiveau(opSelectionnee.niveau)}`}>
                          {libelleNiveau(opSelectionnee.niveau)}
                        </span>
                        <code>{opSelectionnee.statut}</code>
                        <time>{formaterDate(opSelectionnee.date)}</time>
                      </div>
                      {opSelectionnee.bienLabel ? (
                        <p className="ops-detail-bien">
                          Bien lié : <strong>{opSelectionnee.bienLabel}</strong>
                        </p>
                      ) : null}
                    </div>
                    <div className="ops-detail-actions">
                      <button
                        type="button"
                        className="bouton bouton-primaire"
                        onClick={() => onNaviguer(opSelectionnee.vue, opSelectionnee.filtres)}
                      >
                        Ouvrir l’opération
                      </button>
                      {opSelectionnee.bienId ? (
                        <button
                          type="button"
                          className="bouton bouton-secondaire"
                          onClick={() => {
                            setBienZoom(opSelectionnee.bienId!);
                            onNaviguer('biens', { bienId: opSelectionnee.bienId! });
                          }}
                        >
                          Fiche bien
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="bouton bouton-secondaire"
                        onClick={() => setOpSelectionneeId(null)}
                      >
                        Fermer
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="ops-schema-hint etat">
                    Cliquez une opération pour voir le détail · double-clic pour ouvrir directement.
                  </p>
                )}

                {procedure.certifiee ? (
                  <div className="pipeline-done-banner pipeline-certification">
                    <div className="pipeline-certification-head">
                      <div className="pipeline-cert-seal pipeline-cert-seal-sm" aria-hidden>
                        <IconCertificatBadge size={48} />
                      </div>
                      <div>
                        <strong>Procédure certifiée</strong>
                        <p className="etat">
                          Parcours couvert
                          {procedure.dateCertification
                            ? ` · clôturée le ${formaterDate(procedure.dateCertification)}`
                            : ''}
                        </p>
                      </div>
                    </div>
                    <div className="pipeline-cert-dates">
                      <p className="pipeline-next-label">Jalons validés</p>
                      <ul>
                        {procedure.jalons.map((j) => (
                          <li key={j.phaseId}>
                            <span>{j.libelle}</span>
                            <time dateTime={j.date || undefined}>{formaterDate(j.date)}</time>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                ) : null}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
