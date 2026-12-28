import { ErreurMetier } from '@sigp/shared-kernel';

import {
  type AlerteCalculee,
  type CodeAlerte,
  liste,
  nombre,
  numeroSerieUtile,
  objet,
  texte,
} from './regles-sante.js';

/**
 * Inventaire complet envoyé une fois par jour par l'agent SIGP : matériel, système, sécurité et
 * logiciels installés pour toute la machine (jamais les fichiers ni ce que fait l'utilisateur).
 * Tout est contrôlé et borné ici : l'envoi vient d'une machine du client, jamais pris pour sûr.
 */
export type TypeMateriel = 'PORTABLE' | 'FIXE' | 'TOUT_EN_UN' | 'SERVEUR' | 'TABLETTE' | 'AUTRE';

export interface InventaireMateriel {
  type: TypeMateriel | null;
  processeurs: { nom: string; coeurs: number | null; threads: number | null; frequenceMhz: number | null }[];
  memoire: {
    totaleGo: number | null;
    emplacements: number | null;
    barrettes: {
      capaciteGo: number | null;
      vitesseMhz: number | null;
      fabricant: string | null;
      numeroSerie: string | null;
      emplacement: string | null;
    }[];
  };
  carteMere: { fabricant: string | null; modele: string | null; numeroSerie: string | null } | null;
  bios: { fabricant: string | null; version: string | null; date: string | null } | null;
  disques: {
    nom: string;
    type: string | null;
    tailleGo: number | null;
    numeroSerie: string | null;
    bus: string | null;
  }[];
  cartesGraphiques: { nom: string; memoireMo: number | null; versionPilote: string | null }[];
  reseau: { nom: string; mac: string | null; vitesseMbps: number | null }[];
  ecrans: {
    fabricant: string | null;
    modele: string | null;
    numeroSerie: string | null;
    annee: number | null;
  }[];
  imprimantes: { nom: string; pilote: string | null; port: string | null; reseau: boolean }[];
}

export interface InventaireSysteme {
  nom: string | null;
  version: string | null;
  build: number | null;
  architecture: string | null;
  installeLe: string | null;
  domaine: string | null;
  /** Licence Windows activée (null : inconnu). */
  active: boolean | null;
  adressesIp: string[];
}

export interface InventaireSecurite {
  /** null : Windows ne renseigne pas l'antivirus (ex. serveur) ; [] : aucun antivirus. */
  antivirus: { nom: string; actif: boolean | null; aJour: boolean | null }[] | null;
  pareFeuActif: boolean | null;
  chiffrementDisque: boolean | null;
  derniereMiseAJourLe: string | null;
  redemarrageEnAttente: boolean | null;
}

export interface Logiciel {
  nom: string;
  version: string | null;
  editeur: string | null;
  installeLe: string | null;
}

export interface InventairePoste {
  materiel: InventaireMateriel;
  systeme: InventaireSysteme;
  securite: InventaireSecurite;
  logiciels: Logiciel[];
}

export type CategorieChangement =
  | 'PROCESSEUR'
  | 'MEMOIRE'
  | 'DISQUE'
  | 'CARTE_MERE'
  | 'CARTE_GRAPHIQUE'
  | 'ECRAN'
  | 'IMPRIMANTE'
  | 'SYSTEME'
  | 'LOGICIEL';

export interface Changement {
  categorie: CategorieChangement;
  nature: 'AJOUT' | 'RETRAIT' | 'MODIFICATION';
  description: string;
}

const MAX_LOGICIELS = 1500;

function booleen(v: unknown): boolean | null {
  return typeof v === 'boolean' ? v : null;
}

/** Date AAAA-MM-JJ (accepte aussi AAAAMMJJ du registre et une date ISO complète). */
function dateJour(v: unknown): string | null {
  const t = texte(v, 40);
  if (!t) return null;
  const m = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(t);
  if (!m) return null;
  const [, a, mo, j] = m;
  if (
    Number(a) < 1980 ||
    Number(a) > 2100 ||
    Number(mo) < 1 ||
    Number(mo) > 12 ||
    Number(j) < 1 ||
    Number(j) > 31
  ) {
    return null;
  }
  return `${a}-${mo}-${j}`;
}

