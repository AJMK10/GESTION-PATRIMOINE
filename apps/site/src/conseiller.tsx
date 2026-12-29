import { type FormEvent, useEffect, useRef, useState } from 'react';

import { api, ErreurApi } from './api.js';
import { EDITEUR } from './editeur.js';
import {
  IconeSon,
  MISANDRO,
  PortraitMisandro,
  SceneMisandro,
  useVoixMisandro,
  voixDisponible,
  type PhraseDiscours,
} from './misandro.js';
import './conseiller.css';

/**
 * Misandro, du support Burinfort, accompagne les visiteurs du site : messages selon la partie de
 * la page regardée, réponses toutes prêtes aux questions fréquentes, et présentation de SIGP en
 * 30 secondes (personnage dessiné qui parle, avec gestes et sous-titres).
 */
const ROLE = 'Support & contact SIGP';

/** Présentation de SIGP aux visiteurs, en une trentaine de secondes. */
const DISCOURS_SITE: PhraseDiscours[] = [
  {
    geste: 'coucou',
    texte: 'Bonjour, je suis Misandro, de l’équipe SIGP. Je vous présente SIGP en trente secondes.',
  },
  {
    geste: 'explique',
    texte:
      'SIGP tient le registre de tous vos biens : ce que vous possédez, où il se trouve, et ce qu’il vaut.',
  },
  {
    geste: 'montre',
    texte:
      'Chaque bien reçoit une étiquette QR. Vos agents font l’inventaire avec un simple téléphone, même sans réseau.',
  },
  {
    geste: 'explique',
    texte:
      'Les écarts sont validés, puis SIGP calcule les amortissements et prépare la liasse selon le SYSCOHADA.',
  },
  {
    geste: 'pouce',
    texte: 'Essayez gratuitement pendant quatorze jours, ou demandez-moi une démo. À tout de suite !',
  },
];

/** Message affiché selon la partie de la page visible. */
const MESSAGES: { selecteur: string; texte: string }[] = [
  {
    selecteur: '.v3-hero',
    texte:
      'Bonjour, je suis Misandro, du support SIGP. Je peux vous montrer SIGP sur vos propres biens, en 30 minutes, sans engagement.',
  },
  {
    selecteur: '#v3-telephone',
    texte: 'L’inventaire se fait au téléphone, même sans réseau. Voulez-vous le voir en vrai ?',
  },
  {
    selecteur: '#pour-qui',
    texte:
      'Entreprise, administration ou école : dites-moi votre secteur, je vous montre l’exemple qui vous ressemble.',
  },
  {
    selecteur: '#comment-ca-marche',
    texte: 'Vous avez déjà un fichier Excel de vos biens ? Nous pouvons l’importer ensemble pendant la démo.',
  },
  {
    selecteur: '.schema-circuit',
    texte:
      'Du scan sur le terrain jusqu’à la liasse SYSCOHADA, tout est relié. Je vous explique en quelques minutes ?',
  },
  {
    selecteur: '.bloc-editeur',
    texte: 'Notre équipe vous accompagne pour la mise en place, la formation et le premier inventaire.',
  },
];

/** Questions toutes prêtes : Misandro répond tout de suite, sans IA ni frais. */
const FAQ: { q: string; r: string; lien?: { href: string; texte: string }; formulaire?: boolean }[] = [
  {
    q: 'Combien ça coûte ?',
    r: 'Le prix dépend du nombre de biens que vous gérez, pas du nombre de personnes qui utilisent SIGP. Toutes les offres sont sur la page Tarifs.',
    lien: { href: '#/tarifs', texte: 'Voir les tarifs' },
  },
  {
    q: 'Comment essayer gratuitement ?',
    r: 'Vous créez votre espace en deux minutes : 14 jours gratuits, sans carte bancaire. Je vous guide ensuite dans l’application.',
    lien: { href: '#/inscription', texte: 'Créer mon espace' },
  },
  {
    q: 'L’inventaire marche sans internet ?',
    r: 'Oui. Vos agents scannent les étiquettes QR avec l’application sur téléphone, même sans réseau. Tout part dès que la connexion revient.',
    lien: { href: '#/mobile', texte: 'Voir l’application mobile' },
  },
  {
    q: 'Est-ce conforme au SYSCOHADA ?',
    r: 'Oui : amortissements linéaire et dégressif, sorties de biens, écritures comptables et notes de la liasse (3A, 3C, 3D) selon le SYSCOHADA révisé.',
  },
  {
    q: 'Puis-je importer mon fichier Excel ?',
    r: 'Oui. SIGP contrôle chaque ligne, explique les rejets et crée vos biens avec leur valeur et leur historique.',
  },
  {
    q: 'Et pour les ordinateurs ?',
    r: 'L’agent SIGP pour Windows relève la fiche technique de vos ordinateurs. Ensuite, c’est toujours une personne qui décide de les ajouter aux biens.',
    lien: { href: '#/agent', texte: 'Découvrir l’agent SIGP' },
  },
  {
    q: 'Qui voit mes données ?',
    r: 'Chaque organisation a son propre espace. Seules les personnes que vous invitez voient vos biens, chacune selon son rôle.',
  },
  {
    q: 'Je veux parler à quelqu’un',
    r: 'Avec plaisir ! Laissez vos coordonnées ici : l’équipe Burinfort vous rappelle pour une démo sur vos propres biens.',
    formulaire: true,
  },
];

