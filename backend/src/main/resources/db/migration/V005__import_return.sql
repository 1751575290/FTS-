ALTER TABLE fts_import_batch DROP CONSTRAINT fts_import_batch_status_check;
ALTER TABLE fts_import_batch ADD CONSTRAINT fts_import_batch_status_check
    CHECK (status IN ('QUEUED','PARSING','VALIDATING','READY','INVALID','APPLYING','APPLIED','FAILED','RETURNED'));
ALTER TABLE fts_import_batch ADD COLUMN return_reason varchar(1000);
ALTER TABLE fts_import_batch ADD COLUMN returned_at timestamptz;
ALTER TABLE fts_import_batch ADD COLUMN returned_by uuid REFERENCES fts_user(id);
ALTER TABLE fts_import_batch ADD CONSTRAINT fts_import_return_evidence
    CHECK (status <> 'RETURNED' OR (return_reason IS NOT NULL AND length(trim(return_reason)) > 0 AND returned_at IS NOT NULL AND returned_by IS NOT NULL));
