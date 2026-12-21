CREATE TABLE fts_user (
    id uuid PRIMARY KEY,
    username varchar(80) NOT NULL UNIQUE,
    display_name varchar(160) NOT NULL,
    password_hash varchar(255) NOT NULL,
    enabled boolean NOT NULL DEFAULT true,
    auth_version bigint NOT NULL DEFAULT 1,
    failed_login_attempts integer NOT NULL DEFAULT 0,
    locked_until timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE fts_company (
    id varchar(80) PRIMARY KEY,
    name varchar(200) NOT NULL,
    active boolean NOT NULL DEFAULT true,
    current_version integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE fts_user_role (
    user_id uuid NOT NULL REFERENCES fts_user(id),
    role varchar(30) NOT NULL CHECK (role IN ('ADMIN','MAINTAINER','REVIEWER','VIEWER')),
    PRIMARY KEY (user_id, role)
);
CREATE TABLE fts_user_company (
    user_id uuid NOT NULL REFERENCES fts_user(id),
    company_id varchar(80) NOT NULL REFERENCES fts_company(id),
    PRIMARY KEY (user_id, company_id)
);
CREATE TABLE fts_user_module (
    user_id uuid NOT NULL REFERENCES fts_user(id),
    module varchar(40) NOT NULL,
    PRIMARY KEY (user_id, module)
);
CREATE TABLE fts_audit_event (
    id uuid PRIMARY KEY,
    actor_id uuid REFERENCES fts_user(id),
    action varchar(80) NOT NULL,
    module varchar(40) NOT NULL,
    company_id varchar(80) REFERENCES fts_company(id),
    target_type varchar(80),
    target_id varchar(160),
    details jsonb NOT NULL DEFAULT '{}',
    occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fts_audit_scope_time ON fts_audit_event(company_id,module,occurred_at DESC);
CREATE TABLE fts_master_record (
    id uuid PRIMARY KEY,
    type varchar(40) NOT NULL,
    record_id varchar(80) NOT NULL,
    company_id varchar(80) NOT NULL REFERENCES fts_company(id),
    version integer NOT NULL CHECK (version > 0),
    name varchar(200) NOT NULL,
    data jsonb NOT NULL DEFAULT '{}',
    reason text NOT NULL,
    effective_from timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES fts_user(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (type,company_id,record_id,version)
);
CREATE INDEX fts_master_scope_version ON fts_master_record(type,company_id,record_id,version DESC);
CREATE TABLE fts_rule_version (
    id uuid PRIMARY KEY,
    company_id varchar(80) NOT NULL REFERENCES fts_company(id),
    rule_key varchar(80) NOT NULL,
    version integer NOT NULL CHECK (version > 0),
    status varchar(20) NOT NULL CHECK (status IN ('PENDING','ACTIVE','DISABLED')),
    configuration jsonb NOT NULL,
    reason text NOT NULL,
    created_by uuid NOT NULL REFERENCES fts_user(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id,rule_key,version)
);
CREATE TABLE fts_saved_view (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES fts_user(id),
    name varchar(160) NOT NULL,
    module varchar(40) NOT NULL,
    configuration jsonb NOT NULL,
    version integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE fts_month_release (
    id uuid PRIMARY KEY,
    company_id varchar(80) NOT NULL REFERENCES fts_company(id),
    period varchar(7) NOT NULL CHECK (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    note text NOT NULL DEFAULT '',
    manifest jsonb NOT NULL,
    rule_versions jsonb NOT NULL DEFAULT '{}',
    published_by uuid NOT NULL REFERENCES fts_user(id),
    published_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fts_release_scope ON fts_month_release(company_id,period,published_at DESC);
CREATE TABLE fts_month_state (
    company_id varchar(80) NOT NULL REFERENCES fts_company(id),
    period varchar(7) NOT NULL CHECK (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    status varchar(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','LOCKED')),
    revision bigint NOT NULL DEFAULT 0,
    latest_release_id uuid REFERENCES fts_month_release(id),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(company_id,period)
);
CREATE FUNCTION fts_reject_history_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'FTS history rows are immutable' USING ERRCODE = '55000'; END;
$$;
CREATE TRIGGER fts_master_immutable BEFORE UPDATE OR DELETE ON fts_master_record FOR EACH ROW EXECUTE FUNCTION fts_reject_history_change();
CREATE TRIGGER fts_rule_immutable BEFORE UPDATE OR DELETE ON fts_rule_version FOR EACH ROW EXECUTE FUNCTION fts_reject_history_change();
CREATE TRIGGER fts_audit_immutable BEFORE UPDATE OR DELETE ON fts_audit_event FOR EACH ROW EXECUTE FUNCTION fts_reject_history_change();
CREATE TRIGGER fts_release_immutable BEFORE UPDATE OR DELETE ON fts_month_release FOR EACH ROW EXECUTE FUNCTION fts_reject_history_change();
