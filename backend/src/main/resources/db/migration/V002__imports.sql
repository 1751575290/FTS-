CREATE TABLE fts_template (
    id varchar(100) PRIMARY KEY,
    dataset varchar(80) NOT NULL,
    version integer NOT NULL,
    manifest jsonb NOT NULL,
    manifest_hash varchar(64) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(dataset,version)
);
CREATE TABLE fts_import_batch (
    id uuid PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES fts_user(id),
    template_id varchar(100) NOT NULL REFERENCES fts_template(id),
    template_version integer NOT NULL,
    dataset varchar(80) NOT NULL,
    module varchar(40) NOT NULL,
    filename varchar(240) NOT NULL,
    source_path varchar(240) NOT NULL,
    source_sha256 varchar(64) NOT NULL,
    source_size bigint NOT NULL,
    status varchar(20) NOT NULL CHECK(status IN ('QUEUED','PARSING','VALIDATING','READY','INVALID','APPLYING','APPLIED','FAILED')),
    stage varchar(80) NOT NULL DEFAULT 'QUEUED',
    progress integer NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),
    total_rows bigint NOT NULL DEFAULT 0,
    valid_rows bigint NOT NULL DEFAULT 0,
    error_rows bigint NOT NULL DEFAULT 0,
    warning_rows bigint NOT NULL DEFAULT 0,
    company_ids jsonb NOT NULL DEFAULT '[]',
    supplied_context jsonb NOT NULL DEFAULT '{}',
    partitions jsonb NOT NULL DEFAULT '[]',
    validation_context jsonb NOT NULL DEFAULT '{}',
    expected_revision varchar(64),
    revision_of uuid REFERENCES fts_import_batch(id),
    idempotency_key varchar(120) NOT NULL,
    feedback_path varchar(240),
    failure_code varchar(80),
    failure_message text,
    created_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    applied_at timestamptz,
    UNIQUE(owner_id,idempotency_key)
);
CREATE INDEX fts_batch_owner_time ON fts_import_batch(owner_id,created_at DESC);
CREATE INDEX fts_batch_status ON fts_import_batch(status,created_at);
CREATE TABLE fts_import_row (
    id uuid PRIMARY KEY,
    batch_id uuid NOT NULL REFERENCES fts_import_batch(id),
    sheet_name varchar(100) NOT NULL,
    row_number integer NOT NULL CHECK(row_number > 0),
    raw_values jsonb NOT NULL,
    normalized_values jsonb NOT NULL,
    company_id varchar(80),
    partition_key jsonb,
    row_hash varchar(64) NOT NULL,
    has_errors boolean NOT NULL DEFAULT false,
    has_warnings boolean NOT NULL DEFAULT false,
    UNIQUE(batch_id,sheet_name,row_number)
);
CREATE INDEX fts_import_row_page ON fts_import_row(batch_id,sheet_name,row_number);
CREATE TABLE fts_import_issue (
    id uuid PRIMARY KEY,
    batch_id uuid NOT NULL REFERENCES fts_import_batch(id),
    severity varchar(10) NOT NULL CHECK(severity IN ('ERROR','WARNING')),
    code varchar(80) NOT NULL,
    sheet_name varchar(100) NOT NULL,
    row_number integer NOT NULL,
    column_number integer NOT NULL,
    field varchar(100) NOT NULL DEFAULT '',
    label varchar(200) NOT NULL DEFAULT '',
    source_value text,
    message text NOT NULL,
    suggestion text NOT NULL,
    UNIQUE(batch_id,sheet_name,row_number,column_number,code)
);
CREATE INDEX fts_issue_page ON fts_import_issue(batch_id,severity,row_number,column_number);
CREATE TABLE fts_data_partition (
    id uuid PRIMARY KEY,
    dataset varchar(80) NOT NULL,
    company_id varchar(80) NOT NULL REFERENCES fts_company(id),
    partition_key jsonb NOT NULL,
    key_hash varchar(64) NOT NULL UNIQUE,
    ledger varchar(100),
    period varchar(7),
    as_of_date date,
    fund_id varchar(100),
    reference_set_id varchar(100),
    active_version_id uuid,
    revision bigint NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fts_partition_scope ON fts_data_partition(dataset,company_id,period);
CREATE TABLE fts_partition_version (
    id uuid PRIMARY KEY,
    partition_id uuid NOT NULL REFERENCES fts_data_partition(id),
    batch_id uuid NOT NULL REFERENCES fts_import_batch(id),
    row_count bigint NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(partition_id,batch_id)
);
ALTER TABLE fts_data_partition ADD CONSTRAINT fts_partition_active_fk FOREIGN KEY(active_version_id) REFERENCES fts_partition_version(id);
CREATE TABLE fts_data_row (
    id uuid PRIMARY KEY,
    dataset varchar(80) NOT NULL,
    company_id varchar(80) NOT NULL REFERENCES fts_company(id),
    ledger varchar(100),
    period varchar(7),
    as_of_date date,
    currency varchar(40),
    original_currency varchar(40),
    account_code varchar(100),
    account_name text,
    counterparty_id varchar(100),
    counterparty_name text,
    project_id varchar(160),
    project_name text,
    department_id varchar(100),
    department_name text,
    fund_id varchar(160),
    category varchar(160),
    amount numeric,
    original_amount numeric,
    fx_rate numeric,
    unit varchar(40),
    values_json jsonb NOT NULL,
    source_values_json jsonb NOT NULL,
    batch_id uuid NOT NULL REFERENCES fts_import_batch(id),
    sheet_name varchar(100) NOT NULL,
    row_number integer NOT NULL,
    partition_version_id uuid NOT NULL REFERENCES fts_partition_version(id),
    UNIQUE(batch_id,sheet_name,row_number)
);
CREATE INDEX fts_row_version_page ON fts_data_row(partition_version_id,row_number,id);
CREATE INDEX fts_row_scope_period ON fts_data_row(dataset,company_id,period,partition_version_id);
CREATE INDEX fts_row_account ON fts_data_row(partition_version_id,account_code);
CREATE INDEX fts_row_project ON fts_data_row(partition_version_id,project_id);
CREATE INDEX fts_row_counterparty ON fts_data_row(partition_version_id,counterparty_id);
CREATE INDEX fts_row_fund ON fts_data_row(partition_version_id,fund_id);
CREATE TABLE fts_job (
    id uuid PRIMARY KEY,
    type varchar(40) NOT NULL,
    resource_id uuid NOT NULL,
    owner_id uuid NOT NULL REFERENCES fts_user(id),
    status varchar(20) NOT NULL DEFAULT 'QUEUED' CHECK(status IN ('QUEUED','RUNNING','SUCCEEDED','FAILED')),
    attempts integer NOT NULL DEFAULT 0,
    max_attempts integer NOT NULL DEFAULT 3,
    available_at timestamptz NOT NULL DEFAULT now(),
    lease_until timestamptz,
    lease_owner varchar(100),
    checkpoint jsonb NOT NULL DEFAULT '{}',
    error text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(type,resource_id)
);
CREATE INDEX fts_job_claim ON fts_job(status,available_at,lease_until);
CREATE TABLE fts_export (
    id uuid PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES fts_user(id),
    dataset varchar(80) NOT NULL,
    module varchar(40) NOT NULL,
    query jsonb NOT NULL,
    version_manifest jsonb NOT NULL,
    company_ids jsonb NOT NULL,
    status varchar(20) NOT NULL CHECK(status IN ('QUEUED','RUNNING','READY','FAILED')),
    total_rows bigint NOT NULL DEFAULT 0,
    progress integer NOT NULL DEFAULT 0,
    filename varchar(240),
    file_path varchar(240),
    error text,
    created_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz
);
CREATE INDEX fts_export_owner ON fts_export(owner_id,created_at DESC);
CREATE TRIGGER fts_source_row_immutable BEFORE UPDATE OR DELETE ON fts_import_row FOR EACH ROW EXECUTE FUNCTION fts_reject_history_change();
CREATE TRIGGER fts_fact_row_immutable BEFORE UPDATE OR DELETE ON fts_data_row FOR EACH ROW EXECUTE FUNCTION fts_reject_history_change();
CREATE TRIGGER fts_template_immutable BEFORE UPDATE OR DELETE ON fts_template FOR EACH ROW EXECUTE FUNCTION fts_reject_history_change();
