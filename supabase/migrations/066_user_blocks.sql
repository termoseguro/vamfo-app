-- ============================================================
--  066_user_blocks.sql
--  Bloqueio de usuário (pendência de lançamento — 2026-07-31)
--
--  A App Store (Guideline 1.2, apps com conteúdo de usuário) exige
--  TRÊS coisas: denunciar, BLOQUEAR e moderar. `submit_user_report`
--  já existia (025), mas não havia bloqueio algum no projeto.
--
--  Decisão importante: bloquear NÃO apaga o match.
--  `o_trato_logs` referencia matches com ON DELETE CASCADE — apagar
--  o match destruiria os registros do Trato, que são justamente a
--  prova jurídica que protege a vítima. Bloqueio filtra; nunca
--  destrói evidência.
--
--  SAFE TO RE-RUN.
-- ============================================================

CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);

CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON user_blocks (blocked_id);

ALTER TABLE user_blocks ENABLE ROW LEVEL SECURITY;

-- O usuário só enxerga a própria lista (quem bloqueou nunca sabe
-- que foi bloqueado — regra básica de segurança em dating apps)
DROP POLICY IF EXISTS "blocks_read_own" ON user_blocks;
CREATE POLICY "blocks_read_own"
  ON user_blocks FOR SELECT TO authenticated
  USING (blocker_id = auth.uid());

DROP POLICY IF EXISTS "blocks_no_direct_write" ON user_blocks;
CREATE POLICY "blocks_no_direct_write"
  ON user_blocks FOR ALL TO authenticated
  USING (false) WITH CHECK (false);


-- ── RPCs ─────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION block_user(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;
  IF v_uid = p_user_id THEN
    RETURN jsonb_build_object('success', false, 'error', 'cannot_block_self');
  END IF;

  INSERT INTO user_blocks (blocker_id, blocked_id)
    VALUES (v_uid, p_user_id)
    ON CONFLICT DO NOTHING;

  RETURN jsonb_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION block_user(uuid) TO authenticated;


CREATE OR REPLACE FUNCTION unblock_user(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM user_blocks
   WHERE blocker_id = auth.uid() AND blocked_id = p_user_id;
  RETURN jsonb_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION unblock_user(uuid) TO authenticated;


CREATE OR REPLACE FUNCTION get_my_blocks()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'user_id',    b.blocked_id,
      'name',       u.name,
      'created_at', b.created_at
    ) ORDER BY b.created_at DESC)
    FROM user_blocks b
    JOIN users u ON u.id = b.blocked_id
    WHERE b.blocker_id = auth.uid()
  ), '[]'::jsonb);
END;
$$;

GRANT EXECUTE ON FUNCTION get_my_blocks() TO authenticated;


-- ── Filtro de bloqueio no discovery (v5 = v4 + blocks) ───────
--  Bidirecional: se A bloqueou B, nenhum dos dois vê o outro.

CREATE OR REPLACE FUNCTION get_discovery_profiles(
  p_limit        integer DEFAULT 20,
  p_lat          numeric DEFAULT NULL,
  p_lng          numeric DEFAULT NULL,
  p_max_km       numeric DEFAULT 100,
  p_availability text    DEFAULT NULL
)
RETURNS SETOF jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id        uuid := auth.uid();
  v_my_gender      text;
  v_my_preference  text;
  v_eff_lat        numeric;
  v_eff_lng        numeric;
  v_passport_label text;
