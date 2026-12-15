# Image Keycloak de production pour Render : importe le realm SIGP et le thème de connexion
# Burinfort SA. Contrairement à infra/docker-compose.yml (start-dev), démarre en mode `start`
# (production) avec une vraie base PostgreSQL — voir render.yaml.
FROM quay.io/keycloak/keycloak:26.3

COPY infra/keycloak/realm-sigp.json /opt/keycloak/data/import/realm-sigp.json
COPY infra/keycloak/themes/sigp /opt/keycloak/themes/sigp

RUN /opt/keycloak/bin/kc.sh build --db=postgres

# Le compte admin (sigp-admin) a été recréé une fois via `bootstrap-admin` (nécessaire après sa
# perte initiale) et fonctionne depuis. On ne rejoue plus cette commande à chaque démarrage : elle
# reboote tout le serveur (Hibernate, Infinispan…) juste pour vérifier un compte qui existe déjà,
# doublant la durée de chaque démarrage (~150 s de plus) — coûteux sur le plan gratuit de Render,
# qui met le service en veille après inactivité et doit donc rebooter fréquemment. En cas de perte
# future du compte admin, relancer `kc.sh bootstrap-admin user --username:env ... --password:env
# ... --no-prompt --optimized` ponctuellement (ex. via un override de commande sur Render).
ENTRYPOINT []
CMD ["/opt/keycloak/bin/kc.sh", "start", "--optimized", "--import-realm", "--http-enabled=true", "--proxy-headers=xforwarded", "--hostname-strict=false"]
