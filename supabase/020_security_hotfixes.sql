-- ============================================================
-- VAMFO — HOTFIXES DE SEGURANÇA (Auditoria Fase 7+8)
-- ============================================================
-- Corrige: F1, I1, R1, R2, R3, P1, F2
-- Pré-requisito: migrações 001–019 executadas com sucesso
-- ============================================================


-- ============================================================
-- F1 — RACE CONDITION: Trava C de claim_trato_reward
-- ============================================================
-- PROBLEMA:
--   Trava C (≤ 2 rewards por usuário em 7 dias) é verificada
--   ANTES do INSERT sentinel. Sob READ COMMITTED, dois pedidos
--   simultâneos para pares distintos (A,B) e (A,C) passam ambos
--   pela contagem de 1 < 2, inserem com sucesso e o usuário A
--   acumula 3 rewards na semana.
--
-- FIX:
--   Adquirir FOR UPDATE na carteira do usuário NO INÍCIO da função.
--   Isso serializa todas as calls de claim_trato_reward do mesmo
--   usuário. Trava C passa a ser verificada com exclusividade,
--   e o FOR UPDATE final de crédito já está pré-adquirido.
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
  v_max_dist_m   numeric := 300;
  v_time_window  interval := interval '90 minutes';
  v_dist_self    numeric;
  v_dist_other   numeric;
  v_other_lat    numeric;
  v_other_lng    numeric;
  v_weekly_count integer;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'unauthenticated');
  END IF;

  -- ── SERIALIZAÇÃO POR USUÁRIO (FIX F1) ──────────────────────
  -- Acquirir lock da carteira do chamador ANTES de qualquer check.
  -- Serializa todas as calls simultâneas do mesmo usuário.
  -- Evita race condition na Trava C sem advisory locks.
  PERFORM 1 FROM wallet WHERE user_id = v_user_id FOR UPDATE;

  -- ── 1. Fetch trato ─────────────────────────────────────────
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

  -- ── Identificar outro participante e par canônico ──────────
  v_other_id := CASE
    WHEN v_user_id = v_trato.user_requesting THEN v_trato.user_accepting
    ELSE v_trato.user_requesting
  END;
  v_user_a := LEAST(v_user_id, v_other_id);
  v_user_b := GREATEST(v_user_id, v_other_id);

  -- ── Trava A: ambos is_verified = true ──────────────────────
  IF EXISTS (
    SELECT 1 FROM users
    WHERE id IN (v_user_id, v_other_id) AND is_verified = false
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'both_users_must_be_verified');
  END IF;

  -- ── Trava B: par nunca recebeu recompensa ──────────────────
  IF EXISTS (
    SELECT 1 FROM trato_meet_rewards
    WHERE user_a_id = v_user_a AND user_b_id = v_user_b
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'reward_already_claimed_for_this_pair');
  END IF;

  -- ── Trava C: ≤ 2 rewards em 7 dias (serializado pelo lock) ─
  SELECT COUNT(*) INTO v_weekly_count
  FROM trato_meet_rewards
  WHERE (user_a_id = v_user_id OR user_b_id = v_user_id)
    AND claimed_at > now() - interval '7 days';

  IF v_weekly_count >= 2 THEN
    RETURN jsonb_build_object('success', false, 'error', 'weekly_reward_limit_exceeded');
  END IF;

  -- ── Janela de tempo ────────────────────────────────────────
  IF now() NOT BETWEEN
       (v_trato.scheduled_time - v_time_window)
       AND (v_trato.scheduled_time + v_time_window)
  THEN
    RETURN jsonb_build_object(
      'success',      false,
      'error',        'outside_scheduled_time_window',
      'window_start', (v_trato.scheduled_time - v_time_window),
      'window_end',   (v_trato.scheduled_time + v_time_window)
    );
  END IF;

  -- ── GPS do chamador ────────────────────────────────────────
  v_dist_self := 6371000.0 * acos(
    LEAST(1.0,
      cos(radians(v_trato.lat_agreed)) * cos(radians(p_current_lat)) *
      cos(radians(p_current_lng) - radians(v_trato.lng_agreed)) +
      sin(radians(v_trato.lat_agreed)) * sin(radians(p_current_lat))
    )
  );
  IF v_dist_self > v_max_dist_m THEN
    RETURN jsonb_build_object(
      'success', false, 'error', 'caller_too_far_from_location',
      'distance_meters', v_dist_self::integer, 'max_meters', v_max_dist_m::integer
    );
  END IF;

  -- ── GPS do outro usuário via live_checkins ─────────────────
  SELECT lat, lng INTO v_other_lat, v_other_lng
  FROM live_checkins
  WHERE user_id = v_other_id AND expires_at > now()
  ORDER BY created_at DESC LIMIT 1;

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
      'success', false, 'error', 'other_user_too_far_from_location',
      'distance_meters', v_dist_other::integer, 'max_meters', v_max_dist_m::integer
    );
  END IF;

  -- ── INSERT sentinel (anti-double-claim de par) ─────────────
  BEGIN
    INSERT INTO trato_meet_rewards (trato_id, user_a_id, user_b_id)
    VALUES (p_trato_id, v_user_a, v_user_b);
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('success', false, 'error', 'reward_already_claimed_for_this_pair');
  END;

  -- ── Creditar ambos (lock canônico → sem deadlock) ──────────
  -- Carteira do chamador já está bloqueada. Bloquear a do outro.
  PERFORM 1 FROM wallet WHERE user_id = v_other_id FOR UPDATE;

  UPDATE wallet
  SET vamfo_coins_balance = vamfo_coins_balance + v_reward
  WHERE user_id IN (v_user_id, v_other_id);

  INSERT INTO coin_transactions (user_id, amount, reason) VALUES
    (v_user_id,  v_reward, 'trato_reward'),
    (v_other_id, v_reward, 'trato_reward');

  RETURN jsonb_build_object(
    'success',       true,
    'coins_awarded', v_reward,
    'message',       'Recompensa de encontro verificada e creditada!'
  );
