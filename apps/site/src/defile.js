/**
 * Images défilantes des pages de connexion et d'inscription. Fichier partagé, à garder identique :
 *  - apps/site/src/defile.js (inscription, activation) ;
 *  - infra/keycloak/themes/sigp/login/resources/js/defile.js (connexion).
 * Les deux pages sont servies par deux serveurs différents : le fichier est donc copié.
 * Images : Microsoft Fluent Emoji 3D (licence MIT, voir LICENCE.txt à côté des images).
 */
const VUES = [
  {
    titre: 'Tous vos biens au même endroit',
    texte: 'Bureaux, matériel, véhicules : chaque bien a sa fiche, sa photo et son responsable.',
    images: ['immeuble', 'ordinateur', 'chaise', 'camion'],
  },
  {
    titre: 'L’inventaire avec un téléphone',
    texte: 'Scannez les étiquettes sur place, même sans réseau. SIGP trouve les manquants.',
    images: ['telephone', 'etiquette', 'valide', 'appareil-photo'],
  },
  {
    titre: 'Véhicules et entretiens suivis',
    texte: 'Carburant, réparations et dates à ne pas oublier, réunis pour chaque véhicule.',
    images: ['voiture', 'carburant', 'cle', 'maison'],
  },
  {
    titre: 'Chaque bien retrouvé sur la carte',
    texte: 'Vos sites et vos biens placés sur une carte, pour savoir où tout se trouve.',
    images: ['carte', 'epingle', 'immeuble', 'carton'],
  },
  {
    titre: 'Ce que valent vos biens',
    texte: 'Valeurs et amortissements calculés pour vous, avec des états prêts à imprimer.',
    images: ['courbe', 'barres', 'imprimante', 'valide'],
  },
];
const DUREE = 5500;

/** Remplit `zone`, pose le logo en filigrane et lance le défilement. Rend la fonction qui l'arrête. */
export function monterDefile(zone, dossierImages, logo) {
  const calme = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const creer = (balise, classe, parent) => {
    const e = document.createElement(balise);
    if (classe) e.className = classe;
    if (parent) parent.appendChild(e);
    return e;
  };
  zone.replaceChildren();
  // Logo de l'éditeur, debout dans la marge gauche de la page (décoratif).
  const filigrane = creer('img', 'sigp-filigrane', zone.closest('.sigp-page, #keycloak-bg'));
  filigrane.src = logo;
  filigrane.alt = '';
  const carte = creer('div', 'sigp-defile-carte', zone);
  const vues = VUES.map((v) => {
    const vue = creer('div', 'sigp-vue', carte);
    const scene = creer('div', 'sigp-vue-scene', vue);
    v.images.forEach((nom, i) => {
      const cadre = creer('span', `sigp-objet sigp-objet-${i}`, scene);
      const image = creer('img', '', cadre);
      image.src = `${dossierImages}/${nom}.webp`;
      image.alt = '';
      image.draggable = false;
    });
    creer('strong', '', vue).textContent = v.titre;
    creer('p', '', vue).textContent = v.texte;
    return vue;
  });

  const commandes = creer('div', 'sigp-defile-commandes', zone);
  const points = VUES.map((v, i) => {
    const point = creer('button', 'sigp-point', commandes);
    point.type = 'button';
    point.setAttribute('aria-label', v.titre);
    point.addEventListener('click', () => montrer(i));
    return point;
  });
  const pause = creer('button', 'sigp-pause', commandes);
  pause.type = 'button';

  let courante = 0;
  let arrete = calme;
  let survol = false;
  let minuterie;
  function relancer() {
    clearTimeout(minuterie);
    zone.classList.toggle('en-pause', arrete || survol);
    pause.setAttribute('aria-label', arrete ? 'Reprendre le défilement' : 'Arrêter le défilement');
    if (!arrete && !survol) minuterie = setTimeout(() => montrer((courante + 1) % vues.length), DUREE);
  }
  function montrer(i) {
    vues.forEach((v, n) => {
      v.classList.toggle('sortie', n === courante && n !== i);
      v.classList.toggle('active', n === i);
      v.setAttribute('aria-hidden', String(n !== i));
      points[n].setAttribute('aria-current', String(n === i));
    });
    courante = i;
    relancer();
  }
  pause.addEventListener('click', () => {
    arrete = !arrete;
    relancer();
  });
  carte.addEventListener('mouseenter', () => {
    survol = true;
    relancer();
  });
  carte.addEventListener('mouseleave', () => {
    survol = false;
    relancer();
  });
  montrer(0);
  return () => {
    clearTimeout(minuterie);
    filigrane.remove();
  };
}
