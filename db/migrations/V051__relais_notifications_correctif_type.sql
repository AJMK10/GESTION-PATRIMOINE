-- V051 — Correctif V050 : notification.tentatives est un smallint, le résultat de
-- notification.reserver_envois déclare un integer (erreur « structure of query does not match
-- function result type » au premier appel du relais). Le téléphone du compte utilisateur prime
-- sur le téléphone professionnel de l'agent.

CREATE OR REPLACE FUNCTION notification.reserver_envois(p_limite integer)
RETURNS TABLE (
    id          uuid,
    canal       text,
    titre       text,
    message     text,
    priorite    text,
    email       text,
    telephone   text,
    prenom      text,
    tentatives  integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    RETURN QUERY
    WITH lot AS (
        SELECT n.id
        FROM notification.notification n
        WHERE n.statut = 'A_ENVOYER' AND n.canal IN ('COURRIEL', 'SMS') AND n.tentatives < 5
          AND (n.modifie_le IS NULL OR n.modifie_le < now() - interval '10 minutes')
        ORDER BY n.priorite = 'HAUTE' DESC, n.cree_le
        LIMIT p_limite
        FOR UPDATE SKIP LOCKED
    ), reserve AS (
        UPDATE notification.notification n
        SET tentatives = n.tentatives + 1, modifie_le = now()
        FROM lot WHERE n.id = lot.id
        RETURNING n.id, n.canal, n.titre, n.message, n.priorite, n.destinataire_id, n.tentatives
    )
    SELECT r.id, r.canal, r.titre, r.message, r.priorite,
           coalesce(u.email, a.email_professionnel)::text, coalesce(u.telephone, a.telephone_professionnel)::text, a.prenoms::text,
           r.tentatives::integer
    FROM reserve r
    JOIN identite.utilisateur u ON u.id = r.destinataire_id
    JOIN referentiel.agent a ON a.id = u.agent_id;
END;
$$;

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