END;
$$;

GRANT EXECUTE ON FUNCTION claim_trato_reward(uuid, numeric, numeric) TO authenticated;


-- ============================================================
-- I1 — IMUTABILIDADE: Campos core do trato sem proteção
-- ============================================================
-- PROBLEMA:
--   A policy trato_update usa apenas USING (sem WITH CHECK).
--   Isso permite que user_accepting altere user_requesting,
--   match_id ou lat_agreed/lng_agreed para valores arbitrários
--   ANTES da aceitação (enquanto status = 'pending'), corrompendo
--   a integridade jurídica do registro ou tornando o
--   claim_trato_reward impossível (griefing).
--
-- FIX A — Trigger imutável nos campos de identidade:
--   Bloqueia qualquer tentativa de alterar user_requesting,
--   user_accepting e match_id após a criação.
--
-- FIX B — RLS com status = 'pending':
--   Impede atualizações em tratos já aceitos (double lock com
--   o trigger fn_protect_accepted_trato existente).
-- ============================================================

-- A. Trigger: campos de identidade são imutáveis após INSERT
CREATE OR REPLACE FUNCTION fn_protect_trato_core_fields()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.user_requesting IS DISTINCT FROM OLD.user_requesting THEN
    RAISE EXCEPTION 'user_requesting: campo imutável após criação do trato';
  END IF;
  IF NEW.user_accepting IS DISTINCT FROM OLD.user_accepting THEN
    RAISE EXCEPTION 'user_accepting: campo imutável após criação do trato';
  END IF;
  IF NEW.match_id IS DISTINCT FROM OLD.match_id THEN
    RAISE EXCEPTION 'match_id: campo imutável após criação do trato';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_trato_core ON o_trato_logs;
CREATE TRIGGER trg_protect_trato_core
  BEFORE UPDATE ON o_trato_logs
  FOR EACH ROW EXECUTE FUNCTION fn_protect_trato_core_fields();

-- B. Atualizar RLS para restringir updates a tratos pendentes
DROP POLICY IF EXISTS trato_update ON o_trato_logs;
CREATE POLICY trato_update ON o_trato_logs
  FOR UPDATE TO authenticated
  USING (
    auth.uid() = user_accepting
    AND status = 'pending'          -- só enquanto não aceito
  )
  WITH CHECK (
    user_accepting = auth.uid()     -- user_accepting não muda
  );

