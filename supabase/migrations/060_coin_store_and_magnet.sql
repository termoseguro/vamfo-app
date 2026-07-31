-- ============================================================
--  060_coin_store_and_magnet.sql
--  Loja de VamfoCoins + Ímã (Fase 4 do roadmap, jul-2026)
--
--  A) LOJA DE COINS
--     credit_coin_purchase: credita um pacote comprado via IAP.
--     SEM GRANT a authenticated — só a edge function credit-coins
--     (service_role) chama, DEPOIS de validar a transação na API
--     do RevenueCat. O client nunca credita coins direto.
--     Idempotente por transaction_id (UNIQUE em coin_purchases).
--
--  B) ÍMÃ (decisão do Rafa: broadcast, NUNCA mira pessoa)
--     Você ativa por 1h (coins) → quem cruzou seu caminho nas
--     últimas 48h (janela de retenção LGPD dos location_logs)
--     recebe push em lote e te vê destacado no Radar.
--     • activate_magnet(): debita via pricing_config, estende
--       janela, dispara pushes (fn_send_push da 037 — engole erro)
--     • get_crossed_paths v2: has_magnet + ímãs primeiro
--     • Custo/duração editáveis no admin (pricing_config)
--
--  SAFE TO RE-RUN.
-- ============================================================


-- ────────────────────────────────────────────────────────────
-- A1. credit_coin_purchase — crédito auditável e idempotente
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION credit_coin_purchase(
  p_user_id        uuid,
  p_package_id     text,
  p_transaction_id text,
  p_store          text DEFAULT 'app_store'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pkg     coin_packages%ROWTYPE;
  v_balance integer;
BEGIN
  IF p_user_id IS NULL OR p_transaction_id IS NULL OR btrim(p_transaction_id) = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_params');
  END IF;

  SELECT * INTO v_pkg FROM coin_packages
    WHERE id = p_package_id AND is_active = true;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'unknown_package');
  END IF;

  -- Idempotência: transaction_id é UNIQUE — replay não credita 2x
  BEGIN
    INSERT INTO coin_purchases (user_id, package_id, coins_granted, price_brl, store, transaction_id)
      VALUES (p_user_id, v_pkg.id, v_pkg.coins, v_pkg.price_brl, p_store, p_transaction_id);
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('success', true, 'already_processed', true);
  END;

  UPDATE wallet
    SET vamfo_coins_balance = vamfo_coins_balance + v_pkg.coins,
        updated_at = now()
    WHERE user_id = p_user_id
    RETURNING vamfo_coins_balance INTO v_balance;

  INSERT INTO coin_transactions (user_id, amount, reason)
    VALUES (p_user_id, v_pkg.coins, 'coin_purchase');

  RETURN jsonb_build_object(
    'success',      true,
    'coins_granted', v_pkg.coins,
    'new_balance',  v_balance
  );
END;
$$;

-- SEM GRANT a authenticated (anti-spoof). service_role tem acesso
-- por padrão — a edge function credit-coins é o único caminho.
REVOKE EXECUTE ON FUNCTION credit_coin_purchase(uuid, text, text, text) FROM authenticated, anon;


-- ────────────────────────────────────────────────────────────
-- B1. Ímã: coluna + preços editáveis no admin
-- ────────────────────────────────────────────────────────────

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS magnet_until timestamptz;

INSERT INTO pricing_config (key, value, label_pt, category) VALUES
  ('magnet_activate',      80, 'Ímã — ativar por 1 hora',        'radar'),
  ('magnet_duration_min',  60, 'Ímã — duração (minutos)',        'radar')
ON CONFLICT (key) DO NOTHING;


