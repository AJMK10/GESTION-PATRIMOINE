// Thème de connexion SIGP — ajoute un lien « Retour au site » au-dessus du formulaire,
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
  }

  // Le script est chargé avant que #kc-header-wrapper n'existe dans le document.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', inserer);
  } else {
    inserer();
  }
})();
