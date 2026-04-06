-- ============================================================
-- VAMFO — FASE 8: Recompensa Silenciosa de Encontro + Zona de Calor
-- ============================================================
-- Pré-requisito: migrações 001–018 executadas com sucesso
-- ============================================================

-- ============================================================
-- 1. ALTERAÇÕES EM O_TRATO_LOGS
-- ============================================================
-- Adiciona os campos de agendamento do encontro.
-- Atenção: o_trato_logs é IMUTÁVEL após status = 'accepted'
-- (trigger fn_protect_accepted_trato em 001_schema.sql).
-- scheduled_time, lat_agreed e lng_agreed devem ser preenchidos
-- ANTES da aceitação do trato (enquanto status = 'pending').
-- O campo reward_claimed NÃO é adicionado aqui por esse motivo —
-- a tabela trato_meet_rewards abaixo assume essa responsabilidade.
-- ============================================================

ALTER TABLE o_trato_logs
  ADD COLUMN IF NOT EXISTS scheduled_time timestamptz,
  ADD COLUMN IF NOT EXISTS lat_agreed     numeric(9,6)
    CONSTRAINT lat_agreed_range CHECK (lat_agreed BETWEEN -90 AND 90),
  ADD COLUMN IF NOT EXISTS lng_agreed     numeric(9,6)
    CONSTRAINT lng_agreed_range CHECK (lng_agreed BETWEEN -180 AND 180);

COMMENT ON COLUMN o_trato_logs.scheduled_time IS
  'Horário combinado do encontro presencial. Definido antes da aceitação.';
COMMENT ON COLUMN o_trato_logs.lat_agreed IS
  'Latitude do local combinado para o encontro.';
COMMENT ON COLUMN o_trato_logs.lng_agreed IS
  'Longitude do local combinado para o encontro.';

-- ============================================================
-- 2. TABELA: trato_meet_rewards
-- ============================================================
-- Registra cada recompensa de encontro concedida.
-- Substitui o campo reward_claimed (impossível na tabela imutável).
-- user_a_id < user_b_id: par canônico garante unicidade de dupla.
-- ============================================================

CREATE TABLE IF NOT EXISTS trato_meet_rewards (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  trato_id   uuid        NOT NULL REFERENCES o_trato_logs(id) ON DELETE RESTRICT,
  user_a_id  uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b_id  uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  claimed_at timestamptz NOT NULL DEFAULT now(),

  -- Uma dupla só pode receber recompensa de encontro UMA vez (para sempre)
  CONSTRAINT trato_meet_rewards_pair_unique UNIQUE (user_a_id, user_b_id),
  -- Garante par canônico (menor id primeiro)
  CONSTRAINT trato_meet_rewards_canonical  CHECK  (user_a_id < user_b_id)
);

ALTER TABLE trato_meet_rewards ENABLE ROW LEVEL SECURITY;

-- Cada participante vê seus próprios registros de recompensa
DROP POLICY IF EXISTS meet_rewards_select ON trato_meet_rewards;
CREATE POLICY meet_rewards_select ON trato_meet_rewards
  FOR SELECT TO authenticated
  USING (user_a_id = auth.uid() OR user_b_id = auth.uid());

-- INSERTs apenas via RPC claim_trato_reward (SECURITY DEFINER)
-- Sem policy de INSERT para authenticated.

CREATE INDEX IF NOT EXISTS idx_meet_rewards_user_a
  ON trato_meet_rewards (user_a_id, claimed_at);
CREATE INDEX IF NOT EXISTS idx_meet_rewards_user_b
  ON trato_meet_rewards (user_b_id, claimed_at);
CREATE INDEX IF NOT EXISTS idx_meet_rewards_trato
  ON trato_meet_rewards (trato_id);

-- ============================================================
-- 3. EXPAND COIN_TRANSACTIONS REASON CHECK
-- ============================================================

ALTER TABLE coin_transactions
  DROP CONSTRAINT IF EXISTS coin_transactions_reason_check;

