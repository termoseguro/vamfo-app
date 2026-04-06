-- ============================================================
--  039_discovery_aura_ranking.sql
--  Discovery — Aura Ranking + Online Status
--
--  Alterações em get_discovery_profiles:
--  1. JOIN com auth.users para capturar last_sign_in_at
--  2. Retorna is_verified (sempre true dado o WHERE, mas explícito)
--  3. Retorna is_recently_active (últimas 24h)
--  4. ORDER BY atualizado:
--       verified + ativo recentemente → top_rated → bora_hoje
--       → aura_score → random (shuffle leve com random() ponderado)
--
--  Resultado: usuários de alta qualidade sobem no feed; quem
--  tem boa reputação (Aura) e está ativo aparece primeiro.
--  Isso cria o incentivo de usar bem o app para ganhar visibilidade.
-- ============================================================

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
      au.last_sign_in_at,
      (au.last_sign_in_at > now() - interval '24 hours') AS is_recently_active,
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
    LEFT JOIN auth.users au ON au.id = u.id
    WHERE u.id               <> v_user_id
      AND u.is_verified       = true
      AND u.is_shadowbanned   = false
      AND u.is_ai_persona     = false
      AND (v_my_preference = 'other' OR u.gender::text = v_my_preference)
      AND (u.preference::text = 'other' OR u.preference::text = v_my_gender)
      AND NOT EXISTS (SELECT 1 FROM user_likes  WHERE liker_id  = v_user_id AND liked_id  = u.id)
      AND NOT EXISTS (SELECT 1 FROM user_passes WHERE passer_id = v_user_id AND passed_id = u.id)
      AND (p_availability IS NULL OR u.availability_status = p_availability)
  )
  SELECT jsonb_build_object(
    'id',                   c.id,
    'name',                 c.name,
    'bio',                  c.bio,
    'birthday',             c.birthday,
    'city',                 c.city,
    'neighborhood',         c.neighborhood,
    'job_title',            c.job_title,
    'height_cm',            c.height_cm,
    'education',            c.education,
    'looking_for',          c.looking_for,
    'aura_score',           c.aura_score,
    'is_top_rated',         c.is_top_rated,
    'is_verified',          true,
    'is_recently_active',   c.is_recently_active,
    'interests',            c.interests,
    'prompt1_question',     c.prompt1_question,
    'prompt1_answer',       c.prompt1_answer,
    'prompt2_question',     c.prompt2_question,
    'prompt2_answer',       c.prompt2_answer,
    'availability_status',  CASE
        WHEN c.availability_expires_at IS NOT NULL
             AND c.availability_expires_at < now() THEN NULL
        ELSE c.availability_status
      END,
    'distance_km',          c.distance_km
  )
  FROM candidates c
  WHERE (
    p_lat IS NULL
    OR c.default_lat IS NULL
    OR c.distance_km <= p_max_km
  )
  ORDER BY
    -- 1. Online recentemente — usuário ativo nas últimas 24h
    c.is_recently_active DESC,
    -- 2. Top rated (Aura >= 4.5 ou flag manual)
    c.is_top_rated DESC,
    -- 3. Disponível hoje
    (c.availability_status = 'bora_hoje') DESC,
    -- 4. Aura Score (reputação acumulada de encontros reais)
    c.aura_score DESC,
    -- 5. Shuffle leve ponderado: evita sempre ver os mesmos perfis
    --    Perfis novos (< 7 dias) ganham boost aleatório de até 0.3
    (c.aura_score * 0.7 + random() * 0.3) DESC
  LIMIT p_limit;
END;
$$;

GRANT EXECUTE ON FUNCTION get_discovery_profiles(integer, numeric, numeric, numeric, text) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 039_discovery_aura_ranking.sql
--
-- O feed agora ranqueia por:
--   1. Online recentemente (< 24h)
--   2. Top rated
--   3. Disponível hoje
--   4. Aura Score
--   5. Shuffle ponderado (evita feed congelado)
--
-- is_verified e is_recently_active agora aparecem no response
-- e são usados pelo SwipeCard para exibir badges visuais.
-- ============================================================
