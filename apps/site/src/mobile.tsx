/**
 * Présentation de l'application mobile d'inventaire sur le site vitrine.
 * L'application elle-même est réservée aux clients (essai ou abonnement) : le site la présente
 * et renvoie vers l'inscription ; le lien d'installation est dans l'espace client et l'e-mail de bienvenue.
 */

const ATOUTS_MOBILE: Array<[string, string]> = [
  ['Scan par la caméra', 'QR codes et codes-barres de vos étiquettes, sans lecteur dédié.'],
  [
    'Hors connexion',
    'Comptez dans les sous-sols, entrepôts ou sites isolés ; tout part au retour du réseau.',
  ],
  ['Constats complets', 'Présent, déplacé, état du bien, observations, biens trouvés hors fichier.'],
  ['Synchronisation sûre', 'Envois par lots, sans doublon, même si le réseau coupe en plein envoi.'],
];

const ETAPES_ACCES: Array<[string, string]> = [
  [
    'Créez votre espace',
    'Essai gratuit de 14 jours, toutes fonctions incluses — application mobile comprise.',
  ],
  ['Scannez le QR code', 'Dans votre espace (menu « Application mobile ») ou depuis l’e-mail de bienvenue.'],
  [
    'Installez en un geste',
    '« Installer l’application » sur Android, « Sur l’écran d’accueil » sur iPhone. Aucun store.',
  ],
];

/** Maquette stylisée d'un téléphone (illustration, aucune donnée réelle). */
function Telephone() {
  return (
    <div className="telephone" aria-hidden>
      <div className="telephone-ecran">
        <div className="telephone-entete">
          <small>SIGP Inventaire</small>
          <b>Scanner</b>
          <span className="telephone-pilule">Hors ligne</span>
        </div>
        <div className="telephone-viseur">
          <div className="telephone-qr" />
          <span className="telephone-ligne" />
        </div>
        <div className="telephone-constat">
          <span className="pastille p0" /> Bien conforme — enregistré
        </div>
        <div className="telephone-compteur">
          <b>38 / 42</b>
          <small>biens comptés · 4 à synchroniser</small>
        </div>
      </div>
    </div>
  );
}

/** Section de la page d'accueil. */
export function SectionMobile() {
  return (
    <section className="section">
      <div className="conteneur grille-mobile" data-apparition>
        <Telephone />
        <div>
          <p className="surtitre">Application mobile</p>
          <h2>L’inventaire se fait sur le terrain, téléphone en main</h2>
          <p className="chapo">
            Vos agents scannent les étiquettes avec l’appareil photo de leur smartphone, même sans réseau. Les
            écarts remontent automatiquement dans SIGP.
          </p>
          <ul className="liste-coches">
            {ATOUTS_MOBILE.map(([titre, texte]) => (
              <li key={titre}>
                <strong>{titre}</strong> — {texte}
              </li>
            ))}
          </ul>
          <p className="actions">
            <a href="#/mobile" className="bouton bouton-secondaire">
              Découvrir l’application
            </a>
            <a href="#/inscription" className="bouton bouton-primaire">
              L’essayer gratuitement
            </a>
          </p>
        </div>
      </div>
    </section>
  );
}

/** Page dédiée (#/mobile). */
export function PageMobile() {
  return (
    <>
      <section className="section entete-page">
        <div className="conteneur grille-mobile">
          <div>
            <p className="surtitre">Application mobile d’inventaire</p>
            <h1>Inventoriez vos biens en scannant, même hors connexion</h1>
            <p className="chapo">
              Incluse dans toutes les offres SIGP, essai gratuit compris. Elle s’installe sur Android et
              iPhone en quelques secondes, sans passer par un store, et se met à jour toute seule.
            </p>
            <p className="actions">
              <a href="#/inscription" className="bouton bouton-primaire">
                Démarrer l’essai gratuit
              </a>
              <a href="#/demo" className="bouton bouton-secondaire">
                Voir une démonstration
              </a>
            </p>
          </div>
          <Telephone />
        </div>
      </section>

      <section className="section">
        <div className="conteneur">
          <div className="titre-section" data-apparition>
            <p className="surtitre">Fonctionnalités</p>
            <h2>Pensée pour les agents de terrain</h2>
          </div>
          <div className="grille-2">
            {ATOUTS_MOBILE.map(([titre, texte]) => (
              <article key={titre} className="carte-atout" data-apparition>
                <h3>{titre}</h3>
                <p>{texte}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section section-claire">
        <div className="conteneur">
          <div className="titre-section" data-apparition>
            <p className="surtitre">Accès</p>
            <h2>Réservée à vos équipes, prête en 3 étapes</h2>
            <p>
              L’application est accessible aux clients SIGP, pendant l’essai gratuit comme après l’abonnement.
              Chaque agent se connecte avec son propre compte, créé par l’administrateur de votre espace.
            </p>
          </div>
          <ol className="etapes" data-apparition>
            {ETAPES_ACCES.map(([titre, texte], i) => (
              <li key={titre}>
                <span className="numero">{i + 1}</span>
                <h3>{titre}</h3>
                <p>{texte}</p>
              </li>
            ))}
          </ol>
          <p className="mention centre">
            Pendant l’essai, l’application rappelle les jours restants. Après l’essai sans abonnement, elle
            reste consultable mais n’envoie plus les inventaires.
          </p>
        </div>
      </section>
    </>
  );
}