ALTER TABLE coin_transactions
  ADD CONSTRAINT coin_transactions_reason_check
  CHECK (reason IN (
    'profile_70', 'profile_100',
    'reveal_profile', 'radar_boost_4h', 'radar_boost_6h',
    'purchase', 'admin_grant',
    'send_pique', 'receive_pique',
    'quest_reward', 'pass_reward',
    'vip_unlock',
    'trato_reward'             -- NOVO: recompensa de encontro verificado por GPS
  ));

-- ============================================================
-- 4. RPC: claim_trato_reward
-- ============================================================
-- Fluxo:
--   1. Valida que o trato existe, está aceito e tem local/horário
--   2. Trava A — ambos is_verified = true
--   3. Trava B — dupla nunca recebeu recompensa de encontro antes
--   4. Trava C — usuário não excedeu 2 recompensas nos últimos 7 dias
--   5. Verifica janela de tempo (±90 min do scheduled_time)
--   6. Verifica GPS do chamador vs local combinado (≤ 300 m)
--   7. Verifica GPS do outro usuário via live_checkins ativo (≤ 300 m)
--   8. INSERT atômico em trato_meet_rewards (captura race condition)
--   9. Credita 15 moedas para cada participante
-- ============================================================

CREATE OR REPLACE FUNCTION claim_trato_reward(
  p_trato_id    uuid,
  p_current_lat numeric,
  p_current_lng numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id      uuid    := auth.uid();
  v_trato        o_trato_logs%ROWTYPE;
  v_other_id     uuid;
  v_user_a       uuid;
  v_user_b       uuid;
  v_reward       integer := 15;
  v_max_dist_m   numeric := 300;     -- metros de tolerância GPS
  v_time_window  interval := interval '90 minutes';
  v_dist_self    numeric;
  v_dist_other   numeric;
  v_other_lat    numeric;
  v_other_lng    numeric;
  v_weekly_count integer;
BEGIN
  -- ── Auth guard ─────────────────────────────────────────
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'unauthenticated');
  END IF;

  -- ── 1. Fetch trato ─────────────────────────────────────
  SELECT * INTO v_trato FROM o_trato_logs WHERE id = p_trato_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'trato_not_found');
  END IF;

  IF v_user_id NOT IN (v_trato.user_requesting, v_trato.user_accepting) THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_a_participant');
  END IF;

  IF v_trato.status <> 'accepted' THEN
    RETURN jsonb_build_object('success', false, 'error', 'trato_not_accepted');
  END IF;

  IF v_trato.scheduled_time IS NULL
     OR v_trato.lat_agreed IS NULL
     OR v_trato.lng_agreed IS NULL
  THEN
    RETURN jsonb_build_object('success', false, 'error', 'meet_not_scheduled');
  END IF;

  -- ── Identificar outro participante e par canônico ──────
  v_other_id := CASE
    WHEN v_user_id = v_trato.user_requesting THEN v_trato.user_accepting
    ELSE v_trato.user_requesting
  END;

  v_user_a := LEAST(v_user_id, v_other_id);
  v_user_b := GREATEST(v_user_id, v_other_id);

  -- ── Trava A: ambos is_verified = true ──────────────────
  IF EXISTS (
    SELECT 1 FROM users
    WHERE id IN (v_user_id, v_other_id)
      AND is_verified = false
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'both_users_must_be_verified');
  END IF;

  -- ── Trava B: dupla nunca recebeu recompensa de encontro ─
  IF EXISTS (
    SELECT 1 FROM trato_meet_rewards
    WHERE user_a_id = v_user_a AND user_b_id = v_user_b
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'reward_already_claimed_for_this_pair');
  END IF;

  -- ── Trava C: máximo 2 recompensas por usuário em 7 dias ─
  SELECT COUNT(*) INTO v_weekly_count
  FROM trato_meet_rewards
  WHERE (user_a_id = v_user_id OR user_b_id = v_user_id)
    AND claimed_at > now() - interval '7 days';

  IF v_weekly_count >= 2 THEN
    RETURN jsonb_build_object('success', false, 'error', 'weekly_reward_limit_exceeded');
  END IF;

  -- ── 5. Janela de tempo (±90 min do horário combinado) ───
  IF now() NOT BETWEEN
       (v_trato.scheduled_time - v_time_window)
       AND
       (v_trato.scheduled_time + v_time_window)
  THEN
    RETURN jsonb_build_object(
      'success', false,
      'error',   'outside_scheduled_time_window',
      'window_start', (v_trato.scheduled_time - v_time_window),
      'window_end',   (v_trato.scheduled_time + v_time_window)
    );
  END IF;

  -- ── 6. GPS do chamador vs local combinado ───────────────
  -- Fórmula Haversine (resultado em metros)
  -- LEAST(1.0, ...) evita NaN por erro de ponto flutuante no acos
  v_dist_self := 6371000.0 * acos(
    LEAST(1.0,
      cos(radians(v_trato.lat_agreed)) * cos(radians(p_current_lat)) *
      cos(radians(p_current_lng) - radians(v_trato.lng_agreed)) +
      sin(radians(v_trato.lat_agreed)) * sin(radians(p_current_lat))
    )
  );

  IF v_dist_self > v_max_dist_m THEN
    RETURN jsonb_build_object(
      'success',          false,
      'error',            'caller_too_far_from_location',
      'distance_meters',  v_dist_self::integer,
      'max_meters',       v_max_dist_m::integer
    );
  END IF;

  -- ── 7. GPS do outro usuário via live_checkins ───────────
  SELECT lat, lng INTO v_other_lat, v_other_lng
  FROM live_checkins
  WHERE user_id = v_other_id
    AND expires_at > now()
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_other_lat IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'other_user_not_checked_in');
  END IF;

  v_dist_other := 6371000.0 * acos(
    LEAST(1.0,
      cos(radians(v_trato.lat_agreed)) * cos(radians(v_other_lat)) *
      cos(radians(v_other_lng) - radians(v_trato.lng_agreed)) +
      sin(radians(v_trato.lat_agreed)) * sin(radians(v_other_lat))
    )
  );

  IF v_dist_other > v_max_dist_m THEN
    RETURN jsonb_build_object(
      'success',          false,
      'error',            'other_user_too_far_from_location',
      'distance_meters',  v_dist_other::integer,
      'max_meters',       v_max_dist_m::integer
    );
  END IF;

  -- ── 8. INSERT atômico (captura race condition) ──────────
  -- Qualquer duplicate key aqui = recompensa já reivindicada
  BEGIN
    INSERT INTO trato_meet_rewards (trato_id, user_a_id, user_b_id)
    VALUES (p_trato_id, v_user_a, v_user_b);
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('success', false, 'error', 'reward_already_claimed_for_this_pair');
  END;

  -- ── 9. Creditar moedas (lock em ordem canônica → sem deadlock) ─
  PERFORM 1 FROM wallet
  WHERE user_id IN (v_user_a, v_user_b)
  ORDER BY user_id   -- ordem determinística evita deadlock
  FOR UPDATE;

  UPDATE wallet
  SET vamfo_coins_balance = vamfo_coins_balance + v_reward
  WHERE user_id IN (v_user_id, v_other_id);

  INSERT INTO coin_transactions (user_id, amount, reason) VALUES
    (v_user_id,   v_reward, 'trato_reward'),
    (v_other_id,  v_reward, 'trato_reward');

  RETURN jsonb_build_object(
    'success',      true,
    'coins_awarded', v_reward,
    'message',      'Recompensa de encontro verificada e creditada!'
  );
