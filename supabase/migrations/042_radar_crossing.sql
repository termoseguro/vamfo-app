-- ============================================================
--  042_radar_crossing.sql
--  Radar de Cruzamento (estilo Happn)
--
--  1. Tabela location_logs — historico de posicoes
--  2. Coluna last_lat/last_lng na users
--  3. RPC log_user_location — grava posicao com filtro 500m
--  4. RPC get_crossed_paths — detecta cruzamentos 250m/24h
--  5. Limpeza automatica de logs > 48h
-- ============================================================

-- ── 1. Tabela de historico de localizacoes ───────────────────
CREATE TABLE IF NOT EXISTS location_logs (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  lat        numeric(9,6) NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng        numeric(9,6) NOT NULL CHECK (lng BETWEEN -180 AND 180),
  logged_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_location_logs_user   ON location_logs (user_id, logged_at DESC);
CREATE INDEX idx_location_logs_recent ON location_logs (logged_at DESC);

ALTER TABLE location_logs ENABLE ROW LEVEL SECURITY;

-- Usuario so ve seus proprios logs (privacidade)
CREATE POLICY location_logs_select ON location_logs
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- Usuario so insere seus proprios logs
CREATE POLICY location_logs_insert ON location_logs
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

-- ── 2. Colunas last_lat/last_lng na tabela users ────────────
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS last_lat numeric(9,6),
  ADD COLUMN IF NOT EXISTS last_lng numeric(9,6),
  ADD COLUMN IF NOT EXISTS last_location_at timestamptz;

-- ── 3. RPC: log_user_location ────────────────────────────────
--    Grava posicao APENAS se mudou >= 500m da ultima conhecida.
--    Atualiza last_lat/last_lng na tabela users.
--    Retorna {logged: true/false} indicando se gravou ou ignorou.
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION log_user_location(
  p_lat numeric,
  p_lng numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id   uuid := auth.uid();
  v_old_lat   numeric;
  v_old_lng   numeric;
  v_dist_m    numeric;
BEGIN
  -- Busca ultima posicao conhecida
  SELECT last_lat, last_lng
    INTO v_old_lat, v_old_lng
    FROM users WHERE id = v_user_id;

  -- Calcula distancia em metros (Haversine)
  IF v_old_lat IS NOT NULL AND v_old_lng IS NOT NULL THEN
    v_dist_m := 6371000 * acos(
      LEAST(1.0,
        cos(radians(p_lat)) * cos(radians(v_old_lat))
        * cos(radians(v_old_lng) - radians(p_lng))
        + sin(radians(p_lat)) * sin(radians(v_old_lat))
      )
    );

    -- Ignorar se moveu menos de 500m
    IF v_dist_m < 500 THEN
      RETURN jsonb_build_object('logged', false, 'distance_m', ROUND(v_dist_m));
    END IF;
  END IF;

  -- Grava log
  INSERT INTO location_logs (user_id, lat, lng)
    VALUES (v_user_id, p_lat, p_lng);

  -- Atualiza posicao corrente no perfil
  UPDATE users
    SET last_lat = p_lat,
        last_lng = p_lng,
        last_location_at = now()
    WHERE id = v_user_id;

  RETURN jsonb_build_object('logged', true, 'distance_m', COALESCE(ROUND(v_dist_m), 0));
END;
$$;

GRANT EXECUTE ON FUNCTION log_user_location(numeric, numeric) TO authenticated;

-- ── 4. RPC: get_crossed_paths ────────────────────────────────
--    Retorna usuarios que estiveram a <= 250m do usuario logado
--    nas ultimas 24 horas, com horario do cruzamento mais recente.
--
--    Usa Haversine puro (sem PostGIS).
--    Filtra: verificados, nao banidos, nao eu mesmo.
-- ─────────────────────────────────────────────────────────────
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
     -- Filtro grosseiro em graus (~0.003 ~ 300m) para reduzir pares
     AND ABS(ol.lat - ml.lat) < 0.003
     AND ABS(ol.lng - ml.lng) < 0.004
     -- Janela temporal: mesma hora (tolerancia +/- 30 min)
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
    'distance_m',      ROUND(c.min_distance_m)
  )
  FROM crossings c
  JOIN users u ON u.id = c.other_id
  WHERE u.is_verified    = true
    AND u.is_shadowbanned = false
    AND c.min_distance_m <= p_radius_m
  ORDER BY c.crossed_at DESC
  LIMIT p_limit;
END;
$$;

GRANT EXECUTE ON FUNCTION get_crossed_paths(numeric, integer, integer) TO authenticated;

-- ── 5. Limpeza automatica: logs > 48h ────────────────────────
--    Chamar via pg_cron ou Supabase Edge Function schedulada.
--    Ex: SELECT cron.schedule('cleanup_location_logs',
--          '0 */6 * * *', 'DELETE FROM location_logs WHERE logged_at < now() - interval ''48 hours''');
-- ─────────────────────────────────────────────────────────────

-- Funcao utilitaria para limpeza manual ou cron
CREATE OR REPLACE FUNCTION cleanup_old_location_logs()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted integer;
BEGIN
  DELETE FROM location_logs WHERE logged_at < now() - interval '48 hours';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 042_radar_crossing.sql
--
-- Resultado:
--  location_logs: historico de posicoes (RLS: so o proprio user)
--  users.last_lat/last_lng: posicao mais recente (cache)
--  log_user_location(): grava se moveu >= 500m
--  get_crossed_paths(): detecta quem cruzou a <= 250m em 24h
--  cleanup_old_location_logs(): remove logs > 48h
-- ============================================================
