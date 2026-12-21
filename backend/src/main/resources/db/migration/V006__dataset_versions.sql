CREATE TABLE fts_dataset_version (
    id uuid PRIMARY KEY,
    dataset varchar(80) NOT NULL,
    module varchar(50) NOT NULL,
    version_number bigint NOT NULL CHECK(version_number > 0),
    operation varchar(20) NOT NULL CHECK(operation IN ('IMPORT','RESTORE')),
    batch_id uuid REFERENCES fts_import_batch(id),
    source_version_id uuid REFERENCES fts_dataset_version(id),
    published_by uuid NOT NULL REFERENCES fts_user(id),
    published_by_name text NOT NULL,
    published_at timestamptz NOT NULL DEFAULT now(),
    reason text,
    filename text,
    UNIQUE(dataset,version_number)
);
CREATE TABLE fts_dataset_version_part (
    record_id uuid NOT NULL REFERENCES fts_dataset_version(id),
    partition_id uuid NOT NULL REFERENCES fts_data_partition(id),
    version_id uuid NOT NULL REFERENCES fts_partition_version(id),
    PRIMARY KEY(record_id,partition_id)
);
CREATE INDEX fts_dataset_version_part_partition ON fts_dataset_version_part(partition_id);
ALTER TABLE fts_data_partition ADD COLUMN active_record_id uuid REFERENCES fts_dataset_version(id);
CREATE TABLE fts_dataset_version_deletion (
    record_id uuid PRIMARY KEY REFERENCES fts_dataset_version(id),
    deleted_by uuid NOT NULL REFERENCES fts_user(id),
    deleted_by_name text NOT NULL,
    deleted_at timestamptz NOT NULL DEFAULT now(),
    reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 2000)
);

INSERT INTO fts_dataset_version(id,dataset,module,version_number,operation,batch_id,published_by,published_by_name,published_at,filename)
SELECT b.id,b.dataset,b.module,row_number() OVER(PARTITION BY b.dataset ORDER BY COALESCE(b.applied_at,b.created_at),b.id),
       'IMPORT',b.id,u.id,u.display_name,COALESCE(b.applied_at,b.created_at),b.filename
FROM fts_import_batch b
LEFT JOIN LATERAL (SELECT actor_id FROM fts_audit_event WHERE action='IMPORT_APPLIED' AND target_id=b.id::text ORDER BY occurred_at LIMIT 1) a ON true
JOIN fts_user u ON u.id=COALESCE(a.actor_id,b.owner_id)
WHERE b.status='APPLIED' AND EXISTS(SELECT 1 FROM fts_partition_version v WHERE v.batch_id=b.id);
INSERT INTO fts_dataset_version_part(record_id,partition_id,version_id)
SELECT r.id,v.partition_id,v.id FROM fts_dataset_version r JOIN fts_partition_version v ON v.batch_id=r.batch_id;
UPDATE fts_data_partition p SET active_record_id=m.record_id
FROM fts_dataset_version_part m WHERE m.partition_id=p.id AND m.version_id=p.active_version_id;

CREATE TRIGGER fts_dataset_version_immutable BEFORE UPDATE OR DELETE ON fts_dataset_version FOR EACH ROW EXECUTE FUNCTION fts_reject_history_change();
CREATE TRIGGER fts_dataset_version_part_immutable BEFORE UPDATE OR DELETE ON fts_dataset_version_part FOR EACH ROW EXECUTE FUNCTION fts_reject_history_change();
CREATE TRIGGER fts_dataset_version_deletion_immutable BEFORE UPDATE OR DELETE ON fts_dataset_version_deletion FOR EACH ROW EXECUTE FUNCTION fts_reject_history_change();
