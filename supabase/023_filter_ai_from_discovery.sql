-- ============================================================
--  023_filter_ai_from_discovery.sql
--  Filtra personas de IA da discovery normal
-- ============================================================
--  Problema: Luana, Maya e Valentina (is_ai_persona = true)
--  apareceriam na Pista como perfis reais.
--
--  Solução: adicionar "AND u.is_ai_persona = false" no WHERE
--  de get_discovery_profiles e get_vip_profiles.
--
--  As IAs aparecem separadamente via get_ai_personas_for_feed().
-- ============================================================


-- ────────────────────────────────────────────────────────────
-- 1. get_discovery_profiles — adiciona filtro is_ai_persona
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION get_discovery_profiles(
  p_limit        integer  DEFAULT 20,
  p_lat          numeric  DEFAULT NULL,
  p_lng          numeric  DEFAULT NULL,
  p_max_km       numeric  DEFAULT 100,
  p_availability text     DEFAULT NULL
)
RETURNS SETOF jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id       uuid := auth.uid();
  v_my_gender     text;
  v_my_preference text;
BEGIN
  SELECT gender::text, preference::text
    INTO v_my_gender, v_my_preference
    FROM users WHERE id = v_user_id;

  RETURN QUERY
  WITH candidates AS (
    SELECT
      u.*,
      CASE
        WHEN p_lat IS NULL OR u.default_lat IS NULL THEN NULL
        ELSE ROUND((
          6371 * acos(
            LEAST(1.0,
              cos(radians(p_lat)) * cos(radians(u.default_lat))
              * cos(radians(u.default_lng) - radians(p_lng))
              + sin(radians(p_lat)) * sin(radians(u.default_lat))
            )
          )
        )::numeric, 1)
      END AS distance_km
    FROM users u
    WHERE u.id               <> v_user_id
      AND u.is_verified       = true
      AND u.is_shadowbanned   = false
      AND u.is_ai_persona     = false          -- ◀ NOVO: exclui IAs
      AND (v_my_preference = 'other' OR u.gender::text = v_my_preference)
      AND (u.preference::text = 'other' OR u.preference::text = v_my_gender)
      AND NOT EXISTS (SELECT 1 FROM user_likes  WHERE liker_id  = v_user_id AND liked_id  = u.id)
      AND NOT EXISTS (SELECT 1 FROM user_passes WHERE passer_id = v_user_id AND passed_id = u.id)
      AND (p_availability IS NULL OR u.availability_status = p_availability)
  )
  SELECT jsonb_build_object(
    'id',                c.id,
    'name',              c.name,
    'bio',               c.bio,
    'birthday',          c.birthday,
    'city',              c.city,
    'neighborhood',      c.neighborhood,
    'job_title',         c.job_title,
    'height_cm',         c.height_cm,
    'education',         c.education,
    'looking_for',       c.looking_for,
    'aura_score',        c.aura_score,
    'is_top_rated',      c.is_top_rated,
    'interests',         c.interests,
    'prompt1_question',  c.prompt1_question,
    'prompt1_answer',    c.prompt1_answer,
    'prompt2_question',  c.prompt2_question,
    'prompt2_answer',    c.prompt2_answer,
    'availability_status', CASE
        WHEN c.availability_expires_at IS NOT NULL
             AND c.availability_expires_at < now() THEN NULL
        ELSE c.availability_status
      END,
    'distance_km',       c.distance_km
  )
  FROM candidates c
  WHERE (
    p_lat IS NULL
    OR c.default_lat IS NULL
    OR c.distance_km <= p_max_km
  )
  ORDER BY
    c.is_top_rated DESC,
    (c.availability_status = 'bora_hoje') DESC,
    c.aura_score DESC,
    c.created_at DESC
  LIMIT p_limit;
END;
$$;

GRANT EXECUTE ON FUNCTION get_discovery_profiles(integer, numeric, numeric, numeric, text) TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 2. get_vip_profiles — adiciona filtro is_ai_persona
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION get_vip_profiles(p_limit integer DEFAULT 10)
RETURNS SETOF jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  RETURN QUERY
  SELECT jsonb_build_object(
    'id',           u.id,
    'name',         u.name,
    'aura_score',   u.aura_score,
    'city',         u.city,
    'is_top_rated', u.is_top_rated
  )
  FROM users u
  WHERE u.id               <> v_user_id
    AND u.is_verified       = true
    AND u.is_shadowbanned   = false
    AND u.is_ai_persona     = false             -- ◀ NOVO: exclui IAs
    AND u.profile_completion >= 50
    AND NOT EXISTS (SELECT 1 FROM user_likes  WHERE liker_id  = v_user_id AND liked_id  = u.id)
    AND NOT EXISTS (SELECT 1 FROM user_passes WHERE passer_id = v_user_id AND passed_id = u.id)
  ORDER BY u.is_top_rated DESC, u.aura_score DESC, u.profile_completion DESC
  LIMIT p_limit;
END;
$$;

GRANT EXECUTE ON FUNCTION get_vip_profiles(integer) TO authenticated;


NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 023_filter_ai_from_discovery.sql
-- ============================================================
-- Única alteração: +1 linha no WHERE de cada função.
-- IAs aparecem via get_ai_personas_for_feed() (022).
-- ============================================================