/** Type de boîtier SMBIOS (Win32_SystemEnclosure.ChassisTypes) en mots de tous les jours. */
export function typeMateriel(code: unknown): TypeMateriel | null {
  const n = nombre(code, 0, 100);
  if (n === null) return null;
  if ([8, 9, 10, 14, 31, 32].includes(n)) return 'PORTABLE';
  if ([3, 4, 5, 6, 7, 15, 16, 35, 36].includes(n)) return 'FIXE';
  if (n === 13) return 'TOUT_EN_UN';
  if ([17, 23, 25, 28, 29].includes(n)) return 'SERVEUR';
  if ([11, 30].includes(n)) return 'TABLETTE';
  return 'AUTRE';
}

const go = (octets: unknown) => {
  const n = nombre(octets, 0, 1e16);
  return n === null ? null : Math.round((n / 1024 ** 3) * 10) / 10;
};

export function normaliserInventaire(entree: unknown): InventairePoste {
  const o = objet(entree, 'inventaire');
  const m = objet(o['materiel'] ?? {}, 'materiel');
  const s = objet(o['systeme'] ?? {}, 'systeme');
  const sec = objet(o['securite'] ?? {}, 'securite');
  const mem = typeof m['memoire'] === 'object' && m['memoire'] ? objet(m['memoire'], 'memoire') : {};
  const cm = typeof m['carteMere'] === 'object' && m['carteMere'] ? objet(m['carteMere'], 'carteMere') : null;
  const bios = typeof m['bios'] === 'object' && m['bios'] ? objet(m['bios'], 'bios') : null;

  const materiel: InventaireMateriel = {
    type: typeMateriel(m['typeBoitier']),
    processeurs: liste(m['processeurs'])
      .slice(0, 8)
      .map((x) => objet(x, 'processeur'))
      .map((x) => ({
        nom: texte(x['nom'], 120) ?? 'Processeur',
        coeurs: nombre(x['coeurs'], 1, 1024),
        threads: nombre(x['threads'], 1, 4096),
        frequenceMhz: nombre(x['frequenceMhz'], 1, 20_000),
      })),
    memoire: {
      totaleGo: go(mem['totaleOctets']),
      emplacements: nombre(mem['emplacements'], 0, 64),
      barrettes: liste(mem['barrettes'])
        .slice(0, 64)
        .map((x) => objet(x, 'barrette'))
        .map((x) => ({
          capaciteGo: go(x['capaciteOctets']),
          vitesseMhz: nombre(x['vitesseMhz'], 1, 20_000),
          fabricant: texte(x['fabricant'], 60),
          numeroSerie: numeroSerieUtile(texte(x['numeroSerie'], 60)),
          emplacement: texte(x['emplacement'], 40),
        })),
    },
    carteMere: cm
      ? {
          fabricant: texte(cm['fabricant'], 80),
          modele: texte(cm['modele'], 80),
          numeroSerie: numeroSerieUtile(texte(cm['numeroSerie'], 80)),
        }
      : null,
    bios: bios
      ? {
          fabricant: texte(bios['fabricant'], 80),
          version: texte(bios['version'], 80),
          date: dateJour(bios['date']),
        }
      : null,
    disques: liste(m['disques'])
      .slice(0, 16)
      .map((x) => objet(x, 'disque'))
      .map((x) => ({
        nom: texte(x['nom'], 100) ?? 'Disque',
        type: texte(x['type'], 20),
        tailleGo: go(x['tailleOctets']),
        // Windows termine parfois le numéro d'un disque NVMe par un point.
        numeroSerie: numeroSerieUtile(texte(x['numeroSerie'], 80)?.replace(/\.+$/, '') ?? null),
        bus: texte(x['bus'], 20),
      })),
    cartesGraphiques: liste(m['cartesGraphiques'])
      .slice(0, 8)
      .map((x) => objet(x, 'carte graphique'))
      .map((x) => ({
        nom: texte(x['nom'], 120) ?? 'Carte graphique',
        memoireMo: nombre(x['memoireMo'], 0, 1_000_000),
        versionPilote: texte(x['versionPilote'], 40),
      })),
    reseau: liste(m['reseau'])
      .slice(0, 20)
      .map((x) => objet(x, 'carte réseau'))
      .map((x) => {
        const mac = texte(x['mac'], 20)?.toUpperCase().replace(/-/g, ':') ?? null;
        return {
          nom: texte(x['nom'], 120) ?? 'Carte réseau',
          mac: mac && /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac) ? mac : null,
          vitesseMbps: nombre(x['vitesseMbps'], 0, 1_000_000),
        };
      })
      .filter((x, i, tous) => !x.mac || tous.findIndex((y) => y.mac === x.mac) === i),
    ecrans: liste(m['ecrans'])
      .slice(0, 8)
      .map((x) => objet(x, 'écran'))
      .map((x) => ({
        fabricant: texte(x['fabricant'], 40),
        modele: texte(x['modele'], 80),
        numeroSerie: numeroSerieUtile(texte(x['numeroSerie'], 60)),
        annee: nombre(x['annee'], 1990, 2100),
      })),
    imprimantes: liste(m['imprimantes'])
      .slice(0, 30)
      .map((x) => objet(x, 'imprimante'))
      .map((x) => ({
        nom: texte(x['nom'], 120) ?? 'Imprimante',
        pilote: texte(x['pilote'], 120),
        port: texte(x['port'], 120),
        reseau: x['reseau'] === true,
      })),
  };

  const systeme: InventaireSysteme = {
    nom: texte(s['nom'], 120),
    version: texte(s['version'], 40),
    build: nombre(s['build'], 0, 1_000_000),
    architecture: texte(s['architecture'], 30),
    installeLe: dateJour(s['installeLe']),
    domaine: texte(s['domaine'], 120),
    active: booleen(s['active']),
    adressesIp: liste(s['adressesIp'])
      .map((x) => texte(x, 45))
      .filter((x): x is string => !!x && /^[0-9a-fA-F.:]+$/.test(x))
      .slice(0, 20),
  };

  const antivirus =
    sec['antivirus'] === null || sec['antivirus'] === undefined
      ? null
      : liste(sec['antivirus'])
          .slice(0, 10)
          .map((x) => objet(x, 'antivirus'))
          .map((x) => ({
            nom: texte(x['nom'], 120) ?? 'Antivirus',
            actif: booleen(x['actif']),
            aJour: booleen(x['aJour']),
          }));
  const securite: InventaireSecurite = {
    antivirus,
    pareFeuActif: booleen(sec['pareFeuActif']),
    chiffrementDisque: booleen(sec['chiffrementDisque']),
    derniereMiseAJourLe: dateJour(sec['derniereMiseAJourLe']),
    redemarrageEnAttente: booleen(sec['redemarrageEnAttente']),
  };

  const vus = new Set<string>();
  const logiciels: Logiciel[] = [];
  for (const x of liste(o['logiciels'])) {
    if (logiciels.length >= MAX_LOGICIELS) break;
    if (typeof x !== 'object' || x === null) continue;
    const l = x as Record<string, unknown>;
    const nom = texte(l['nom'], 200);
    if (!nom || vus.has(nom.toLowerCase())) continue;
    vus.add(nom.toLowerCase());
    logiciels.push({
      nom,
      version: texte(l['version'], 60),
      editeur: texte(l['editeur'], 120),
      installeLe: dateJour(l['installeLe']),
    });
  }
  logiciels.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));

  if (!materiel.processeurs.length && !systeme.nom) {
    throw new ErreurMetier('REQUETE_INVALIDE', 'Inventaire de la machine vide.');
  }
  return { materiel, systeme, securite, logiciels };
}

