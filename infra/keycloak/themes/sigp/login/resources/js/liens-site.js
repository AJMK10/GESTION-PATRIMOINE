// Thème de connexion SIGP — ajoute les liens « Retour au site » et « Créer mon espace »,
// vers le site vitrine (apps/site). Même convention d'URL que SAAS_URL_SITE côté API :
// localhost:5174 en développement, https://sigp-site.onrender.com en production.
(function () {
  function inserer() {
    var local = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    var urlSite = local ? 'http://localhost:5174' : 'https://sigp-site.onrender.com';

    var lien = document.createElement('a');
    lien.id = 'sigp-retour-site';
    lien.href = urlSite;
    lien.textContent = '← Retour au site';

    var entete = document.getElementById('kc-header-wrapper');
    if (entete && entete.parentNode) {
      entete.parentNode.insertBefore(lien, entete);
    }

    // L'inscription se fait sur le site : elle crée l'espace client en même temps que le compte.
    // Celle de Keycloak ne créerait qu'un compte de connexion, sans espace SIGP.
    var ancien = document.getElementById('kc-registration');
    if (ancien) ancien.remove();
    var formulaire = document.getElementById('kc-form-login');
    if (formulaire) {
      var inscription = document.createElement('p');
      inscription.id = 'sigp-inscription';
      inscription.appendChild(document.createTextNode('Pas encore de compte ? '));
      var creer = document.createElement('a');
      creer.href = urlSite + '/#/inscription';
      creer.textContent = 'Créer mon espace';
      inscription.appendChild(creer);
      formulaire.parentNode.insertBefore(inscription, formulaire.nextSibling);
    }
  }

  // Le script est chargé avant que #kc-header-wrapper n'existe dans le document.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', inserer);
  } else {
    inserer();
  }
})();