/** Premier message de Misandro sur les autres pages du site. */
const ACCUEIL_PAGE: Record<string, string> = {
  fonctionnalites:
    'Bonjour, je suis Misandro. Un module vous intéresse ? Posez-moi une question, ou je vous le montre en démo.',
  mobile:
    'L’application mobile est incluse dans toutes les offres. Je peux vous montrer un inventaire au téléphone, en direct.',
  agent:
    'L’agent SIGP s’installe en quelques minutes sur vos ordinateurs. Besoin d’aide pour le déployer ? Je suis là.',
  biens:
    'Vous ne voyez pas votre type de bien ? Dites-le-moi : vous pouvez créer vos propres familles dans SIGP.',
  tarifs:
    'Besoin d’aide pour choisir ? Dites-moi combien de biens vous gérez, je vous conseille l’offre adaptée.',
  demo: 'Remplissez le formulaire : l’équipe vous rappelle pour une démo de 30 minutes sur vos propres biens.',
};

const INDEX_CONTACT = FAQ.findIndex((f) => f.formulaire);

/** Coordonnées laissées dans le chat : même envoi que le formulaire de la page Démo. */
function FormulaireContact({ page, onEnvoye }: { page: string; onEnvoye: (prenom: string) => void }) {
  const [v, setV] = useState({ nom: '', organisation: '', email: '', telephone: '', siteWeb: '' });
  const [erreurs, setErreurs] = useState<Record<string, string>>({});
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const maj = (champ: keyof typeof v) => (e: { target: { value: string } }) =>
    setV((x) => ({ ...x, [champ]: e.target.value }));

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    setErreurs({});
    setErreur(null);
    setEnvoi(true);
    try {
      await api.demanderDemo({
        ...v,
        message: `Demande laissée dans le chat de Misandro (page : ${page}).`,
      });
      onEnvoye(v.nom.trim().split(/\s+/)[0] ?? '');
    } catch (err) {
      if (err instanceof ErreurApi && err.champs.length) {
        setErreurs(Object.fromEntries(err.champs.map((c) => [c.champ, c.message])));
      } else {
        setErreur(err instanceof Error ? err.message : 'Envoi impossible pour le moment.');
      }
    } finally {
      setEnvoi(false);
    }
  }

  const champ = (
    nom: 'nom' | 'organisation' | 'email' | 'telephone',
    libelle: string,
    options: { type?: string; autoComplete?: string; requis?: boolean; aide?: string } = {},
  ) => (
    <label className="cons-champ">
      <span>
        {libelle}
        {options.requis === false && <small> (facultatif)</small>}
      </span>
      <input
        type={options.type ?? 'text'}
        value={v[nom]}
        onChange={maj(nom)}
        autoComplete={options.autoComplete}
        required={options.requis !== false}
        placeholder={options.aide}
        aria-invalid={erreurs[nom] ? true : undefined}
      />
      {erreurs[nom] && <em>{erreurs[nom]}</em>}
    </label>
  );

  return (
    <form className="cons-formulaire" onSubmit={envoyer} noValidate={false}>
      {champ('nom', 'Votre nom', { autoComplete: 'name' })}
      {champ('organisation', 'Organisation', { autoComplete: 'organization', aide: 'ou « Particulier »' })}
      {champ('email', 'E-mail', { type: 'email', autoComplete: 'email' })}
      {champ('telephone', 'Téléphone', { type: 'tel', autoComplete: 'tel', requis: false })}
      <input
        className="piege"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden
        name="siteWeb"
        value={v.siteWeb}
        onChange={maj('siteWeb')}
      />
      {erreur && <p className="cons-erreur">{erreur}</p>}
      <button type="submit" className="cons-principal" disabled={envoi}>
        {envoi ? 'Envoi…' : 'Être rappelé'}
      </button>
      <p className="cons-mention">
        Vos coordonnées servent uniquement à vous recontacter. <a href="#/confidentialite">Confidentialité</a>
      </p>
    </form>
  );
}