// —— Changements d'un inventaire au suivant ——

function comparer<T>(
  avant: readonly T[],
  apres: readonly T[],
  cle: (x: T) => string,
  libelle: (x: T) => string,
  categorie: CategorieChangement,
  mots: { ajout: string; retrait: string },
): Changement[] {
  const a = new Map(avant.map((x) => [cle(x), x]));
  const b = new Map(apres.map((x) => [cle(x), x]));
  const changements: Changement[] = [];
  for (const [k, x] of a) {
    if (!b.has(k))
      changements.push({ categorie, nature: 'RETRAIT', description: `${libelle(x)} ${mots.retrait}` });
  }
  for (const [k, x] of b) {
    if (!a.has(k))
      changements.push({ categorie, nature: 'AJOUT', description: `${libelle(x)} ${mots.ajout}` });
  }
  return changements;
}

const tailleGo = (n: number | null) => (n === null ? '' : ` de ${n.toLocaleString('fr-FR')} Go`);

export function detecterChangements(avant: InventairePoste | null, apres: InventairePoste): Changement[] {
  if (!avant) return [];
  const c: Changement[] = [];
  c.push(
    ...comparer(
      avant.materiel.processeurs,
      apres.materiel.processeurs,
      (p) => p.nom.toLowerCase(),
      (p) => `Processeur « ${p.nom} »`,
      'PROCESSEUR',
      { ajout: 'installé', retrait: 'retiré' },
    ),
  );
  if (avant.materiel.memoire.barrettes.length && apres.materiel.memoire.barrettes.length) {
    c.push(
      ...comparer(
        avant.materiel.memoire.barrettes,
        apres.materiel.memoire.barrettes,
        (b) => b.numeroSerie ?? `${b.emplacement}|${b.capaciteGo}`,
        (b) => `Barrette mémoire${tailleGo(b.capaciteGo)}${b.emplacement ? ` (${b.emplacement})` : ''}`,
        'MEMOIRE',
        { ajout: 'ajoutée', retrait: 'retirée' },
      ),
    );
  } else {
    const t1 = avant.materiel.memoire.totaleGo;
    const t2 = apres.materiel.memoire.totaleGo;
    if (t1 !== null && t2 !== null && Math.abs(t1 - t2) >= 0.5) {
      c.push({
        categorie: 'MEMOIRE',
        nature: t2 < t1 ? 'RETRAIT' : 'AJOUT',
        description: `Mémoire passée de ${t1.toLocaleString('fr-FR')} à ${t2.toLocaleString('fr-FR')} Go`,
      });
    }
  }
  c.push(
    ...comparer(
      avant.materiel.disques,
      apres.materiel.disques,
      (d) => d.numeroSerie ?? `${d.nom}|${d.tailleGo}`.toLowerCase(),
      (d) => `Disque « ${d.nom} »${tailleGo(d.tailleGo)}`,
      'DISQUE',
      { ajout: 'ajouté', retrait: 'retiré' },
    ),
  );
  const cm1 = avant.materiel.carteMere?.numeroSerie;
  const cm2 = apres.materiel.carteMere?.numeroSerie;
  if (cm1 && cm2 && cm1 !== cm2) {
    c.push({ categorie: 'CARTE_MERE', nature: 'MODIFICATION', description: 'Carte mère remplacée' });
  }
  c.push(
    ...comparer(
      avant.materiel.cartesGraphiques,
      apres.materiel.cartesGraphiques,
      (g) => g.nom.toLowerCase(),
      (g) => `Carte graphique « ${g.nom} »`,
      'CARTE_GRAPHIQUE',
      { ajout: 'installée', retrait: 'retirée' },
    ),
  );
  c.push(
    ...comparer(
      avant.materiel.ecrans,
      apres.materiel.ecrans,
      (e) => e.numeroSerie ?? `${e.fabricant}|${e.modele}`,
      (e) =>
        `Écran ${[e.fabricant, e.modele].filter(Boolean).join(' ') || 'inconnu'}${e.numeroSerie ? ` (n° ${e.numeroSerie})` : ''}`,
      'ECRAN',
      { ajout: 'branché', retrait: 'débranché' },
    ),
  );
  c.push(
    ...comparer(
      avant.materiel.imprimantes,
      apres.materiel.imprimantes,
      (i) => i.nom.toLowerCase(),
      (i) => `Imprimante « ${i.nom} »`,
      'IMPRIMANTE',
      { ajout: 'ajoutée', retrait: 'retirée' },
    ),
  );
  if (avant.systeme.version && apres.systeme.version && avant.systeme.version !== apres.systeme.version) {
    c.push({
      categorie: 'SYSTEME',
      nature: 'MODIFICATION',
      description: `${apres.systeme.nom ?? 'Windows'} : version ${avant.systeme.version} → ${apres.systeme.version}`,
    });
  }
  const logiciels = comparer(
    avant.logiciels,
    apres.logiciels,
    (l) => l.nom.toLowerCase(),
    (l) => `« ${l.nom}${l.version ? ` ${l.version}` : ''} »`,
    'LOGICIEL',
    { ajout: 'installé', retrait: 'désinstallé' },
  );
  if (logiciels.length > 50) {
    c.push(...logiciels.slice(0, 49), {
      categorie: 'LOGICIEL',
      nature: 'MODIFICATION',
      description: `Et ${logiciels.length - 49} autres logiciels installés ou désinstallés`,
    });
  } else {
    c.push(...logiciels);
  }
  return c.map((x) => ({ ...x, description: x.description.slice(0, 300) }));
}

