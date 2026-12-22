ALTER TABLE fts_announcement
    ADD COLUMN public_notes varchar(2000),
    ADD COLUMN internal_sent_at timestamptz,
    ADD COLUMN external_sent_at timestamptz;

-- Keep the original text for each audience when retrying a partial delivery.
CREATE FUNCTION fts_pending_notifications(text, text, text) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
    IF fts_publish_update($1, $2) THEN
        UPDATE fts_announcement SET public_notes=$3 WHERE version=$1;
    END IF;
    RETURN (SELECT jsonb_strip_nulls(jsonb_build_object(
        'INTERNAL', CASE WHEN internal_sent_at IS NULL THEN body END,
        'EXTERNAL', CASE WHEN external_sent_at IS NULL THEN public_notes END
    )) FROM fts_announcement WHERE version=$1);
END
$$;