END;
$$;

GRANT EXECUTE ON FUNCTION claim_trato_reward(uuid, numeric, numeric) TO authenticated;

-- ============================================================
-- 5. RPC: get_current_radar_price
-- ============================================================
-- Retorna o preço atual de uma ação levando em conta a densidade
-- de usuários ativos num raio de 500m (Zona de Calor).
--
-- Zona de Calor: ≥ 50 usuários ativos no raio → multiplicador 2×
--
-- action_type suportados:
--   'reveal_profile'  → base 50 moedas
--   'send_pique'      → base 50 moedas
--   'radar_boost_4h'  → base 30 moedas
--   'radar_boost_6h'  → base 50 moedas
-- ============================================================

CREATE OR REPLACE FUNCTION get_current_radar_price(
  p_lat         numeric,
  p_lng         numeric,
  p_action_type text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_base_price    integer;
  v_active_count  integer;
  v_is_hot_zone   boolean := false;
  v_multiplier    numeric := 1.0;
  v_hot_threshold integer := 50;
  v_radius_m      numeric := 500;
BEGIN
  -- ── Validar coordenadas ─────────────────────────────────
  IF p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_coordinates');
  END IF;

  -- ── Preço base por tipo de ação ────────────────────────
  CASE p_action_type
    WHEN 'reveal_profile' THEN v_base_price := 50;
    WHEN 'send_pique'     THEN v_base_price := 50;
    WHEN 'radar_boost_4h' THEN v_base_price := 30;
    WHEN 'radar_boost_6h' THEN v_base_price := 50;
    ELSE
      RETURN jsonb_build_object(
        'success', false,
        'error',   'invalid_action_type',
        'valid',   ARRAY['reveal_profile','send_pique','radar_boost_4h','radar_boost_6h']
      );
  END CASE;

  -- ── Contagem de usuários ativos no raio ─────────────────
  -- Haversine inline: conta live_checkins não expirados dentro de v_radius_m
  SELECT COUNT(*) INTO v_active_count
  FROM live_checkins
  WHERE expires_at > now()
    AND (
      6371000.0 * acos(
        LEAST(1.0,
          cos(radians(p_lat)) * cos(radians(lat)) *
          cos(radians(lng) - radians(p_lng)) +
          sin(radians(p_lat)) * sin(radians(lat))
        )
      )
    ) <= v_radius_m;

  -- ── Classificar Zona de Calor ───────────────────────────
  IF v_active_count >= v_hot_threshold THEN
    v_is_hot_zone := true;
    v_multiplier  := 2.0;
  END IF;

  RETURN jsonb_build_object(
    'success',       true,
    'action_type',   p_action_type,
    'base_price',    v_base_price,
    'final_price',   CEIL(v_base_price * v_multiplier)::integer,
    'multiplier',    v_multiplier,
    'is_hot_zone',   v_is_hot_zone,
    'active_nearby', v_active_count,
    'radius_meters', v_radius_m::integer,
    'threshold',     v_hot_threshold
  );
END;
$$;

GRANT EXECUTE ON FUNCTION get_current_radar_price(numeric, numeric, text) TO authenticated;

-- ============================================================
-- 6. ÍNDICE: acelera busca de live_checkins por user_id ativo
-- ============================================================
-- Já existe idx_checkins_user_active em 017.
-- Adicional para suporte ao claim_trato_reward (busca por user_id)
-- Verificar antes de criar para não duplicar.

CREATE INDEX IF NOT EXISTS idx_checkins_user_active_v2
  ON live_checkins (user_id, expires_at DESC)
  WHERE expires_at > '2000-01-01';

-- ============================================================
-- FIM DA FASE 8
-- ============================================================
-- Resumo:
--   • o_trato_logs: +scheduled_time, +lat_agreed, +lng_agreed
--   • trato_meet_rewards: tabela de controle de recompensas
--   • coin_transactions.reason: adicionado 'trato_reward'
--   • RPC claim_trato_reward: GPS + travas anti-farming
--   • RPC get_current_radar_price: Zona de Calor dinâmica
-- ============================================================
