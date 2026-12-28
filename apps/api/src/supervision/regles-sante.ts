import { ErreurMetier } from '@sigp/shared-kernel';

/**
 * État de santé envoyé par l'agent SIGP (matériel seulement). Tout est contrôlé et borné ici :
 * l'agent tourne chez le client, son envoi n'est jamais pris pour sûr.
 */
export interface DisqueSante {
  nom: string;
  type: string | null;
  tailleGo: number | null;
  /** Avis de Windows sur le disque : Healthy, Warning, Unhealthy (ou inconnu). */
  sante: string | null;
  /** Le disque annonce lui-même une panne prochaine (S.M.A.R.T.). */
  predictionPanne: boolean;
  usurePourcent: number | null;
  temperatureC: number | null;
  erreursLectureNonCorrigees: number | null;
}

export interface VolumeSante {
  lettre: string;
  tailleGo: number;
  libreGo: number;
}

export interface SanteMachine {
  disques: DisqueSante[];
  volumes: VolumeSante[];
  batterie: { capaciteConcueMwh: number; capacitePleineMwh: number } | null;
  /** Température la plus haute relevée par les sondes de la carte mère, si Windows la donne. */
  temperatureC: number | null;
  memoireGo: number | null;
  /** Événements des 7 derniers jours (journal Système de Windows). */
  plantages7j: number;
  arretsBrutaux7j: number;
  /** Erreurs matérielles fatales (WHEA, événement 18) : mémoire, processeur ou carte mère. */
  erreursMemoire7j: number;
  demarreLe: string | null;
}

export interface IdentiteMachine {
  numeroSerie: string | null;
  uuidMateriel: string;
  nomMachine: string;
  fabricant: string | null;
  modele: string | null;
  systeme: string | null;
  adressesMac: string[];
}

export type CodeAlerte =
  | 'DISQUE_DEFAILLANT'
  | 'DISQUE_USE'
  | 'DISQUE_PLEIN'
  | 'BATTERIE_USEE'
  | 'SURCHAUFFE'
  | 'PLANTAGES'
  | 'ARRETS_BRUTAUX'
  | 'MEMOIRE_DEFAILLANTE'
  | 'ANTIVIRUS_ABSENT'
  | 'ANTIVIRUS_PERIME'
  | 'PARE_FEU_INACTIF'
  | 'WINDOWS_NON_ACTIVE'
  | 'MISES_A_JOUR_ABSENTES'
  | 'SYSTEME_NON_SUIVI'
  | 'MATERIEL_MODIFIE';

/** Alertes tirées du relevé horaire ; les autres viennent de l'inventaire quotidien. */
export const CODES_SANTE: readonly CodeAlerte[] = [
  'DISQUE_DEFAILLANT',
  'DISQUE_USE',
  'DISQUE_PLEIN',
  'BATTERIE_USEE',
  'SURCHAUFFE',
  'PLANTAGES',
  'ARRETS_BRUTAUX',
  'MEMOIRE_DEFAILLANTE',
];

export interface AlerteCalculee {
  code: CodeAlerte;
  niveau: 'ATTENTION' | 'PANNE';
  message: string;
}

export const LIBELLES_ALERTES: Record<CodeAlerte, string> = {
  DISQUE_DEFAILLANT: 'Disque dur défaillant',
  DISQUE_USE: 'Disque dur usé',
  DISQUE_PLEIN: 'Disque presque plein',
  BATTERIE_USEE: 'Batterie usée',
  SURCHAUFFE: 'Surchauffe',
  PLANTAGES: 'Plantages à répétition',
  ARRETS_BRUTAUX: 'Arrêts brutaux',
  MEMOIRE_DEFAILLANTE: 'Erreur matérielle grave',
  ANTIVIRUS_ABSENT: 'Antivirus absent ou désactivé',
  ANTIVIRUS_PERIME: 'Antivirus pas à jour',
  PARE_FEU_INACTIF: 'Pare-feu désactivé',
  WINDOWS_NON_ACTIVE: 'Windows non activé',
  MISES_A_JOUR_ABSENTES: 'Mises à jour Windows en retard',
  SYSTEME_NON_SUIVI: 'Windows plus suivi par Microsoft',
  MATERIEL_MODIFIE: 'Matériel modifié',
};

