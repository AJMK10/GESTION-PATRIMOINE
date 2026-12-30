/**
 * Présentation et téléchargement de l'Agent SIGP pour Windows sur le site vitrine (#/agent).
 * Le programme seul ne donne accès à rien : il faut un jeton d'installation créé dans l'espace
 * client (page « Agent SIGP sur les ordinateurs ») pour inscrire une machine.
 */
import { URL_APPLICATION } from './api.js';
import { EnTetePage3D } from './pages-3d.js';
import { SchemaAgent3D } from './schema-agent-3d.js';

const TELECHARGEMENTS = [
  {
    fichier: 'Installer-Agent-SIGP.exe',
    titre: 'Windows 10 et 11 — installation',
    texte:
      'Double-cliquez, collez le jeton : l’icône « Agent SIGP » s’installe sur le bureau. Pour tous les ordinateurs (Intel, AMD ou ARM).',
  },
  {
    fichier: 'sigp-agent.exe',
    titre: 'Programme seul — service informatique',
    texte:
      'En ligne de commande, pour vos scripts de déploiement (version ARM : sigp-agent-arm64.exe). L’installation ci-contre s’installe aussi sans fenêtre : /S /SERVEUR=… /JETON=….',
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
  ['Téléchargez l’installation', 'Un seul fichier, pour tous les ordinateurs Windows 10 et 11.'],
  [
    'Créez un jeton dans SIGP',
    'Page « Agent SIGP sur les ordinateurs » de votre espace : copiez le jeton d’installation.',
  ],
  [
    'Installez sur le parc',
    'Double-clic sur chaque poste et le jeton à coller, ou installation sans fenêtre par le service informatique (GPO, Intune).',
  ],
];

/** Page dédiée (#/agent). */
export function PageAgent() {
  return (
    <>
      <EnTetePage3D
        etiquette="Agent SIGP pour Windows"
        debut="Vos ordinateurs"
        accent="se signalent eux-mêmes."
        texte="Un petit programme installé sur chaque ordinateur le reconnaît par son numéro de série, même si l’étiquette a été arrachée, signale ses pannes à la maintenance et le compte pendant les inventaires."
        visuel="agent"
        actions={
          <>
            {/* Routage par ancre (#/…) : on fait défiler au lieu de changer l'adresse. */}
            <button
              type="button"
              className="v3-bouton v3-bouton-plein"
              onClick={() => document.getElementById('telecharger')?.scrollIntoView({ behavior: 'smooth' })}
            >
              Télécharger l’agent <span aria-hidden>→</span>
            </button>
            <a href="#/demo" className="v3-bouton v3-bouton-cadre">
              Voir une démonstration
            </a>
          </>
        }
      />

      <section className="section section-claire">
        <div className="conteneur">
          <div className="titre-section" data-apparition>
            <p className="surtitre">Ce que l’agent remonte</p>
            <h2>Chaque pièce de l’ordinateur, jusqu’à sa fiche dans SIGP</h2>
          </div>
          <SchemaAgent3D />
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