const CLE_FERME = 'sigp-conseiller-ferme';
const DELAI_ARRIVEE = 3500;

const lireSession = (cle: string) => {
  try {
    return sessionStorage.getItem(cle);
  } catch {
    return null;
  }
};
const ecrireSession = (cle: string, valeur: string | null) => {
  try {
    if (valeur === null) sessionStorage.removeItem(cle);
    else sessionStorage.setItem(cle, valeur);
  } catch {
    /* navigation privée : on ne retient pas */
  }
};

export function Conseiller({ page }: { page: string }) {
  const [visible, setVisible] = useState(false);
  const [ouvert, setOuvert] = useState(() => {
    // Sur téléphone, on commence par la petite photo pour ne pas cacher la page.
    if (window.matchMedia('(max-width: 600px)').matches) return false;
    return lireSession(CLE_FERME) !== '1';
  });
  const [message, setMessage] = useState(0);
  const [ecrit, setEcrit] = useState(true);
  const [question, setQuestion] = useState<number | null>(null);
  const [rappel, setRappel] = useState<string | null>(null);
  const dernier = useRef(0);
  const voix = useVoixMisandro();
  const { son, dire, taire, enPresentation } = voix;

  // Arrivée en douceur, quelques secondes après l'ouverture de la page.
  useEffect(() => {
    const t = setTimeout(() => setVisible(true), DELAI_ARRIVEE);
    return () => clearTimeout(t);
  }, []);

  // Le message suit la partie de la page qui occupe le milieu de l'écran (accueil seulement).
  useEffect(() => {
    dernier.current = 0;
    setMessage(0);
    setQuestion(null);
    if (page !== 'accueil') return;
    const cibles = MESSAGES.map((m, i) => ({ el: document.querySelector(m.selecteur), i })).filter(
      (c): c is { el: Element; i: number } => c.el !== null,
    );
    if (!cibles.length) return;
    const obs = new IntersectionObserver(
      (entrees) => {
        const vue = entrees.find((e) => e.isIntersecting);
        if (!vue) return;
        const trouve = cibles.find((c) => c.el === vue.target);
        if (trouve && trouve.i !== dernier.current) {
          dernier.current = trouve.i;
          setMessage(trouve.i);
        }
      },
      { rootMargin: '-45% 0px -45% 0px' },
    );
    cibles.forEach((c) => obs.observe(c.el));
    return () => obs.disconnect();
  }, [page]);
  const texteAccueil = (page !== 'accueil' && ACCUEIL_PAGE[page]) || MESSAGES[message]!.texte;

  // Petits points « en train d'écrire » avant chaque nouveau message.
  useEffect(() => {
    setEcrit(false);
    const t = setTimeout(() => setEcrit(true), 900);
    return () => clearTimeout(t);
  }, [message, question, ouvert, page]);

  // Quand le son est activé, Misandro lit chaque nouveau message (sauf pendant la présentation).
  useEffect(() => {
    if (son && ouvert && ecrit && visible && !enPresentation)
      dire(question !== null ? FAQ[question]!.r : texteAccueil);
  }, [son, ouvert, ecrit, visible, texteAccueil, question, dire, enPresentation]);

  // Il se tait quand la carte se ferme.
  useEffect(() => {
    if (!ouvert) taire();
  }, [ouvert, taire]);

  const fermer = () => {
    setOuvert(false);
    ecrireSession(CLE_FERME, '1');
  };
  const rouvrir = () => {
    setOuvert(true);
    ecrireSession(CLE_FERME, null);
  };
  const poser = (i: number) => {
    if (enPresentation) taire();
    setQuestion(i);
  };
  const formulaireOuvert = question === INDEX_CONTACT && rappel === null;

  if (!visible) return null;

  if (!ouvert) {
    return (
      <div className="cons-reduit">
        <span className="cons-invite" aria-hidden="true">
          Une question ? Je suis {MISANDRO.prenom}
        </span>
        <button
          type="button"
          className="cons-bulle"
          onClick={rouvrir}
          aria-label={`Parler à ${MISANDRO.prenom}, ${ROLE}`}
        >
          <PortraitMisandro />
        </button>
      </div>
    );
  }

  return (
    <aside
      className={formulaireOuvert ? 'cons-carte avec-formulaire' : 'cons-carte'}
      aria-label={`${MISANDRO.prenom}, ${ROLE}`}
    >
      <SceneMisandro
        parle={voix.parle}
        geste={voix.gesteDiscours}
        sousTitre={voix.sousTitre}
        progression={voix.progression}
      >
        <div className="mis-outils">
          {voixDisponible && (
            <button
              type="button"
              className={`mis-outil${son ? ' actif' : ''}`}
              onClick={voix.basculerSon}
              aria-pressed={son}
              aria-label={son ? 'Couper la voix' : `Écouter ${MISANDRO.prenom}`}
              title={son ? 'Couper la voix' : `Écouter ${MISANDRO.prenom}`}
            >
              <IconeSon actif={son} />
            </button>
          )}
          <button type="button" className="mis-outil" onClick={fermer} aria-label="Réduire" title="Réduire">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </SceneMisandro>
      <div className="cons-entete">
        <div>
          <strong>{MISANDRO.prenom}</strong>
          <span>{ROLE}</span>
        </div>
        <button
          type="button"
          className={`cons-presenter${enPresentation ? ' actif' : ''}`}
          onClick={() => (enPresentation ? taire() : voix.presenter(DISCOURS_SITE))}
        >
          <span aria-hidden="true">{enPresentation ? '■' : '▶'}</span>
          {enPresentation ? 'Arrêter' : 'SIGP en 30 s'}
        </button>
      </div>
      <div className="cons-fil" aria-live="polite">
        {question !== null && (
          <p className="cons-visiteur" key={`q${question}`}>
            {FAQ[question]!.q}
          </p>
        )}
        <div className="cons-message">
          {ecrit ? (
            question !== null ? (
              <p key={`r${question}`}>
                {FAQ[question]!.r}
                {FAQ[question]!.lien && (
                  <a className="cons-lien" href={FAQ[question]!.lien!.href}>
                    {FAQ[question]!.lien!.texte} →
                  </a>
                )}
              </p>
            ) : (
              <p key={`${page}-${message}`}>{texteAccueil}</p>
            )
          ) : (
            <span className="cons-ecrit" aria-label="En train d’écrire">
              <i />
              <i />
              <i />
            </span>
          )}
        </div>
        {ecrit && formulaireOuvert && (
          <FormulaireContact page={page} onEnvoye={(prenom) => setRappel(prenom)} />
        )}
        {question === INDEX_CONTACT && rappel !== null && (
          <div className="cons-message cons-merci">
            <p>
              Merci{rappel ? ` ${rappel}` : ''} ! C’est bien reçu : l’équipe Burinfort vous rappelle très vite
              pour fixer votre démo.
            </p>
          </div>
        )}
      </div>
      <div className="cons-questions" role="list" aria-label="Questions fréquentes">
        {FAQ.map((f, i) =>
          i === question ? null : (
            <button key={f.q} type="button" role="listitem" onClick={() => poser(i)}>
              {f.q}
            </button>
          ),
        )}
      </div>
      {!son && voixDisponible && (
        <button type="button" className="cons-ecouter" onClick={voix.basculerSon}>
          <IconeSon actif /> Écouter {MISANDRO.prenom}
        </button>
      )}
      <div className="cons-actions">
        <button
          type="button"
          className="cons-principal"
          onClick={() => poser(INDEX_CONTACT)}
          disabled={formulaireOuvert}
        >
          Me contacter
        </button>
        <a href="#/inscription" className="cons-secondaire">
          Essai gratuit
        </a>
      </div>
      {(EDITEUR.telephone || EDITEUR.email) && (
        <p className="cons-coordonnees">
          {EDITEUR.telephone && (
            <a href={`tel:${EDITEUR.telephone.replace(/\s+/g, '')}`}>{EDITEUR.telephone}</a>
          )}
          {EDITEUR.telephone && EDITEUR.email && ' · '}
          {EDITEUR.email && <a href={`mailto:${EDITEUR.email}`}>{EDITEUR.email}</a>}
        </p>
      )}
    </aside>
  );
}
