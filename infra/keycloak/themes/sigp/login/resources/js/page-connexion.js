// Page de connexion SIGP : images défilantes, liens vers le site vitrine (apps/site).
// Même convention d'URL que SAAS_URL_SITE côté API : localhost:5174 en développement,
// https://sigp-site.onrender.com en production.
(function () {
  var script = document.currentScript.src;
  var local = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  var urlSite = local ? 'http://localhost:5174' : 'https://sigp-site.onrender.com';

  function lien(texte, chemin) {
    var a = document.createElement('a');
    a.href = urlSite + chemin;
    a.textContent = texte;
    return a;
  }

  // Google et Microsoft restent visibles même avant leur mise en service : sans ses clés, un bouton
  // porte la mention « Bientôt » et ne mène nulle part. Keycloak n'affiche que ceux qui sont réglés.
  function montrerFournisseurs(formulaire) {
    var pied = document.querySelector('.pf-v5-c-login__main-body .pf-v5-c-login__main-footer');
    // Pendant la liaison d'un compte, ou quand l'identifiant est déjà connu, rien à proposer.
    if (!pied || !formulaire.querySelector('#username')) return;
    if (window.location.pathname.indexOf('first-broker-login') !== -1) return;
    var liste = document.querySelector('#kc-social-providers ul');
    if (!liste) {
      var titre = document.createElement('div');
      titre.className = 'pf-v5-c-login__main-footer-band';
      var texte = document.createElement('span');
      texte.textContent = 'Ou se connecter avec';
      titre.appendChild(texte);
      var bloc = document.createElement('div');
      bloc.id = 'kc-social-providers';
      liste = document.createElement('ul');
      bloc.appendChild(liste);
      pied.prepend(titre, bloc);
    }
    ['Google', 'Microsoft'].forEach(function (nom, rang) {
      var id = 'social-' + nom.toLowerCase();
      if (document.getElementById(id)) return;
      var bouton = document.createElement('button');
      bouton.type = 'button';
      bouton.id = id;
      bouton.disabled = true;
      var mention = document.createElement('small');
      mention.textContent = 'Bientôt';
      bouton.append(nom, ' ', mention);
      var element = document.createElement('li');
      element.appendChild(bouton);
      liste.insertBefore(element, rang === 0 ? liste.firstChild : null);
    });
  }

  function inserer() {
    var entete = document.getElementById('kc-header-wrapper');
    if (entete && entete.parentNode) {
      var retour = lien('← Retour au site', '');
      retour.id = 'sigp-retour-site';
      entete.parentNode.insertBefore(retour, entete);
    }

    // L'inscription se fait sur le site : elle crée l'espace client en même temps que le compte.
    // Celle de Keycloak ne créerait qu'un compte de connexion, sans espace SIGP.
    var ancien = document.getElementById('kc-registration');
    if (ancien) ancien.remove();
    var formulaire = document.getElementById('kc-form-login');
    if (formulaire) {
      montrerFournisseurs(formulaire);
      var inscription = document.createElement('p');
      inscription.id = 'sigp-inscription';
      inscription.appendChild(document.createTextNode('Pas encore de compte ? '));
      inscription.appendChild(lien('Créer mon espace', '/#/inscription'));
      formulaire.parentNode.insertBefore(inscription, formulaire.nextSibling);
    }

    var page = document.querySelector('.pf-v5-c-login');
    var colonne = document.querySelector('.pf-v5-c-login__container');
    if (!page || !colonne) return;
    var pied = document.createElement('footer');
    pied.id = 'sigp-pied';
    var logo = document.createElement('img');
    logo.src = new URL('../img/burinfort-sa.png', script).href;
    logo.alt = 'Une solution Burinfort SA';
    pied.append(logo, lien('Conditions', '/#/cgu'), lien('Confidentialité', '/#/confidentialite'));
    colonne.appendChild(pied);

    var zone = document.createElement('aside');
    zone.className = 'sigp-defile';
    zone.setAttribute('aria-label', 'Ce que fait SIGP');
    page.appendChild(zone);
    // Sans les images, la connexion doit rester possible.
    import(new URL('defile.js', script).href)
      .then(function (m) {
        m.monterDefile(zone, new URL('../img/defile', script).href, logo.src);
      })
      .catch(function () {});
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', inserer);
  } else {
    inserer();
  }
})();