/** Numéros de série « par défaut » des fabricants : ils n'identifient pas une machine. */
const SERIES_GENERIQUES = new Set([
  '',
  '0',
  '00000000',
  '0123456789',
  '1234567890',
  'none',
  'n/a',
  'na',
  'default string',
  'to be filled by o.e.m.',
  'system serial number',
  'not specified',
  'not applicable',
  'chassis serial number',
  'serial number',
  'invalid',
]);

export function numeroSerieUtile(numero: string | null): string | null {
  if (!numero) return null;
  const n = numero.trim();
  if (SERIES_GENERIQUES.has(n.toLowerCase()) || /^0+$/.test(n) || n.length < 4) return null;
  return n;
}

export function objet(v: unknown, nom: string): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) {
    throw new ErreurMetier('REQUETE_INVALIDE', `${nom} : objet attendu.`);
  }
  return v as Record<string, unknown>;
}

export function texte(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  // Caractères de contrôle retirés : ces textes sont affichés et journalisés.
  // eslint-disable-next-line no-control-regex
  const t = v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return t ? t.slice(0, max) : null;
}

/** Liste attendue ; PowerShell rend parfois un élément seul sans crochets. */
export function liste(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  return typeof v === 'object' && v !== null ? [v] : [];
}

export function nombre(v: unknown, min: number, max: number): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return Math.min(max, Math.max(min, v));
}

function entier(v: unknown, max: number): number {
  return Math.round(nombre(v, 0, max) ?? 0);
}

export function normaliserIdentite(entree: unknown): IdentiteMachine {
  const o = objet(entree, 'identite');
  const uuidMateriel = texte(o['uuidMateriel'], 100);
  const nomMachine = texte(o['nomMachine'], 100);
  if (!uuidMateriel || uuidMateriel.length < 8 || !nomMachine) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Identité de la machine incomplète.');
  }
  const macs = Array.isArray(o['adressesMac']) ? o['adressesMac'] : [];
  return {
    numeroSerie: texte(o['numeroSerie'], 100),
    uuidMateriel: uuidMateriel.toUpperCase(),
    nomMachine,
    fabricant: texte(o['fabricant'], 100),
    modele: texte(o['modele'], 100),
    systeme: texte(o['systeme'], 150),
    adressesMac: macs
      .map((m) => texte(m, 17)?.toUpperCase().replaceAll('-', ':') ?? '')
      .filter((m) => /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(m))
      .slice(0, 20),
  };
}

export function normaliserSante(entree: unknown): SanteMachine {
  const o = objet(entree, 'sante');
  const disques = liste(o['disques'])
    .slice(0, 16)
    .map((d) => {
      const x = objet(d, 'disque');
      return {
        nom: texte(x['nom'], 100) ?? 'Disque',
        type: texte(x['type'], 20),
        tailleGo: nombre(x['tailleGo'], 0, 1_000_000),
        sante: texte(x['sante'], 20),
        predictionPanne: x['predictionPanne'] === true,
        usurePourcent: nombre(x['usurePourcent'], 0, 100),
        temperatureC: nombre(x['temperatureC'], -40, 150),
        erreursLectureNonCorrigees: nombre(x['erreursLectureNonCorrigees'], 0, 1e12),
      };
    });
  const volumes = liste(o['volumes'])
    .slice(0, 26)
    .flatMap((v) => {
      const x = objet(v, 'volume');
      const taille = nombre(x['tailleGo'], 0, 1_000_000);
      const libre = nombre(x['libreGo'], 0, 1_000_000);
      if (taille === null || libre === null || taille <= 0) return [];
      return [{ lettre: texte(x['lettre'], 10) ?? '?', tailleGo: taille, libreGo: Math.min(libre, taille) }];
    });
  let batterie: SanteMachine['batterie'] = null;
  if (o['batterie'] && typeof o['batterie'] === 'object') {
    const b = objet(o['batterie'], 'batterie');
    const concue = nombre(b['capaciteConcueMwh'], 0, 1_000_000);
    const pleine = nombre(b['capacitePleineMwh'], 0, 1_000_000);
    if (concue && concue > 0 && pleine !== null)
      batterie = { capaciteConcueMwh: concue, capacitePleineMwh: pleine };
  }
  return {
    disques,
    volumes,
    batterie,
    temperatureC: nombre(o['temperatureC'], -40, 150),
    memoireGo: nombre(o['memoireGo'], 0, 100_000),
    plantages7j: entier(o['plantages7j'], 10_000),
    arretsBrutaux7j: entier(o['arretsBrutaux7j'], 10_000),
    erreursMemoire7j: entier(o['erreursMemoire7j'], 10_000),
    demarreLe: texte(o['demarreLe'], 40),
  };
}

