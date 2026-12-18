import type { Courriel } from '../socle/courriel.service.js';
import { logoBurinfort } from './marque.js';

/** Modèles d'e-mails transactionnels SaaS (fonctions pures : sujet, HTML, texte). */

const FCFA = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const dateFr = (iso: string) =>
  new Date(iso).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

export function echapper(s: string): string {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

interface Contenu {
  sujet: string;
  titre: string;
  paragraphes: string[];
  action?: { libelle: string; url: string };
  note?: string;
  /** On peut répondre à cet e-mail : la réponse arrive à cette adresse. */
  repondreA?: string | undefined;
}

/** Mise en page commune (tableaux + styles en ligne : compatibilité des clients de messagerie). */
function gabarit(a: string, c: Contenu): Courriel {
  const logo = logoBurinfort();
  const entete = logo
    ? '<img src="cid:logo-burinfort" alt="Burinfort SA" width="170" style="display:block;border:0;height:auto">'
    : '<strong style="font-size:20px">Burinfort SA</strong>';
  const bouton = c.action
    ? `<p style="margin:28px 0"><a href="${echapper(c.action.url)}" style="background:#2563eb;color:#ffffff;text-decoration:none;padding:13px 22px;border-radius:8px;font-weight:600;display:inline-block">${echapper(c.action.libelle)}</a></p>`
    : '';
  const html = `<!doctype html><html lang="fr"><body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0b1f3a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="padding:24px 32px;border-bottom:1px solid #e2e8f0">${entete}</td></tr>
<tr><td style="padding:32px">
<h1 style="font-size:22px;margin:0 0 16px">${echapper(c.titre)}</h1>
${c.paragraphes.map((p) => `<p style="font-size:15px;line-height:1.6;margin:0 0 14px">${p}</p>`).join('\n')}
${bouton}
${c.note ? `<p style="font-size:13px;color:#64748b;line-height:1.5;margin:0">${c.note}</p>` : ''}
</td></tr>
<tr><td style="padding:20px 32px;background:#f8fafc;font-size:12px;color:#64748b;line-height:1.5">
SIGP — logiciel de gestion du patrimoine, une solution Burinfort SA.<br>
${c.repondreA ? 'Vous pouvez répondre directement à cet e-mail.' : 'Cet e-mail est envoyé automatiquement, merci de ne pas y répondre.'}
</td></tr></table></td></tr></table></body></html>`;
  const texte = [
    c.titre,
    '',
    ...c.paragraphes.map((p) => p.replace(/<[^>]+>/g, '')),
    ...(c.action ? ['', `${c.action.libelle} : ${c.action.url}`] : []),
    ...(c.note ? ['', c.note.replace(/<[^>]+>/g, '')] : []),
    '',
    '—',
    'SIGP — une solution Burinfort SA',
  ].join('\n');
  return {
    a,
    sujet: c.sujet,
    html,
    texte,
    ...(c.repondreA ? { repondreA: c.repondreA } : {}),
    ...(logo
      ? {
          piecesJointes: [
            { nom: 'burinfort-sa.png', contenu: logo, cid: 'logo-burinfort', type: 'image/png' },
          ],
        }
      : {}),
  };
}

export function courrielBienvenue(p: {
  a: string;
  prenom: string;
  organisation: string;
  offre: string;
  finEssai: string;
  urlApplication: string;
  /** Application mobile d'inventaire (installable depuis le navigateur du téléphone). */
  urlMobile?: string;
  codeClient: string;
}): Courriel {
  return gabarit(p.a, {
    sujet: 'Bienvenue sur SIGP — votre espace est prêt',
    titre: `Bienvenue, ${p.prenom} !`,
    paragraphes: [
      `L’espace SIGP de <strong>${echapper(p.organisation)}</strong> est créé. Votre essai gratuit de l’offre <strong>${echapper(p.offre)}</strong> est actif jusqu’au <strong>${dateFr(p.finEssai)}</strong>.`,
      'À votre première connexion, nous vous demanderons de confirmer votre adresse e-mail par un lien.',
      'Pour bien démarrer : importez vos biens depuis vos fichiers Excel, imprimez les étiquettes QR, puis lancez votre première campagne d’inventaire.',
      ...(p.urlMobile
        ? [
            `<strong>Application mobile d’inventaire</strong> : ouvrez <a href="${echapper(p.urlMobile)}">${echapper(p.urlMobile)}</a> sur votre téléphone, puis « Installer l’application » (Android) ou « Sur l’écran d’accueil » (iPhone). Le QR code est aussi dans votre espace, menu « Application mobile ».`,
          ]
        : []),
    ],
    action: { libelle: 'Accéder à mon espace', url: p.urlApplication },
    note: `Votre code client : <strong>${echapper(p.codeClient)}</strong> (à communiquer au support).`,
  });
}

/** Invitation d'un collègue créé par l'administrateur de l'espace (lien d'activation à usage unique). */
/** Notification SIGP relayée par e-mail (PIL-04) : même texte que la cloche, lien vers l'application. */
export function courrielNotification(p: {
  a: string;
  prenom: string;
  titre: string;
  message: string;
  urlApplication: string;
}): Courriel {
  return gabarit(p.a, {
    sujet: `SIGP — ${p.titre}`,
    titre: `Bonjour ${p.prenom},`,
    paragraphes: [`<strong>${echapper(p.titre)}</strong>`, echapper(p.message)],
    action: { libelle: 'Ouvrir SIGP', url: p.urlApplication },
    note: 'Vous recevez cet e-mail selon vos préférences de notification (Mon profil › Notifications).',
  });
}

export function courrielInvitation(p: {
  a: string;
  prenom: string;
  organisation: string;
  inviteur: string;
  identifiant: string;
  jeton: string;
  expireLe: string;
  urlActivation: string;
}): Courriel {
  return gabarit(p.a, {
    sujet: `Invitation à rejoindre l’espace SIGP de ${p.organisation}`,
    titre: `Bonjour ${p.prenom},`,
    paragraphes: [
      `<strong>${echapper(p.inviteur)}</strong> vous a ouvert un compte sur SIGP, le logiciel de gestion du patrimoine de <strong>${echapper(p.organisation)}</strong>.`,
      `Votre identifiant de connexion : <strong>${echapper(p.identifiant)}</strong>.`,
      `Choisissez votre mot de passe avec le bouton ci-dessous. Ce lien est personnel et valable jusqu’au <strong>${dateFr(p.expireLe)}</strong>.`,
      `Depuis l’application mobile, saisissez votre identifiant puis ce code d’activation : <strong style="font-family:monospace">${echapper(p.jeton)}</strong>.`,
    ],
    action: { libelle: 'Activer mon compte', url: p.urlActivation },
    note: 'Vous n’attendiez pas cette invitation ? Ignorez cet e-mail : aucun accès n’est ouvert tant que le mot de passe n’est pas choisi.',
  });
}

export function courrielPaiementConfirme(p: {
  a: string;
  organisation: string;
  numeroFacture: string;
  montantTtc: number;
  periodeDebut: string;
  periodeFin: string;
  urlAbonnement: string;
}): Courriel {
  return gabarit(p.a, {
    sujet: `Paiement reçu — facture ${p.numeroFacture}`,
    titre: 'Merci, votre paiement est confirmé',
    paragraphes: [
      `Nous avons bien reçu le paiement de <strong>${FCFA.format(p.montantTtc)} FCFA TTC</strong> pour l’abonnement SIGP de ${echapper(p.organisation)}.`,
      `Période couverte : du ${dateFr(p.periodeDebut)} au ${dateFr(p.periodeFin)}. Facture n° <strong>${echapper(p.numeroFacture)}</strong>.`,
    ],
    action: { libelle: 'Voir mes factures', url: p.urlAbonnement },
  });
}

export function courrielResiliationDemandee(p: {
  a: string;
  organisation: string;
  effetLe: string;
  immediate: boolean;
  urlAbonnement: string;
}): Courriel {
  return gabarit(p.a, {
    sujet: 'Confirmation de résiliation de votre abonnement SIGP',
    titre: 'Votre résiliation est enregistrée',
    paragraphes: p.immediate
      ? [
          `La résiliation de l’abonnement de ${echapper(p.organisation)} est effective immédiatement.`,
          'Vos données restent consultables et exportables, mais les saisies sont suspendues.',
        ]
      : [
          `La résiliation de l’abonnement de ${echapper(p.organisation)} prendra effet le <strong>${dateFr(p.effetLe)}</strong>, à la fin de la période déjà réglée. Aucun remboursement n’est dû sur cette période.`,
          `Vous pouvez continuer à utiliser votre espace normalement jusqu’à cette date, et annuler cette résiliation à tout moment avant qu’elle ne prenne effet.`,
        ],
    action: { libelle: 'Gérer mon abonnement', url: p.urlAbonnement },
  });
}

export function courrielResiliationAnnulee(p: {
  a: string;
  organisation: string;
  urlAbonnement: string;
}): Courriel {
  return gabarit(p.a, {
    sujet: 'Votre résiliation SIGP a été annulée',
    titre: 'Résiliation annulée',
    paragraphes: [
      `La demande de résiliation de l’abonnement de ${echapper(p.organisation)} a été annulée. Votre abonnement se poursuit normalement.`,
    ],
    action: { libelle: 'Voir mon abonnement', url: p.urlAbonnement },
  });
}

export type TypeRelance =
  'ESSAI_J7' | 'ESSAI_J3' | 'ESSAI_J1' | 'ESSAI_TERMINE' | 'ECHEANCE_J7' | 'ECHEANCE_DEPASSEE';

/** Texte court de la notification dans l'application (cloche), par type de relance. */
export function notificationRelance(type: TypeRelance, date: string): { titre: string; message: string } {
  const jour = dateFr(date);
  const textes: Record<TypeRelance, { titre: string; message: string }> = {
    ESSAI_J7: {
      titre: 'Essai gratuit : 7 jours restants',
      message: `Votre essai se termine le ${jour}. Souscrivez pour continuer sans interruption.`,
    },
    ESSAI_J3: {
      titre: 'Essai gratuit : 3 jours restants',
      message: `Votre essai se termine le ${jour}. Pensez à souscrire votre abonnement.`,
    },
    ESSAI_J1: {
      titre: 'Dernier jour d’essai',
      message: `Votre essai se termine le ${jour}. Sans abonnement, l’espace passera en lecture seule.`,
    },
    ESSAI_TERMINE: {
      titre: 'Essai terminé',
      message: 'Votre espace est en lecture seule. Réglez votre abonnement pour reprendre les saisies.',
    },
    ECHEANCE_J7: {
      titre: 'Échéance dans 7 jours',
      message: `Votre abonnement arrive à échéance le ${jour}.`,
    },
    ECHEANCE_DEPASSEE: {
      titre: 'Échéance dépassée',
      message: `L’échéance du ${jour} est passée : réglez sous 7 jours pour éviter la lecture seule.`,
    },
  };
  return textes[type];
}

export function courrielRelance(p: {
  a: string;
  organisation: string;
  type: TypeRelance;
  date: string;
  offre: string;
  urlAbonnement: string;
}): Courriel {
  const contenus: Record<typeof p.type, Omit<Contenu, 'action'>> = {
    ESSAI_J7: {
      sujet: 'Votre essai SIGP : encore 7 jours',
      titre: 'Une semaine d’essai restante',
      paragraphes: [
        `L’essai gratuit de ${echapper(p.organisation)} se termine le <strong>${dateFr(p.date)}</strong>.`,
        'Profitez-en pour importer vos biens, imprimer vos étiquettes et tester l’inventaire mobile. Vous pourrez souscrire à tout moment, sans perdre vos jours d’essai.',
      ],
    },
    ESSAI_J1: {
      sujet: 'Dernier jour d’essai SIGP',
      titre: 'Votre essai se termine demain',
      paragraphes: [
        `L’essai gratuit de ${echapper(p.organisation)} se termine le <strong>${dateFr(p.date)}</strong>.`,
        'Sans abonnement, votre espace passera en lecture seule : vos données resteront consultables, mais les saisies et la synchronisation des inventaires mobiles seront suspendues.',
      ],
    },
    ESSAI_J3: {
      sujet: 'Votre essai SIGP se termine bientôt',
      titre: 'Plus que quelques jours d’essai',
      paragraphes: [
        `L’essai gratuit de ${echapper(p.organisation)} se termine le <strong>${dateFr(p.date)}</strong>.`,
        `Souscrivez l’offre ${echapper(p.offre)} pour continuer sans interruption : paiement par Wave, Orange Money, MTN, Moov ou Djamo.`,
      ],
    },
    ESSAI_TERMINE: {
      sujet: 'Votre essai SIGP est terminé',
      titre: 'Votre espace est passé en lecture seule',
      paragraphes: [
        `L’essai de ${echapper(p.organisation)} s’est terminé le ${dateFr(p.date)}. Vos données restent consultables et exportables, mais les saisies sont suspendues.`,
        'Réglez votre abonnement pour reprendre immédiatement là où vous en étiez.',
      ],
    },
    ECHEANCE_J7: {
      sujet: 'Votre abonnement SIGP arrive à échéance',
      titre: 'Échéance dans 7 jours',
      paragraphes: [
        `L’abonnement de ${echapper(p.organisation)} arrive à échéance le <strong>${dateFr(p.date)}</strong>.`,
        'Renouvelez-le dès maintenant : la nouvelle période démarrera à la fin de celle en cours.',
      ],
    },
    ECHEANCE_DEPASSEE: {
      sujet: 'Abonnement SIGP à régulariser',
      titre: 'Votre échéance est dépassée',
      paragraphes: [
        `L’échéance de l’abonnement de ${echapper(p.organisation)} était le ${dateFr(p.date)}.`,
        'Sans règlement sous 7 jours, l’espace passera en lecture seule (vos données restent accessibles).',
      ],
    },
  };
  return gabarit(p.a, {
    ...contenus[p.type],
    action: { libelle: 'Régler mon abonnement', url: p.urlAbonnement },
  });
}

export function courrielAccuseDemo(p: { a: string; nom: string }): Courriel {
  return gabarit(p.a, {
    sujet: 'Votre demande de démonstration SIGP',
    titre: `Merci, ${p.nom}`,
    paragraphes: [
      'Nous avons bien reçu votre demande de démonstration.',
      'Un conseiller Burinfort SA vous recontacte sous un jour ouvré pour convenir d’un créneau.',
    ],
  });
}

/** Réponse de l'équipe à une demande de démonstration (la personne n'a pas encore d'espace SIGP). */
export function courrielReponseDemo(p: {
  a: string;
  nom: string;
  reponse: string;
  repondreA?: string | undefined;
}): Courriel {
  return gabarit(p.a, {
    sujet: 'Votre demande de démonstration SIGP',
    titre: `Bonjour ${p.nom},`,
    paragraphes: [echapper(p.reponse).replaceAll('\n', '<br>')],
    repondreA: p.repondreA,
  });
}

/** Problème signalé par un client : alerte de l'équipe d'exploitation. */
export function courrielSignalementInterne(p: {
  a: string;
  organisation: string;
  nom: string;
  email: string;
  objet: string;
  message: string;
  urlConsole: string;
}): Courriel {
  return gabarit(p.a, {
    sujet: `Problème signalé — ${p.organisation}`,
    titre: p.objet,
    paragraphes: [
      `<strong>${echapper(p.nom)}</strong> (${echapper(p.email)}) — ${echapper(p.organisation)}`,
      echapper(p.message).replaceAll('\n', '<br>'),
    ],
    action: { libelle: 'Répondre depuis la console', url: p.urlConsole },
  });
}

/** Réponse de l'équipe au client qui a signalé un problème. */
export function courrielReponseSignalement(p: {
  a: string;
  prenom: string;
  objet: string;
  reponse: string;
  resolu: boolean;
  urlApplication: string;
}): Courriel {
  return gabarit(p.a, {
    sujet: `Réponse à votre message — ${p.objet}`,
    titre: `Bonjour ${p.prenom},`,
    paragraphes: [
      `L’équipe SIGP a répondu à votre message « ${echapper(p.objet)} » :`,
      echapper(p.reponse).replaceAll('\n', '<br>'),
      ...(p.resolu ? ['Ce message est maintenant marqué comme résolu.'] : []),
    ],
    action: { libelle: 'Voir la conversation', url: p.urlApplication },
    note: 'Pour répondre, ouvrez la conversation dans SIGP.',
  });
}

export function courrielDemoInterne(p: {
  a: string;
  nom: string;
  organisation: string;
  email: string;
  telephone: string | null;
  pays: string | null;
  nombreBiens: string | null;
  message: string | null;
  offre: string | null;
}): Courriel {
  const ligne = (libelle: string, valeur: string | null) =>
    `<strong>${libelle} :</strong> ${valeur ? echapper(valeur) : '—'}`;
  return gabarit(p.a, {
    sujet: `Nouvelle demande de démo — ${p.organisation}`,
    titre: 'Nouvelle demande de démonstration',
    paragraphes: [
      [
        ligne('Contact', p.nom),
        ligne('Organisation', p.organisation),
        ligne('E-mail', p.email),
        ligne('Téléphone', p.telephone),
        ligne('Pays', p.pays),
        ligne('Nombre de biens', p.nombreBiens),
        ligne('Offre', p.offre),
      ].join('<br>'),
      p.message ? `<em>${echapper(p.message)}</em>` : 'Aucun message.',
    ],
  });
}

/** Compte modifié par l'équipe : l'ANCIENNE adresse est prévenue, au cas où ce ne serait pas voulu. */
export function courrielCompteModifie(p: {
  a: string;
  prenom: string;
  changements: string[];
  nouvelleAdresse: string | null;
  repondreA?: string | undefined;
}): Courriel {
  return gabarit(p.a, {
    sujet: 'Votre compte SIGP a été modifié',
    titre: `Bonjour ${p.prenom},`,
    paragraphes: [
      'À votre demande, l’équipe SIGP a modifié votre compte :',
      p.changements.map((c) => `• ${echapper(c)}`).join('<br>'),
      ...(p.nouvelleAdresse
        ? [
            `Les e-mails de SIGP iront désormais à <strong>${echapper(p.nouvelleAdresse)}</strong>. À votre prochaine connexion, confirmez cette adresse avec le lien que vous y recevrez.`,
          ]
        : []),
    ],
    note: 'Vous n’avez rien demandé ? Prévenez-nous tout de suite.',
    repondreA: p.repondreA,
  });
}

export function courrielCompteSuspendu(p: {
  a: string;
  prenom: string;
  organisation: string;
  repondreA?: string | undefined;
}): Courriel {
  return gabarit(p.a, {
    sujet: 'Votre accès à SIGP est suspendu',
    titre: `Bonjour ${p.prenom},`,
    paragraphes: [
      `Votre compte SIGP dans l’espace de <strong>${echapper(p.organisation)}</strong> est suspendu par l’équipe SIGP. Vous ne pouvez plus vous connecter pour le moment.`,
      'Les données de votre organisation ne sont ni effacées ni modifiées.',
    ],
    note: 'Pour en savoir plus, ou si vous pensez qu’il s’agit d’une erreur, contactez l’équipe SIGP.',
    repondreA: p.repondreA,
  });
}

export function courrielCompteReactive(p: { a: string; prenom: string; urlApplication: string }): Courriel {
  return gabarit(p.a, {
    sujet: 'Votre accès à SIGP est rétabli',
    titre: `Bonjour ${p.prenom},`,
    paragraphes: ['Votre compte SIGP est de nouveau actif : vous pouvez vous connecter comme avant.'],
    action: { libelle: 'Se connecter', url: p.urlApplication },
  });
}

export function courrielDoubleAuthentificationRetiree(p: {
  a: string;
  prenom: string;
  urlApplication: string;
  repondreA?: string | undefined;
}): Courriel {
  return gabarit(p.a, {
    sujet: 'Votre code à 6 chiffres SIGP a été retiré',
    titre: `Bonjour ${p.prenom},`,
    paragraphes: [
      'À votre demande, l’équipe SIGP a retiré l’application qui vous donnait le code à 6 chiffres.',
      'À votre prochaine connexion, il pourra vous être demandé d’en enregistrer une nouvelle, avec le QR code affiché à l’écran.',
    ],
    action: { libelle: 'Se connecter', url: p.urlApplication },
    note: 'Vous n’avez rien demandé ? Changez votre mot de passe et prévenez-nous tout de suite.',
    repondreA: p.repondreA,
  });
}