-- ────────────────────────────────────────────────────────────
-- B2. activate_magnet — debita, estende, avisa quem cruzou
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION activate_magnet()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid       uuid := auth.uid();
  v_verified  boolean;
  v_cost      integer := pricing_value('magnet_activate', 80);
  v_duration  integer := pricing_value('magnet_duration_min', 60);
  v_balance   integer;
  v_until     timestamptz;
  v_crosser   record;
  v_notified  integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  SELECT is_verified INTO v_verified FROM users WHERE id = v_uid;
  IF NOT COALESCE(v_verified, false) THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_verified');
  END IF;

  -- Carteira: lock canônico anti-TOCTOU (padrão 043)
  SELECT vamfo_coins_balance INTO v_balance
    FROM wallet WHERE user_id = v_uid FOR UPDATE;

  IF v_balance IS NULL OR v_balance < v_cost THEN
    RETURN jsonb_build_object(
      'success', false,
      'error',   'insufficient_coins',
      'balance', COALESCE(v_balance, 0),
      'required', v_cost
    );
  END IF;

  UPDATE wallet
    SET vamfo_coins_balance = vamfo_coins_balance - v_cost,
        updated_at = now()
    WHERE user_id = v_uid;

  INSERT INTO coin_transactions (user_id, amount, reason)
    VALUES (v_uid, -v_cost, 'magnet');

  -- Estende a partir de agora OU da janela ativa (padrão boost M2/017)
  UPDATE users
    SET magnet_until = GREATEST(COALESCE(magnet_until, now()), now())
                       + (v_duration || ' minutes')::interval
    WHERE id = v_uid
    RETURNING magnet_until INTO v_until;

  -- Push em lote para quem cruzou nas últimas 48h (máx 50).
  -- Broadcast anônimo: a notificação NÃO diz quem ativou.
  -- fn_send_push (037) engole exceções — nunca quebra a ativação.
  FOR v_crosser IN
    WITH my_logs AS (
      SELECT lat, lng, logged_at
        FROM location_logs
       WHERE user_id = v_uid
         AND logged_at > now() - interval '48 hours'
    )
    SELECT DISTINCT ol.user_id AS other_id
      FROM my_logs ml
      JOIN location_logs ol
        ON ol.user_id <> v_uid
       AND ol.logged_at > now() - interval '48 hours'
       AND ABS(ol.lat - ml.lat) < 0.003
       AND ABS(ol.lng - ml.lng) < 0.004
       AND ABS(EXTRACT(EPOCH FROM ol.logged_at - ml.logged_at)) < 1800
      JOIN users u ON u.id = ol.user_id
     WHERE u.is_verified = true
       AND u.is_shadowbanned = false
       AND u.is_ai_persona = false
     LIMIT 50
  LOOP
    PERFORM fn_send_push(
      v_crosser.other_id,
      '🧲 Tem Ímã ligado por perto',
      'Alguém que já cruzou seu caminho está no modo Ímã agora. Abre o Radar 👀',
      jsonb_build_object('screen', 'radar')
    );
    v_notified := v_notified + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'success',      true,
    'magnet_until', v_until,
    'new_balance',  v_balance - v_cost,
    'notified',     v_notified
  );
END;
$$;

GRANT EXECUTE ON FUNCTION activate_magnet() TO authenticated;


-- ────────────────────────────────────────────────────────────
-- B3. get_crossed_paths v2 — has_magnet + ímãs primeiro
--     Mesma assinatura/lógica da 042; muda payload e ordenação.
-- ────────────────────────────────────────────────────────────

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
  ORDER BY
    (u.magnet_until IS NOT NULL AND u.magnet_until > now()) DESC,
    c.crossed_at DESC
  LIMIT p_limit;
END;
$$;

GRANT EXECUTE ON FUNCTION get_crossed_paths(numeric, integer, integer) TO authenticated;


-- ────────────────────────────────────────────────────────────
-- B4. magnet_status — estado p/ a UI (custo dinâmico + janela)
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION magnet_status()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'active',       (u.magnet_until IS NOT NULL AND u.magnet_until > now()),
    'magnet_until', u.magnet_until,
    'cost',         pricing_value('magnet_activate', 80),
    'duration_min', pricing_value('magnet_duration_min', 60)
  )
  FROM users u WHERE u.id = auth.uid();
$$;

GRANT EXECUTE ON FUNCTION magnet_status() TO authenticated;


-- ────────────────────────────────────────────────────────────
-- C. PostgREST: reload schema
-- ────────────────────────────────────────────────────────────

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 060_coin_store_and_magnet.sql
-- ============================================================
