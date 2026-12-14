# Job de migration Flyway pour Render (lancé une fois après la création de la base, et avant
# chaque mise en production comportant une nouvelle migration). Reprend infra/docker-compose.yml.
FROM flyway/flyway:11

COPY db/migrations /flyway/sql

ENTRYPOINT ["flyway"]
CMD ["-locations=filesystem:/flyway/sql", "-connectRetries=20", "migrate"]