BEGIN
  SELECT gender::text, preference::text
    INTO v_my_gender, v_my_preference
    FROM users WHERE id = v_user_id;

  SELECT
    CASE WHEN passport_expires_at > now() THEN passport_lat   ELSE NULL END,
    CASE WHEN passport_expires_at > now() THEN passport_lng   ELSE NULL END,
    CASE WHEN passport_expires_at > now() THEN passport_label ELSE NULL END
    INTO v_eff_lat, v_eff_lng, v_passport_label
    FROM users WHERE id = v_user_id;

  IF v_eff_lat IS NULL THEN v_eff_lat := p_lat; END IF;
  IF v_eff_lng IS NULL THEN v_eff_lng := p_lng; END IF;

  RETURN QUERY
  WITH candidates AS (
    SELECT
      u.*,
      au.last_sign_in_at,
      (au.last_sign_in_at > now() - interval '24 hours') AS is_recently_active,
      (u.boost_expires_at IS NOT NULL AND u.boost_expires_at > now()) AS is_boosted,
      (u.created_at > now() - interval '72 hours') AS is_new_profile,
      EXISTS (
        SELECT 1 FROM profile_photos pp
        WHERE pp.user_id = u.id
          AND pp.created_at > now() - interval '24 hours'
      ) AS has_fresh_photo,
      CASE
        WHEN v_eff_lat IS NULL OR u.default_lat IS NULL THEN NULL
        ELSE ROUND((
          6371 * acos(
            LEAST(1.0,
              cos(radians(v_eff_lat)) * cos(radians(u.default_lat))
              * cos(radians(u.default_lng) - radians(v_eff_lng))
              + sin(radians(v_eff_lat)) * sin(radians(u.default_lat))
            )
          )
        )::numeric, 1)
      END AS distance_km
    FROM users u
    LEFT JOIN auth.users au ON au.id = u.id
    WHERE u.id             <> v_user_id
      AND u.is_verified     = true
      AND u.is_shadowbanned = false
      AND u.is_ai_persona   = false
      AND (v_my_preference = 'other' OR u.gender::text     = v_my_preference)
      AND (u.preference::text = 'other' OR u.preference::text = v_my_gender)
      AND NOT EXISTS (SELECT 1 FROM user_likes  WHERE liker_id  = v_user_id AND liked_id  = u.id)
      AND NOT EXISTS (SELECT 1 FROM user_passes WHERE passer_id = v_user_id AND passed_id = u.id)
      -- BLOQUEIO bidirecional (migration 066)
      AND NOT EXISTS (
        SELECT 1 FROM user_blocks b
        WHERE (b.blocker_id = v_user_id AND b.blocked_id = u.id)
           OR (b.blocker_id = u.id      AND b.blocked_id = v_user_id)
      )
      AND (p_availability IS NULL OR u.availability_status = p_availability)
  )
  SELECT jsonb_build_object(
    'id',                  c.id,
    'name',                c.name,
    'bio',                 c.bio,
    'birthday',            c.birthday,
    'city',                c.city,
    'neighborhood',        c.neighborhood,
    'job_title',           c.job_title,
    'height_cm',           c.height_cm,
    'education',           c.education,
    'looking_for',         c.looking_for,
    'aura_score',          c.aura_score,
    'is_top_rated',        c.is_top_rated,
    'is_verified',         true,
    'is_recently_active',  c.is_recently_active,
    'is_boosted',          c.is_boosted,
    'is_new_profile',      c.is_new_profile,
    'interests',           c.interests,
    'prompt1_question',    c.prompt1_question,
    'prompt1_answer',      c.prompt1_answer,
    'prompt2_question',    c.prompt2_question,
    'prompt2_answer',      c.prompt2_answer,
    'availability_status', CASE
        WHEN c.availability_expires_at IS NOT NULL
             AND c.availability_expires_at < now() THEN NULL
        ELSE c.availability_status
      END,
    'distance_km',         c.distance_km,
    'origin_label',        v_passport_label
  )
  FROM candidates c
  WHERE (
    v_eff_lat IS NULL
    OR c.default_lat IS NULL
    OR c.distance_km <= p_max_km
  )
  ORDER BY
    c.is_boosted DESC,
    c.is_new_profile DESC,
    c.is_recently_active DESC,
    c.is_top_rated DESC,
    (c.availability_status = 'bora_hoje') DESC,
    c.has_fresh_photo DESC,
    c.aura_score DESC,
    c.profile_completion DESC,
    (c.aura_score * 0.7 + random() * 0.3) DESC
  LIMIT p_limit;
END;
$$;

GRANT EXECUTE ON FUNCTION get_discovery_profiles(integer, numeric, numeric, numeric, text) TO authenticated;


-- ── Filtro de bloqueio no Radar de Cruzamento ────────────────

CREATE OR REPLACE FUNCTION get_crossed_paths(
  p_radius_m  numeric DEFAULT 250,
  p_hours     integer DEFAULT 24,
  p_limit     integer DEFAULT 50
)
RETURNS SETOF jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  RETURN QUERY
  WITH my_logs AS (
    SELECT lat, lng, logged_at
      FROM location_logs
     WHERE user_id = v_user_id
       AND logged_at > now() - (p_hours || ' hours')::interval
  ),
  crossings AS (
    SELECT
      ol.user_id                     AS other_id,
      MAX(LEAST(ml.logged_at, ol.logged_at)) AS crossed_at,
      MIN(
        6371000 * acos(
          LEAST(1.0,
            cos(radians(ml.lat)) * cos(radians(ol.lat))
            * cos(radians(ol.lng) - radians(ml.lng))
            + sin(radians(ml.lat)) * sin(radians(ol.lat))
          )
        )
      )                              AS min_distance_m
    FROM my_logs ml
    JOIN location_logs ol
      ON ol.user_id <> v_user_id
     AND ol.logged_at > now() - (p_hours || ' hours')::interval
     AND ABS(ol.lat - ml.lat) < 0.003
     AND ABS(ol.lng - ml.lng) < 0.004
     AND ABS(EXTRACT(EPOCH FROM ol.logged_at - ml.logged_at)) < 1800
    GROUP BY ol.user_id
  )
  SELECT jsonb_build_object(
    'id',              u.id,
    'name',            u.name,
    'city',            u.city,
    'neighborhood',    u.neighborhood,
    'job_title',       u.job_title,
    'aura_score',      u.aura_score,
    'is_top_rated',    u.is_top_rated,
    'is_verified',     u.is_verified,
    'crossed_at',      c.crossed_at,
    'distance_m',      ROUND(c.min_distance_m),
    'has_magnet',      (u.magnet_until IS NOT NULL AND u.magnet_until > now())
  )
  FROM crossings c
  JOIN users u ON u.id = c.other_id
  WHERE u.is_verified    = true
    AND u.is_shadowbanned = false
    AND c.min_distance_m <= p_radius_m
    -- BLOQUEIO bidirecional (migration 066)
    AND NOT EXISTS (
      SELECT 1 FROM user_blocks b
      WHERE (b.blocker_id = v_user_id AND b.blocked_id = u.id)
         OR (b.blocker_id = u.id      AND b.blocked_id = v_user_id)
    )
  ORDER BY
    (u.magnet_until IS NOT NULL AND u.magnet_until > now()) DESC,
    c.crossed_at DESC
  LIMIT p_limit;
END;
$$;

GRANT EXECUTE ON FUNCTION get_crossed_paths(numeric, integer, integer) TO authenticated;


NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 066_user_blocks.sql
-- ============================================================