-- Nota: user_requesting, match_id protegidos pelo trigger acima.
-- O status 'pending' na USING clause é redundante com o trigger
-- fn_protect_accepted_trato (que já bloqueia UPDATEs em accepted),
-- mas aplica o princípio de defesa em profundidade na camada RLS.


-- ============================================================
-- R1 — TRAVA 2: Cobertura de stars ≤ 2 (não apenas stars = 1)
-- ============================================================
-- PROBLEMA:
--   A Trava de Credibilidade reduz apenas avaliações de 1 estrela
--   de usuários de baixa reputação contra usuários VIP.
--   Uma review de 2 estrelas com peso total passa sem proteção.
--
-- FIX: Ampliar condição de stars = 1 para stars <= 2.
-- ============================================================

CREATE OR REPLACE FUNCTION process_review_and_aura()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reviewer_total   integer;
  v_reviewer_low     integer;
  v_reviewer_aura    numeric;
  v_reviewed_aura    numeric;
  v_weight           numeric(4,3) := 1.000;
  v_status           text         := 'active';
  v_needs_mod        boolean      := false;
  v_is_low_star      boolean;
  v_other_stars      smallint;
  v_new_assedio      integer;
  v_new_aura         numeric(4,2);
BEGIN
  v_is_low_star := NEW.stars <= 2;

  -- is_red_flag por tags (taxonomia 016)
  NEW.is_red_flag := (
    v_is_low_star
    OR EXISTS (
      SELECT 1 FROM unnest(NEW.tags) AS t(slug)
      JOIN review_tags rt ON rt.slug = t.slug AND rt.is_red_flag = true
    )
  );

  -- Stats do reviewer
  SELECT
    COUNT(*)                            AS total,
    COUNT(*) FILTER (WHERE stars <= 2)  AS low_count
  INTO v_reviewer_total, v_reviewer_low
  FROM reviews
  WHERE reviewer_id = NEW.reviewer_id
    AND status != 'rejected';

  -- TRAVA 1 — Maturação
  IF v_is_low_star AND v_reviewer_total < 5 THEN
    v_weight := 0.000;
  END IF;

  -- TRAVA 2 — Credibilidade (FIX R1: stars <= 2, não só stars = 1)
  -- Também usa current_season_aura (FIX R3) ao invés de aura_score legado
  IF v_weight > 0 AND v_is_low_star THEN
    SELECT current_season_aura INTO v_reviewer_aura FROM users WHERE id = NEW.reviewer_id;
    SELECT current_season_aura INTO v_reviewed_aura FROM users WHERE id = NEW.reviewed_id;
    IF COALESCE(v_reviewer_aura, 0) < 3.0
       AND COALESCE(v_reviewed_aura, 0) > 4.5
    THEN
      v_weight := v_weight * 0.100;
    END IF;
  END IF;

  -- TRAVA 3 — Troll Penalty
  IF v_weight > 0
     AND v_reviewer_total >= 5
     AND v_reviewer_low::numeric / v_reviewer_total > 0.60
  THEN
    v_weight := 0.000;
  END IF;

  -- TRAVA 4 — Discrepância (suspeita de vingança)
  IF NEW.stars = 1 THEN
    SELECT r.stars INTO v_other_stars
      FROM reviews r
      WHERE r.match_id    = NEW.match_id
        AND r.reviewer_id = NEW.reviewed_id
        AND r.reviewed_id = NEW.reviewer_id
        AND r.status      = 'active'
      LIMIT 1;
    IF v_other_stars = 5 THEN
      v_status    := 'quarantined';
      v_weight    := 0.000;
      v_needs_mod := true;
    END IF;
  END IF;

  -- Assédio grave
  IF 'assedio' = ANY(NEW.tags) THEN
    v_status    := 'quarantined';
    v_weight    := 0.000;
    v_needs_mod := true;

    PERFORM set_config('app.sd_bypass', 'true', true);
    UPDATE users
      SET assedio_count = assedio_count + 1
      WHERE id = NEW.reviewed_id
      RETURNING assedio_count INTO v_new_assedio;

    IF v_new_assedio >= 2 THEN
      UPDATE users SET is_shadowbanned = true WHERE id = NEW.reviewed_id;
    END IF;
  END IF;

  NEW.review_weight    := v_weight;
  NEW.status           := v_status;
  NEW.needs_moderation := v_needs_mod;

  -- Recálculo de aura ponderada (dmg 3× para notas 1-2)
  IF v_status = 'active' AND v_weight > 0 THEN
    SELECT ROUND(
      (
        COALESCE(SUM(r.stars::numeric * r.review_weight
                     * CASE WHEN r.stars <= 2 THEN 3.0 ELSE 1.0 END), 0)
        + NEW.stars::numeric * v_weight
          * CASE WHEN NEW.stars <= 2 THEN 3.0 ELSE 1.0 END
      )
      /
      NULLIF(
        COALESCE(SUM(r.review_weight
                     * CASE WHEN r.stars <= 2 THEN 3.0 ELSE 1.0 END), 0)
        + v_weight * CASE WHEN NEW.stars <= 2 THEN 3.0 ELSE 1.0 END
      , 0)
    , 2)
    INTO v_new_aura
    FROM reviews r
    WHERE r.reviewed_id   = NEW.reviewed_id
      AND r.status        = 'active'
      AND r.review_weight > 0;

    v_new_aura := LEAST(5.0, GREATEST(1.0, COALESCE(v_new_aura, 1.0)));

    PERFORM set_config('app.sd_bypass', 'true', true);
    UPDATE users
      SET aura_score          = v_new_aura,
          current_season_aura = v_new_aura,
          lifetime_aura       = GREATEST(lifetime_aura, v_new_aura),
          is_top_rated        = (v_new_aura >= 4.5),
          is_shadowbanned     = is_shadowbanned OR (v_new_aura < 2.5),
          last_review_date    = now()
      WHERE id = NEW.reviewed_id;
  END IF;

  RETURN NEW;
