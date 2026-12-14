# Image Keycloak de production pour Render : importe le realm SIGP et le thème de connexion
# Burinfort SA. Contrairement à infra/docker-compose.yml (start-dev), démarre en mode `start`
# (production) avec une vraie base PostgreSQL — voir render.yaml.
FROM quay.io/keycloak/keycloak:26.3

COPY infra/keycloak/realm-sigp.json /opt/keycloak/data/import/realm-sigp.json
COPY infra/keycloak/themes/sigp /opt/keycloak/themes/sigp

# --cache=local : une seule instance, pas de cluster (ispn/JGroups par défaut échoue en boucle
# sur Render et peut empêcher la création du compte admin temporaire au démarrage). Figé au build
# car `start --optimized` (voir CMD) ignore les options de build passées seulement en variable
# d'environnement au démarrage.
RUN /opt/keycloak/bin/kc.sh build --db=postgres --cache=local

ENTRYPOINT ["/opt/keycloak/bin/kc.sh"]
CMD ["start", "--optimized", "--import-realm", "--http-enabled=true", "--proxy-headers=xforwarded", "--hostname-strict=false"]
