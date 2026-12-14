# Image Keycloak de production pour Render : importe le realm SIGP et le thème de connexion
# Burinfort SA. Contrairement à infra/docker-compose.yml (start-dev), démarre en mode `start`
# (production) avec une vraie base PostgreSQL — voir render.yaml.
FROM quay.io/keycloak/keycloak:26.3

COPY infra/keycloak/realm-sigp.json /opt/keycloak/data/import/realm-sigp.json
COPY infra/keycloak/themes/sigp /opt/keycloak/themes/sigp

RUN /opt/keycloak/bin/kc.sh build --db=postgres

# bootstrap-admin (sans effet si le compte KC_BOOTSTRAP_ADMIN_USERNAME existe déjà) puis le
# serveur : KC_BOOTSTRAP_ADMIN_* (variables d'env, voir render.yaml) ne (re)crée un admin qu'au
# tout premier démarrage du realm master ; la commande dédiée `bootstrap-admin` répare ça même si
# un admin a déjà existé, mais exige que le serveur ne tourne pas en même temps (docs Keycloak) —
# d'où l'enchaînement avant `start`, dans un seul processus (Render ne propose pas de commande de
# pré-déploiement ni de shell sur le plan gratuit). Le `;` (pas `&&`) : un échec du bootstrap ne
# doit jamais empêcher le serveur de démarrer.
ENTRYPOINT []
CMD ["/bin/sh", "-c", "/opt/keycloak/bin/kc.sh bootstrap-admin user --username:env KC_BOOTSTRAP_ADMIN_USERNAME --password:env KC_BOOTSTRAP_ADMIN_PASSWORD --no-prompt --optimized; exec /opt/keycloak/bin/kc.sh start --optimized --import-realm --http-enabled=true --proxy-headers=xforwarded --hostname-strict=false"]