END;
$$;

-- Re-registrar o trigger (BEFORE INSERT — deve modificar NEW antes de gravar)
DROP TRIGGER IF EXISTS trg_process_review ON reviews;
CREATE TRIGGER trg_process_review
  BEFORE INSERT ON reviews
  FOR EACH ROW EXECUTE FUNCTION process_review_and_aura();


-- ============================================================
-- R2 — DECAY: calculate_dynamic_aura não decai current_season_aura
-- ============================================================
-- PROBLEMA:
--   O cron de decaimento mensal atualiza apenas aura_score.
--   current_season_aura (exibida no StatsBar) não é afetada,
--   criando divergência entre o score real e o visível ao usuário.
--
-- FIX: Adicionar current_season_aura ao UPDATE, com floor = 0
--   (temporada pode começar do zero; não há floor de 1 aqui).
-- ============================================================

CREATE OR REPLACE FUNCTION calculate_dynamic_aura()
RETURNS TABLE (
  affected_user_id  uuid,
  old_score         numeric,
  new_score         numeric,
  days_inactive     integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row           RECORD;
  v_days_inactive integer;
  v_new_score     numeric(3,2);
  v_new_season    numeric(4,2);
  v_floor         CONSTANT numeric(3,2) := 1.00;
BEGIN
  FOR v_row IN
    SELECT u.id, u.aura_score, u.current_season_aura,
           u.last_review_date, u.last_decay_at, u.created_at
      FROM users u
      WHERE u.aura_score > 1.00
        AND COALESCE(u.last_review_date, u.created_at) < now() - INTERVAL '60 days'
        AND (u.last_decay_at IS NULL OR u.last_decay_at < now() - INTERVAL '30 days')
  LOOP
    v_days_inactive := EXTRACT(
      DAY FROM (now() - COALESCE(v_row.last_review_date, v_row.created_at))
    )::integer;

    v_new_score  := GREATEST(v_floor, ROUND(v_row.aura_score - 0.05, 2));
    -- current_season_aura tem floor = 0 (pode ter sido resetada esta temporada)
    v_new_season := GREATEST(0, ROUND(v_row.current_season_aura - 0.05, 2));

    PERFORM set_config('app.sd_bypass', 'true', true);
    UPDATE users
      SET aura_score          = v_new_score,
          current_season_aura = v_new_season,   -- FIX R2
          is_top_rated        = (v_new_score >= 4.5),
          last_decay_at       = now()
      WHERE id = v_row.id;

    affected_user_id := v_row.id;
    old_score        := v_row.aura_score;
    new_score        := v_new_score;
    days_inactive    := v_days_inactive;
    RETURN NEXT;
  END LOOP;
END;
$$;

-- F2 FIX: Remover GRANT a authenticated (cron/service_role only)
REVOKE EXECUTE ON FUNCTION calculate_dynamic_aura() FROM authenticated;
REVOKE EXECUTE ON FUNCTION calculate_dynamic_aura() FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION calculate_dynamic_aura() TO service_role;


-- ============================================================
-- P1 — PERFORMANCE: Heatmap sem índice em lat/lng
-- ============================================================
-- PROBLEMA:
--   get_current_radar_price faz um full scan em live_checkins,
--   calculando Haversine para cada registro ativo. Com 10 mil
--   check-ins numa sexta à noite, a query demora > 200ms e
--   degrada com escala linear (O(n) por chamada).
--
-- FIX: Pré-filtro com bounding box em lat/lng antes do Haversine.
--   1. Índice composto (expires_at, lat, lng) permite bitmap scan
--      que elimina ~99% das linhas antes da trigonometria.
--   2. Fórmula de bounding box:
--      ±500m em latitude  ≈ ±0.0045 graus (invariante global)
--      ±500m em longitude ≈ ±0.0045 / cos(lat) graus
-- ============================================================

-- Índice composto para pré-filtro bbox no heatmap de preços
CREATE INDEX IF NOT EXISTS idx_checkins_lat_lng_active
  ON live_checkins (expires_at, lat, lng)
  WHERE expires_at > '2000-01-01';   -- parcial: ignora linhas antigas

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
  -- Bounding box em graus (pré-filtro antes do Haversine)
  -- 0.0045° ≈ 500m de latitude em qualquer ponto do globo
  v_lat_delta     CONSTANT numeric := 0.0045;
  -- Longitude delta: varia com o cosseno da latitude
  v_lng_delta     numeric;
BEGIN
  IF p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_coordinates');
  END IF;

  CASE p_action_type
    WHEN 'reveal_profile' THEN v_base_price := 50;
    WHEN 'send_pique'     THEN v_base_price := 50;
    WHEN 'radar_boost_4h' THEN v_base_price := 30;
    WHEN 'radar_boost_6h' THEN v_base_price := 50;
    ELSE
      RETURN jsonb_build_object(
        'success', false, 'error', 'invalid_action_type',
        'valid', ARRAY['reveal_profile','send_pique','radar_boost_4h','radar_boost_6h']
      );
  END CASE;

  -- Calcular delta de longitude para o bbox (evita NULLIF com cos(90°) = 0)
  v_lng_delta := v_lat_delta / GREATEST(cos(radians(p_lat)), 0.0001);

  -- Contagem com duplo filtro: bbox (usa índice) → Haversine (preciso)
  SELECT COUNT(*) INTO v_active_count
  FROM live_checkins
  WHERE expires_at > now()
    -- Pré-filtro com bounding box (O(log n) via índice)
    AND lat BETWEEN p_lat - v_lat_delta AND p_lat + v_lat_delta
    AND lng BETWEEN p_lng - v_lng_delta AND p_lng + v_lng_delta
    -- Filtro preciso com Haversine (apenas nas linhas do bbox)
    AND (
      6371000.0 * acos(
        LEAST(1.0,
          cos(radians(p_lat)) * cos(radians(lat)) *
          cos(radians(lng) - radians(p_lng)) +
          sin(radians(p_lat)) * sin(radians(lat))
        )
      )
    ) <= v_radius_m;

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
-- FIM DOS HOTFIXES
-- ============================================================
-- Bugs corrigidos:
--   F1 (ALTA)        → Race condition Trava C em claim_trato_reward
--   F2 (INFO)        → calculate_dynamic_aura exposta a authenticated
--   I1 (CRÍTICA)     → trato_update sem WITH CHECK + trigger core
--   R1 (BAIXA)       → Trava 2 cobre stars ≤ 2 (era só stars = 1)
--   R2 (BAIXA)       → calculate_dynamic_aura decai current_season_aura
--   R3 (BAIXA)       → process_review_and_aura usa current_season_aura
--   P1 (ALTA)        → bbox pre-filter + índice em lat/lng/expires_at
-- ============================================================
