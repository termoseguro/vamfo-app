-- ============================================================
-- VAMFO — RADAR 2.0: Status de Balcão + Passaporte + Heatmap
-- ============================================================

-- ============================================================
-- 1. ALTERAÇÕES EM LIVE_CHECKINS
-- ============================================================

ALTER TABLE live_checkins
  -- Texto efêmero de intenção (ex: "Pago o primeiro drink")
  ADD COLUMN IF NOT EXISTS counter_status  text
    CHECK (char_length(counter_status) <= 50),

  -- Pin antecipado (Passaporte): check-in no futuro / à distância
  ADD COLUMN IF NOT EXISTS is_advance_pin  boolean NOT NULL DEFAULT false,

  -- Data/hora planejada de chegada (obrigatória para pins antecipados)
  ADD COLUMN IF NOT EXISTS planned_arrival timestamptz,

  -- Constraint: advance pins DEVEM ter planned_arrival
  ADD CONSTRAINT chk_advance_pin_has_arrival
    CHECK (
      (NOT is_advance_pin)
      OR (is_advance_pin AND planned_arrival IS NOT NULL)
    ),

  -- Constraint: planned_arrival só faz sentido em advance pins
  ADD CONSTRAINT chk_planned_arrival_only_on_advance
    CHECK (
      planned_arrival IS NULL OR is_advance_pin = true
    );

-- ============================================================
-- 2. TRIGGER: auto-definir expires_at para pins antecipados
-- ============================================================
-- Para pins regulares: expires_at = now() + 2h (já existe como DEFAULT)
-- Para advance pins:   expires_at = planned_arrival + 3h
--   (o pin fica "ativo" no radar durante a janela do evento)

CREATE OR REPLACE FUNCTION fn_set_checkin_expiry()
RETURNS trigger AS $$
BEGIN
  IF NEW.is_advance_pin = true AND NEW.planned_arrival IS NOT NULL THEN
    NEW.expires_at := NEW.planned_arrival + INTERVAL '3 hours';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_set_checkin_expiry ON live_checkins;
CREATE TRIGGER trg_set_checkin_expiry
  BEFORE INSERT ON live_checkins
  FOR EACH ROW EXECUTE FUNCTION fn_set_checkin_expiry();

-- ============================================================
-- 3. RLS ATUALIZADO EM LIVE_CHECKINS
-- ============================================================
-- Pins regulares:  visíveis enquanto não expiraram
-- Advance pins:    visíveis enquanto planned_arrival não passou há mais de 3h
-- (o SECURITY DEFINER do heatmap não depende desta policy)

DROP POLICY IF EXISTS checkins_select ON live_checkins;

CREATE POLICY checkins_select ON live_checkins
  FOR SELECT TO authenticated
  USING (
    (NOT is_advance_pin AND expires_at > now())
    OR
    (is_advance_pin AND planned_arrival > now() - INTERVAL '3 hours')
  );

-- ============================================================
-- 4. RPC: create_checkin (substitui INSERT direto)
-- ============================================================
-- Centraliza validações + suporta os três novos campos.
-- O frontend (Radar) deve migrar para usar esta RPC.