const arrondi = (n: number) => Math.round(n * 10) / 10;

/** Alertes déduites d'un relevé. Les seuils restent côté serveur : on les ajuste sans toucher aux machines. */
export function calculerAlertes(s: SanteMachine): AlerteCalculee[] {
  const alertes: AlerteCalculee[] = [];
  const defaillants = s.disques.filter(
    (d) =>
      d.predictionPanne || d.sante?.toLowerCase() === 'unhealthy' || (d.erreursLectureNonCorrigees ?? 0) > 0,
  );
  if (defaillants.length > 0) {
    alertes.push({
      code: 'DISQUE_DEFAILLANT',
      niveau: 'PANNE',
      message: `Le disque « ${defaillants[0]!.nom} » annonce une panne : sauvegardez les données et prévoyez son remplacement.`,
    });
  }
  const uses = s.disques.filter(
    (d) => !defaillants.includes(d) && (d.sante?.toLowerCase() === 'warning' || (d.usurePourcent ?? 0) >= 90),
  );
  if (uses.length > 0) {
    const u = uses[0]!;
    alertes.push({
      code: 'DISQUE_USE',
      niveau: 'ATTENTION',
      message: `Le disque « ${u.nom} » est usé${u.usurePourcent !== null ? ` à ${Math.round(u.usurePourcent)} %` : ''} : à remplacer prochainement.`,
    });
  }
  const pleins = s.volumes.filter((v) => v.libreGo / v.tailleGo < 0.05 && v.libreGo < 10);
  if (pleins.length > 0) {
    const v = pleins[0]!;
    alertes.push({
      code: 'DISQUE_PLEIN',
      niveau: 'ATTENTION',
      message: `Le lecteur ${v.lettre} est presque plein : ${arrondi(v.libreGo).toLocaleString('fr-FR')} Go libres sur ${arrondi(v.tailleGo).toLocaleString('fr-FR')} Go.`,
    });
  }
  if (s.batterie) {
    const ratio = s.batterie.capacitePleineMwh / s.batterie.capaciteConcueMwh;
    if (ratio < 0.5) {
      alertes.push({
        code: 'BATTERIE_USEE',
        niveau: 'ATTENTION',
        message: `La batterie ne tient plus que ${Math.round(ratio * 100)} % de sa charge d’origine : à remplacer.`,
      });
    }
  }
  const disqueChaud = s.disques.find((d) => (d.temperatureC ?? 0) > 65);
  if ((s.temperatureC ?? 0) > 90 || disqueChaud) {
    alertes.push({
      code: 'SURCHAUFFE',
      niveau: 'ATTENTION',
      message: disqueChaud
        ? `Le disque « ${disqueChaud.nom} » chauffe (${Math.round(disqueChaud.temperatureC!)} °C) : vérifiez la ventilation.`
        : `La machine chauffe (${Math.round(s.temperatureC!)} °C) : nettoyez les ventilateurs, dégagez les aérations.`,
    });
  }
  if (s.plantages7j >= 2) {
    alertes.push({
      code: 'PLANTAGES',
      niveau: 'PANNE',
      message: `${s.plantages7j} plantages (écran bleu) en 7 jours : la machine doit être examinée.`,
    });
  }
  if (s.arretsBrutaux7j >= 3) {
    alertes.push({
      code: 'ARRETS_BRUTAUX',
      niveau: 'ATTENTION',
      message: `${s.arretsBrutaux7j} arrêts brutaux en 7 jours : alimentation, batterie ou surchauffe à vérifier.`,
    });
  }
  if (s.erreursMemoire7j >= 1) {
    alertes.push({
      code: 'MEMOIRE_DEFAILLANTE',
      niveau: 'PANNE',
      message: `${s.erreursMemoire7j} erreur(s) matérielle(s) grave(s) signalée(s) par Windows en 7 jours : mémoire, processeur ou carte mère à tester.`,
    });
  }
  return alertes;
}

export function etatGlobal(alertes: readonly AlerteCalculee[]): 'BON' | 'ATTENTION' | 'PANNE' {
  if (alertes.some((a) => a.niveau === 'PANNE')) return 'PANNE';
  return alertes.length > 0 ? 'ATTENTION' : 'BON';
}
