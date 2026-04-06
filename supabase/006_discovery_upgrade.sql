-- ============================================================
-- VAMFO - Upgrade da Descoberta: Localização, Bateria Social, VIP
-- Executar no SQL Editor do Supabase
-- ============================================================

-- 1. Novos campos na tabela users
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS default_lat           numeric(9,6),
  ADD COLUMN IF NOT EXISTS default_lng           numeric(9,6),
  ADD COLUMN IF NOT EXISTS neighborhood          text CHECK (char_length(neighborhood) <= 100),
  ADD COLUMN IF NOT EXISTS availability_status   text
    CHECK (availability_status IN ('bora_hoje', 'so_no_fds', 'tomar_um_drink')),
  ADD COLUMN IF NOT EXISTS availability_expires_at timestamptz;

-- ============================================================
-- 2. RPC: definir status de disponibilidade (expira em 24h)
-- ============================================================
CREATE OR REPLACE FUNCTION set_availability(p_status text)
RETURNS void AS $$
BEGIN
  IF p_status IS NULL THEN
    UPDATE users
      SET availability_status      = NULL,
          availability_expires_at  = NULL
      WHERE id = auth.uid();
  ELSE
    IF p_status NOT IN ('bora_hoje', 'so_no_fds', 'tomar_um_drink') THEN
      RAISE EXCEPTION 'Status inválido: %', p_status;
    END IF;
    UPDATE users
      SET availability_status      = p_status,
          availability_expires_at  = now() + interval '24 hours'
      WHERE id = auth.uid();
  END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============================================================
-- 3. RPC: buscar perfis VIP (Top Avaliados) para o carrossel
-- ============================================================
CREATE OR REPLACE FUNCTION get_vip_profiles(p_limit integer DEFAULT 10)
RETURNS SETOF jsonb AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  RETURN QUERY
  SELECT jsonb_build_object(
    'id',         u.id,
    'name',       u.name,
    'aura_score', u.aura_score,
    'city',       u.city
  )
  FROM users u
  WHERE u.id <> v_user_id
    AND u.is_verified  = true
    AND u.is_top_rated = true
    AND NOT EXISTS (
      SELECT 1 FROM user_likes  WHERE liker_id  = v_user_id AND liked_id  = u.id
    )
    AND NOT EXISTS (
      SELECT 1 FROM user_passes WHERE passer_id = v_user_id AND passed_id = u.id
    )
  ORDER BY u.aura_score DESC
  LIMIT p_limit;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============================================================
-- 4. RPC atualizada: descoberta com distância e bateria social
--    IMPORTANTE: dropa a versão anterior (assinatura mudou)
-- ============================================================
DROP FUNCTION IF EXISTS get_discovery_profiles(integer);

CREATE OR REPLACE FUNCTION get_discovery_profiles(
  p_limit        integer  DEFAULT 20,
  p_lat          numeric  DEFAULT NULL,
  p_lng          numeric  DEFAULT NULL,
  p_max_km       numeric  DEFAULT 100,
  p_availability text     DEFAULT NULL
)
RETURNS SETOF jsonb AS $$
DECLARE
  v_user_id       uuid := auth.uid();
  v_my_gender     text;
  v_my_preference text;
BEGIN
  SELECT gender, preference
    INTO v_my_gender, v_my_preference
    FROM users WHERE id = v_user_id;

  -- Limpar status de disponibilidade expirados
  UPDATE users
    SET availability_status     = NULL,
        availability_expires_at = NULL
    WHERE availability_expires_at IS NOT NULL
      AND availability_expires_at < now();

  RETURN QUERY
  SELECT jsonb_build_object(
    'id',                u.id,
    'name',              u.name,
    'bio',               u.bio,
    'birthday',          u.birthday,
    'city',              u.city,
    'neighborhood',      u.neighborhood,
    'job_title',         u.job_title,
    'height_cm',         u.height_cm,
    'education',         u.education,
    'looking_for',       u.looking_for,
    'aura_score',        u.aura_score,
    'is_top_rated',      u.is_top_rated,
    'interests',         u.interests,
    'prompt1_question',  u.prompt1_question,
    'prompt1_answer',    u.prompt1_answer,
    'prompt2_question',  u.prompt2_question,
    'prompt2_answer',    u.prompt2_answer,
    'availability_status', CASE
        WHEN u.availability_expires_at IS NOT NULL AND u.availability_expires_at < now()
          THEN NULL
        ELSE u.availability_status
      END,
    -- Distância em km (Haversine puro, sem API externa)
    'distance_km', CASE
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
      END
  )
  FROM users u
  WHERE u.id <> v_user_id
    AND u.is_verified = true
    -- Compatibilidade de preferência (bidirecional)
    AND (v_my_preference = 'other' OR u.gender::text = v_my_preference)
    AND (u.preference::text = 'other' OR u.preference::text = v_my_gender)
    -- Não mostrar quem já curti ou passei
    AND NOT EXISTS (
      SELECT 1 FROM user_likes  WHERE liker_id  = v_user_id AND liked_id  = u.id
    )
    AND NOT EXISTS (
      SELECT 1 FROM user_passes WHERE passer_id = v_user_id AND passed_id = u.id
    )
    -- Filtro de distância (só aplica se temos as duas coordenadas)
    AND (
      p_lat IS NULL
      OR u.default_lat IS NULL
      OR (6371 * acos(
            LEAST(1.0,
              cos(radians(p_lat)) * cos(radians(u.default_lat))
              * cos(radians(u.default_lng) - radians(p_lng))
              + sin(radians(p_lat)) * sin(radians(u.default_lat))
            )
          )) <= p_max_km
    )
    -- Filtro de disponibilidade (opcional)
    AND (p_availability IS NULL OR u.availability_status = p_availability)
  ORDER BY
    u.is_top_rated DESC,
    (u.availability_status = 'bora_hoje') DESC,
    u.aura_score DESC,
    u.created_at DESC
  LIMIT p_limit;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============================================================
-- FIM
-- ============================================================
