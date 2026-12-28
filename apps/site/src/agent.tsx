/**
 * Présentation et téléchargement de l'Agent SIGP pour Windows sur le site vitrine (#/agent).
 * Le programme seul ne donne accès à rien : il faut un jeton d'installation créé dans l'espace
 * client (page « Agent SIGP sur les ordinateurs ») pour inscrire une machine.
 */
import { URL_APPLICATION } from './api.js';

const TELECHARGEMENTS = [
  {
    fichier: 'sigp-agent.exe',
    titre: 'Windows 10 et 11 — Intel ou AMD',
    texte: 'La version pour la plupart des ordinateurs de bureau et portables.',
  },
  {
    fichier: 'sigp-agent-arm64.exe',
    titre: 'Windows 11 — processeur ARM',
    texte: 'Pour les portables récents à processeur Snapdragon (Surface, Zenbook A14…).',
  },
] as const;

const ATOUTS_AGENT: Array<[string, string]> = [
  [
    'Reconnu même sans étiquette',
    'L’agent lit le numéro de série gravé dans la machine : une étiquette arrachée ne fait plus perdre la trace du bien.',
  ],
  [
    'Les pannes remontent seules',
    'Disque défaillant ou plein, batterie usée, surchauffe, plantages, erreurs matérielles : la maintenance est prévenue et une demande d’intervention s’ouvre.',
  ],
  [
    'Compté pendant l’inventaire',
    'Un ordinateur vu en marche pendant un inventaire compte comme trouvé, avec la mention « Vu en marche par l’agent SIGP ».',
  ],
  [
    'Inventaire complet de la machine',
    'Processeur, mémoire, disques, écrans, imprimantes et logiciels installés, relevés quand vous lancez un inventaire. Une pièce retirée ou échangée est signalée.',
  ],
  [
    'Sécurité surveillée',
    'Antivirus désactivé ou pas à jour, pare-feu coupé, Windows non activé ou sans mises à jour : vous êtes prévenu.',
  ],
  [
    'Respect de la vie privée',
    'L’agent relève la machine, jamais ce qu’en fait l’utilisateur : ni fichiers, ni navigation, ni écran, ni clavier.',
  ],
];

const ETAPES_AGENT: Array<[string, string]> = [
  ['Téléchargez l’agent', 'Un seul fichier, sans rien d’autre à installer.'],
  [
    'Créez un jeton dans SIGP',
    'Page « Agent SIGP sur les ordinateurs » de votre espace : la commande d’installation vous est donnée.',
  ],
  [
    'Installez sur le parc',
    'Commande lancée en administrateur sur chaque poste, ou déployée par le service informatique (GPO, Intune).',
  ],
];

/** Illustration d'un ordinateur suivi (aucune donnée réelle). */
function Ordinateur() {
  return (
    <div className="ordinateur" aria-hidden>
      <div className="ordinateur-ecran">
        <div className="ordinateur-entete">
          <small>Agent SIGP</small>
          <b>PC-COMPTA-03</b>
        </div>
        <ul className="ordinateur-etats">
          <li>
            <span className="pastille p0" /> Disque SSD — bon
          </li>
          <li>
            <span className="pastille p0" /> Lecteur C: — 214 Go libres
          </li>
          <li className="alerte">
            <span className="pastille p1" /> Batterie usée — 38 %
          </li>
        </ul>
        <div className="ordinateur-pied">
          <b>N° de série reconnu</b>
          <small>Rattaché au bien INF-2026-000142</small>
        </div>
      </div>
      <div className="ordinateur-socle" />
    </div>
  );
}

/** Page dédiée (#/agent). */
export function PageAgent() {
  return (
    <>
      <section className="section entete-page">
        <div className="conteneur grille-mobile">
          <div>
            <p className="surtitre">Agent SIGP pour Windows</p>
            <h1>Vos ordinateurs se signalent eux-mêmes</h1>
            <p className="chapo">
              Un petit programme installé sur chaque ordinateur le reconnaît par son numéro de série, même si
              l’étiquette a été arrachée, signale ses pannes à la maintenance et le compte pendant les
              inventaires.
            </p>
            <p className="actions">
              {/* Routage par ancre (#/…) : on fait défiler au lieu de changer l'adresse. */}
              <button
                type="button"
                className="bouton bouton-primaire"
                onClick={() => document.getElementById('telecharger')?.scrollIntoView({ behavior: 'smooth' })}
              >
                Télécharger l’agent
              </button>
              <a href="#/demo" className="bouton bouton-secondaire">
                Voir une démonstration
              </a>
            </p>
          </div>
          <Ordinateur />
        </div>
      </section>

      <section className="section">
        <div className="conteneur">
          <div className="titre-section" data-apparition>
            <p className="surtitre">Ce qu’il fait</p>
            <h2>Le parc informatique suivi sans effort</h2>
          </div>
          <div className="grille-2">
            {ATOUTS_AGENT.map(([titre, texte]) => (
              <article key={titre} className="carte-atout" data-apparition>
                <h3>{titre}</h3>
                <p>{texte}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section section-claire" id="telecharger">
        <div className="conteneur">
          <div className="titre-section" data-apparition>
            <p className="surtitre">Téléchargement</p>
            <h2>Prêt en 3 étapes</h2>
            <p>
              L’agent est réservé aux clients SIGP, pendant l’essai gratuit comme après l’abonnement : sans
              jeton d’installation créé dans votre espace, il ne peut inscrire aucune machine.
            </p>
          </div>
          <div className="grille-2 telechargements-agent" data-apparition>
            {TELECHARGEMENTS.map((t) => (
              <a
                key={t.fichier}
                className="carte-atout carte-telechargement"
                href={`/telechargements/${t.fichier}`}
                download
              >
                <h3>{t.titre}</h3>
                <p>{t.texte}</p>
                <span className="bouton bouton-primaire">Télécharger {t.fichier}</span>
              </a>
            ))}
          </div>
          <ol className="etapes" data-apparition>
            {ETAPES_AGENT.map(([titre, texte], i) => (
              <li key={titre}>
                <span className="numero">{i + 1}</span>
                <h3>{titre}</h3>
                <p>{texte}</p>
              </li>
            ))}
          </ol>
          <p className="mention centre">
            Si Windows affiche « Windows a protégé votre ordinateur » au lancement, cliquez sur « Informations
            complémentaires » puis « Exécuter quand même ». Un déploiement par le service informatique
            n’affiche pas ce message. Empreintes SHA-256 des fichiers :{' '}
            <a href="/telechargements/SHA256SUMS.txt" target="_blank" rel="noreferrer">
              SHA256SUMS.txt
            </a>
            .
          </p>
          <p className="actions centre">
            <a href={URL_APPLICATION} className="bouton bouton-secondaire">
              Créer un jeton dans mon espace
            </a>
            <a href="#/inscription" className="bouton bouton-primaire">
              Démarrer l’essai gratuit
            </a>
          </p>
        </div>
      </section>
    </>
  );
}
