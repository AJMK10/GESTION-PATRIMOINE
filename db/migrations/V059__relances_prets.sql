-- Matrice de conformité, EF-MVT-03 : prêts temporaires avec relances automatiques.
-- Le prêt (date de retour prévue) existe déjà (exploitation.pret_bien, V032) ; il manquait la
-- relance : rappel avant échéance, puis relance quotidienne tant que le bien n'est pas rendu.
-- Idempotence par (pret_id, type, échéance du jour), même principe que saas.relance (V046).

CREATE TABLE exploitation.pret_relance (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id   uuid NOT NULL REFERENCES referentiel.entite (id),
    pret_id     uuid NOT NULL REFERENCES exploitation.pret_bien (id),
    type        text NOT NULL CHECK (type IN ('AVANT_ECHEANCE', 'RETARD')),
    echeance    date NOT NULL,
    cree_le     timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ux_pret_relance UNIQUE (pret_id, type, echeance)
);

-- Prêts en cours à relancer aujourd'hui : rappel 3 jours avant la date de retour prévue,
-- puis relance quotidienne tant que le prêt est en retard et non encore rendu.
-- Délai de rappel fixe (3 jours) : aucun écran de paramétrage par entité n'existe encore (cf. V057/V058).
CREATE OR REPLACE FUNCTION exploitation.relances_prets_dues()
RETURNS TABLE (
    pret_id uuid, entite_id uuid, bien_id uuid, code_bien text, libelle_bien text,
    emprunteur text, date_retour_prevue date, type text, jours_retard integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    WITH candidats AS (
        SELECT p.id AS pret_id, p.entite_id, p.bien_id, b.code_bien, b.libelle AS libelle_bien,
               coalesce(p.emprunteur_libelle, 'Emprunteur non renseigné') AS emprunteur,
               p.date_retour_prevue,
               CASE WHEN p.date_retour_prevue < current_date THEN 'RETARD' ELSE 'AVANT_ECHEANCE' END AS type,
               greatest(current_date - p.date_retour_prevue, 0) AS jours_retard
        FROM exploitation.pret_bien p
        JOIN patrimoine.bien b ON b.id = p.bien_id
        WHERE p.statut = 'EN_COURS'
          AND (p.date_retour_prevue = current_date + 3 OR p.date_retour_prevue < current_date)
    )
    SELECT c.* FROM candidats c
    WHERE NOT EXISTS (
        SELECT 1 FROM exploitation.pret_relance r
        WHERE r.pret_id = c.pret_id AND r.type = c.type AND r.echeance = current_date
    )
$$;

SELECT socle.transferer_propriete();
SELECT socle.appliquer_securite();