// —— Alertes tirées de l'inventaire ——

export const CODES_INVENTAIRE: readonly CodeAlerte[] = [
  'ANTIVIRUS_ABSENT',
  'ANTIVIRUS_PERIME',
  'PARE_FEU_INACTIF',
  'WINDOWS_NON_ACTIVE',
  'MISES_A_JOUR_ABSENTES',
  'SYSTEME_NON_SUIVI',
  'MATERIEL_MODIFIE',
];

/** Pièces dont le retrait ou le remplacement doit être signalé (vol de pièces, échange non prévu). */
const PIECES_SURVEILLEES: readonly CategorieChangement[] = [
  'PROCESSEUR',
  'MEMOIRE',
  'DISQUE',
  'CARTE_MERE',
  'CARTE_GRAPHIQUE',
];

const JOURS_SANS_MISE_A_JOUR = 60;

export function calculerAlertesInventaire(
  inv: InventairePoste,
  changements: readonly Changement[],
  maintenant = new Date(),
): AlerteCalculee[] {
  const alertes: AlerteCalculee[] = [];
  const av = inv.securite.antivirus;
  if (av) {
    const actifs = av.filter((a) => a.actif === true);
    if (actifs.length === 0) {
      alertes.push({
        code: 'ANTIVIRUS_ABSENT',
        niveau: 'ATTENTION',
        message: av.length
          ? `L’antivirus « ${av[0]!.nom} » est désactivé : la machine n’est plus protégée.`
          : 'Aucun antivirus sur la machine : elle n’est pas protégée.',
      });
    } else if (actifs.every((a) => a.aJour === false)) {
      alertes.push({
        code: 'ANTIVIRUS_PERIME',
        niveau: 'ATTENTION',
        message: `L’antivirus « ${actifs[0]!.nom} » n’est pas à jour : il ne reconnaît pas les menaces récentes.`,
      });
    }
  }
  if (inv.securite.pareFeuActif === false) {
    alertes.push({
      code: 'PARE_FEU_INACTIF',
      niveau: 'ATTENTION',
      message: 'Le pare-feu de Windows est désactivé : réactivez-le.',
    });
  }
  if (inv.systeme.active === false) {
    alertes.push({
      code: 'WINDOWS_NON_ACTIVE',
      niveau: 'ATTENTION',
      message: 'La licence Windows n’est pas activée : vérifiez la licence de la machine.',
    });
  }
  const maj = inv.securite.derniereMiseAJourLe;
  if (maj) {
    const jours = Math.floor((maintenant.getTime() - new Date(`${maj}T00:00:00Z`).getTime()) / 86_400_000);
    if (jours > JOURS_SANS_MISE_A_JOUR) {
      alertes.push({
        code: 'MISES_A_JOUR_ABSENTES',
        niveau: 'ATTENTION',
        message: `Aucune mise à jour Windows installée depuis ${jours} jours : lancez Windows Update.`,
      });
    }
  }
  const nom = inv.systeme.nom ?? '';
  if (
    /windows/i.test(nom) &&
    !/server/i.test(nom) &&
    inv.systeme.build !== null &&
    inv.systeme.build < 22000
  ) {
    alertes.push({
      code: 'SYSTEME_NON_SUIVI',
      niveau: 'ATTENTION',
      message: `${nom} ne reçoit plus de correctifs de sécurité de Microsoft : passez à Windows 11 ou remplacez la machine.`,
    });
  }
  const pieces = changements.filter(
    (x) =>
      PIECES_SURVEILLEES.includes(x.categorie) && (x.nature === 'RETRAIT' || x.nature === 'MODIFICATION'),
  );
  if (pieces.length) {
    alertes.push({
      code: 'MATERIEL_MODIFIE',
      niveau: 'ATTENTION',
      message:
        `Pièce retirée ou remplacée : ${pieces.map((x) => x.description.charAt(0).toLowerCase() + x.description.slice(1)).join(' ; ')}.`.slice(
          0,
          500,
        ),
    });
  }
  return alertes;
}