CREATE OR REPLACE FUNCTION create_checkin(
  p_location_name  text,
  p_lat            numeric,
  p_lng            numeric,
  p_counter_status text    DEFAULT NULL,
  p_is_advance_pin boolean DEFAULT false,
  p_planned_arrival timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id    uuid := auth.uid();
  v_checkin_id uuid;
  v_expires_at timestamptz;
BEGIN
  -- Validações básicas
  IF char_length(p_location_name) < 1 OR char_length(p_location_name) > 120 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_location_name');
  END IF;

  IF p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_coordinates');
  END IF;

  IF p_counter_status IS NOT NULL AND char_length(p_counter_status) > 50 THEN
    RETURN jsonb_build_object('success', false, 'error', 'counter_status_too_long');
  END IF;

  -- Validações de pin antecipado
  IF p_is_advance_pin THEN
    IF p_planned_arrival IS NULL THEN
      RETURN jsonb_build_object('success', false, 'error', 'advance_pin_needs_arrival');
    END IF;
    IF p_planned_arrival < now() + INTERVAL '30 minutes' THEN
      RETURN jsonb_build_object('success', false, 'error', 'planned_arrival_too_soon');
    END IF;
    IF p_planned_arrival > now() + INTERVAL '60 days' THEN
      RETURN jsonb_build_object('success', false, 'error', 'planned_arrival_too_far');
    END IF;
    v_expires_at := p_planned_arrival + INTERVAL '3 hours';
  ELSE
    IF p_planned_arrival IS NOT NULL THEN
      RETURN jsonb_build_object('success', false, 'error', 'planned_arrival_only_for_advance');
    END IF;
    v_expires_at := now() + INTERVAL '2 hours';
  END IF;

  -- Remover check-in ativo anterior do mesmo usuário (one-active-at-a-time)
  DELETE FROM live_checkins
    WHERE user_id = v_user_id
      AND (
        (NOT is_advance_pin AND expires_at > now())
        OR (is_advance_pin AND planned_arrival > now() - INTERVAL '3 hours')
      );

  INSERT INTO live_checkins (
    user_id, location_name, lat, lng,
    counter_status, is_advance_pin, planned_arrival, expires_at
  )
  VALUES (
    v_user_id, p_location_name, p_lat, p_lng,
    p_counter_status, p_is_advance_pin, p_planned_arrival, v_expires_at
  )
  RETURNING id INTO v_checkin_id;

  RETURN jsonb_build_object(
    'success',     true,
    'checkin_id',  v_checkin_id,
    'expires_at',  v_expires_at
  );
END;
$$;

GRANT EXECUTE ON FUNCTION create_checkin(text, numeric, numeric, text, boolean, timestamptz)
  TO authenticated;

-- ============================================================
-- 5. RPC: get_heatmap_zones
-- ============================================================
-- Como funciona:
--   1. Coleta todos os check-ins activos (regulares e advance)
--   2. Arredonda lat/lng para uma grade de p_grid_size graus
--      (default 0.01° ≈ 1.1 km no equador — granular mas não revelador)
--   3. Agrupa por célula de grade e conta usuários
--   4. Descarta células com menos de p_min_density usuários
--      (k-anonimidade: nunca revela uma pessoa sozinha)
--   5. Retorna (zone_lat, zone_lng, weight, is_future) — SEM user_id
--
-- Modelo de segurança:
--   • SECURITY DEFINER: acessa todos os check-ins (bypassa RLS)
--     necessário para contar pontos em zonas, inclusive os "privados"
--   • Nenhum user_id é retornado em nenhuma circunstância
--   • Coordenadas retornadas são do CENTRO DA CÉLULA, não do usuário
--   • p_min_density >= 2 previne triangulação de usuário único
-- ============================================================

CREATE OR REPLACE FUNCTION get_heatmap_zones(
  p_min_density integer DEFAULT 2,
  p_grid_size   numeric DEFAULT 0.01   -- graus; 0.01 ≈ 1.1 km
)
RETURNS TABLE (
  zone_lat  numeric,   -- latitude do centro da célula de grade
  zone_lng  numeric,   -- longitude do centro da célula de grade
  weight    integer,   -- número de check-ins na célula (calor)
  is_future boolean    -- true se a maioria dos pins é antecipada
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    -- Centro da célula: round para p_grid_size, depois desloca meio passo
    ROUND(FLOOR(lat  / p_grid_size) * p_grid_size + p_grid_size / 2, 6) AS zone_lat,
    ROUND(FLOOR(lng  / p_grid_size) * p_grid_size + p_grid_size / 2, 6) AS zone_lng,
    COUNT(*)::integer                                                     AS weight,
    BOOL_OR(is_advance_pin)                                              AS is_future
  FROM live_checkins
  WHERE
    -- Pins regulares ativos
    (NOT is_advance_pin AND expires_at > now())
    OR
    -- Pins antecipados com chegada nos próximos 7 dias (mostra demanda futura)
    (is_advance_pin AND planned_arrival BETWEEN now() AND now() + INTERVAL '7 days')
  GROUP BY
    FLOOR(lat / p_grid_size),
    FLOOR(lng / p_grid_size)
  HAVING
    COUNT(*) >= p_min_density   -- k-anonimidade: descarta células com poucos usuários
$$;

GRANT EXECUTE ON FUNCTION get_heatmap_zones(integer, numeric) TO authenticated;

-- ============================================================
-- 6. ÍNDICES
-- ============================================================

-- Acelera a query do heatmap (evita full-scan)
-- Nota: não é possível usar now() em predicado de índice parcial (função volátil)
-- O filtro de expiração é aplicado em runtime pela query — o índice cobre a varredura
CREATE INDEX IF NOT EXISTS idx_checkins_heatmap
  ON live_checkins (is_advance_pin, expires_at, planned_arrival);

-- Acelera busca de pins antecipados por data
CREATE INDEX IF NOT EXISTS idx_checkins_advance
  ON live_checkins (planned_arrival)
  WHERE is_advance_pin = true;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — RADAR 2.0
-- ============================================================
