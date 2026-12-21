CREATE TABLE fts_import_reference_snapshot (
    batch_id uuid PRIMARY KEY REFERENCES fts_import_batch(id),
    payload jsonb NOT NULL,
    snapshot_hash varchar(64) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER fts_import_reference_immutable BEFORE UPDATE OR DELETE ON fts_import_reference_snapshot
    FOR EACH ROW EXECUTE FUNCTION fts_reject_history_change();
