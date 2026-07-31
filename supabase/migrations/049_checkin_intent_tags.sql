-- ============================================================
--  049_checkin_intent_tags.sql
--  Radar V2 — Tags de Intenção + Duração no Check-in
--
--  SAFE TO RE-RUN: todas as operações usam IF NOT EXISTS
--  e deduplicam antes de criar constraints.
-- ============================================================


-- ────────────────────────────────────────────────────────────
-- 1. live_checkins: novas colunas
-- ────────────────────────────────────────────────────────────

ALTER TABLE live_checkins
  ADD COLUMN IF NOT EXISTS intent_tag text
    CHECK (intent_tag IN ('treino', 'drink', 'aberto', 'passagem'))
    DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS duration_h smallint
    NOT NULL DEFAULT 2
    CHECK (duration_h IN (1, 2, 4));


-- ────────────────────────────────────────────────────────────
-- 2. Deduplica live_checkins ANTES de criar UNIQUE constraint
--    Mantém apenas o check-in mais recente por user_id.
-- ────────────────────────────────────────────────────────────

DELETE FROM live_checkins
WHERE id NOT IN (
  SELECT DISTINCT ON (user_id) id
  FROM live_checkins
  ORDER BY user_id, created_at DESC
);


-- ────────────────────────────────────────────────────────────
-- 3. Unique constraint em live_checkins(user_id)
-- ────────────────────────────────────────────────────────────

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'live_checkins_user_id_key'
  ) THEN
    ALTER TABLE live_checkins ADD CONSTRAINT live_checkins_user_id_key UNIQUE (user_id);
  END IF;
END $$;


-- ────────────────────────────────────────────────────────────
-- 4. Função upsert_checkin
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION upsert_checkin(
  p_location_name text,
  p_lat           double precision,
  p_lng           double precision,
  p_intent_tag    text     DEFAULT NULL,
  p_duration_h    smallint DEFAULT 2
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id   uuid := auth.uid();
  v_expires   timestamptz;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  IF p_intent_tag IS NOT NULL AND p_intent_tag NOT IN ('treino', 'drink', 'aberto', 'passagem') THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_intent_tag');
  END IF;

  IF p_duration_h NOT IN (1, 2, 4) THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_duration');
  END IF;

  v_expires := now() + (p_duration_h || ' hours')::interval;

  INSERT INTO live_checkins (user_id, location_name, lat, lng, intent_tag, duration_h, expires_at)
  VALUES (v_user_id, p_location_name, p_lat, p_lng, p_intent_tag, p_duration_h, v_expires)
  ON CONFLICT (user_id)
  DO UPDATE SET
    location_name = EXCLUDED.location_name,
    lat           = EXCLUDED.lat,
    lng           = EXCLUDED.lng,
    intent_tag    = EXCLUDED.intent_tag,
    duration_h    = EXCLUDED.duration_h,
    expires_at    = EXCLUDED.expires_at,
    created_at    = now();

  RETURN jsonb_build_object('success', true, 'expires_at', v_expires);
END;
$$;

GRANT EXECUTE ON FUNCTION upsert_checkin(text, double precision, double precision, text, smallint)
  TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 5. PostgREST: reload schema
-- ────────────────────────────────────────────────────────────

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 049_checkin_intent_tags.sql
-- ============================================================
