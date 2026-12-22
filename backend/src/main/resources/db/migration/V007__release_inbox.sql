CREATE TABLE fts_announcement (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    version varchar(100) NOT NULL UNIQUE CHECK (version ~ '^[A-Za-z0-9][A-Za-z0-9._-]*$'),
    body varchar(2000) NOT NULL CHECK (btrim(body) <> ''),
    published_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE fts_announcement_read (
    user_id uuid NOT NULL REFERENCES fts_user(id) ON DELETE CASCADE,
    announcement_id bigint NOT NULL REFERENCES fts_announcement(id),
    read_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, announcement_id)
);

CREATE FUNCTION fts_publish_update(text, text) RETURNS boolean LANGUAGE sql AS $$
    WITH published AS (
        INSERT INTO fts_announcement(version, body) VALUES ($1, $2)
        ON CONFLICT (version) DO NOTHING RETURNING id
    )
    SELECT EXISTS(SELECT FROM published);
$$;
