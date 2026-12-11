-- V050 — Relais des notifications par e-mail et SMS (PIL-04, F-WKF-05).
--
-- Constat (matrice de conformité) : seules les notifications « cloche » étaient émises ; les
-- préférences e-mail étaient enregistrées sans effet et le canal SMS ignoré. Les notifications
-- COURRIEL / SMS sont désormais créées « A_ENVOYER » selon les préférences de chaque utilisateur,
-- puis envoyées par un relais applicatif qui réserve les lignes ci-dessous (toutes entités,
-- d'où SECURITY DEFINER, comme saas.relances_dues).

-- Réserve un lot de notifications à envoyer (tentative comptée à la réservation, reprise après 10 min).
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
           coalesce(u.email, a.email_professionnel)::text, a.telephone_professionnel::text, a.prenoms::text,
           r.tentatives
    FROM reserve r
    JOIN identite.utilisateur u ON u.id = r.destinataire_id
    JOIN referentiel.agent a ON a.id = u.agent_id;
END;
$$;

-- Résultat d'un envoi : ENVOYEE, ou ECHEC définitif après 5 tentatives (sinon nouvelle tentative).
CREATE OR REPLACE FUNCTION notification.marquer_envoi(p_id uuid, p_ok boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    UPDATE notification.notification
    SET statut = CASE WHEN p_ok THEN 'ENVOYEE' WHEN tentatives >= 5 THEN 'ECHEC' ELSE statut END,
        envoye_le = CASE WHEN p_ok THEN now() ELSE envoye_le END,
        modifie_le = CASE WHEN p_ok THEN now() ELSE now() - interval '5 minutes' END
    WHERE id = p_id;
END;
$$;

COMMENT ON FUNCTION notification.reserver_envois(integer) IS
    'Relais e-mail / SMS (PIL-04, V050) : réserve un lot de notifications A_ENVOYER avec les coordonnées du destinataire.';
COMMENT ON FUNCTION notification.marquer_envoi(uuid, boolean) IS
    'Relais e-mail / SMS (PIL-04, V050) : enregistre le résultat d''un envoi.';

REVOKE ALL ON FUNCTION notification.reserver_envois(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION notification.marquer_envoi(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION notification.reserver_envois(integer) TO sigp_app;
GRANT EXECUTE ON FUNCTION notification.marquer_envoi(uuid, boolean) TO sigp_app;

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
