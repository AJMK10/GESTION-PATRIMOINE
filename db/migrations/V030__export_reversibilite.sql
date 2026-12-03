-- US-103 — Export de réversibilité (ENF-EXP-04)
CREATE TABLE reporting.export_reversibilite (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entite_id           uuid NOT NULL REFERENCES referentiel.entite (id),
    entite_ids          uuid[] NOT NULL,
    format              text NOT NULL CHECK (format IN ('CSV_ZIP', 'JSON_ZIP')),
    inclure_documents   boolean NOT NULL DEFAULT false,
    statut              text NOT NULL DEFAULT 'EN_ATTENTE_APPROBATION'
                        CHECK (statut IN ('EN_ATTENTE_APPROBATION', 'APPROUVE', 'EN_COURS', 'TERMINE', 'REJETE', 'ECHEC')),
    demandeur_id        uuid NOT NULL REFERENCES identite.utilisateur (id),
    approbateur_id      uuid REFERENCES identite.utilisateur (id),
    approuve_le         timestamptz,
    motif_rejet         text,
    tache_asynchrone_id uuid REFERENCES socle.tache_asynchrone (id),
    document_id         uuid REFERENCES document.document (id),
    cree_le             timestamptz NOT NULL DEFAULT now(),
    cree_par            uuid NOT NULL,
    modifie_le          timestamptz,
    modifie_par         uuid,
    version             integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_export_rev_sod CHECK (approbateur_id IS NULL OR approbateur_id <> demandeur_id)
);

CREATE INDEX ix_export_reversibilite_entite ON reporting.export_reversibilite (entite_id, cree_le DESC);

COMMENT ON TABLE reporting.export_reversibilite IS 'Demande d''export intégral de réversibilité (US-103) : approbation SoD puis génération asynchrone.';

ALTER TABLE reporting.export_reversibilite ENABLE ROW LEVEL SECURITY;
CREATE POLICY rls_entite ON reporting.export_reversibilite
    TO sigp_app
    USING (entite_id = ANY ((string_to_array(current_setting('sigp.entites'::text, true), ','::text))::uuid[]))
    WITH CHECK (entite_id = ANY ((string_to_array(current_setting('sigp.entites'::text, true), ','::text))::uuid[]));

GRANT SELECT, INSERT, UPDATE ON reporting.export_reversibilite TO sigp_app;
