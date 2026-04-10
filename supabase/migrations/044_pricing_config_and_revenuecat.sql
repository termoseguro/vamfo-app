-- ============================================================
--  044_pricing_config_and_revenuecat.sql
--  Fase 5 — Paywall + RevenueCat + Pricing dinamico
--
--  Implementa:
--    1. Relaxa CHECK de coin_transactions.reason (era hardcode)
--    2. Tabela pricing_config (key/value editavel pelo admin)
--    3. Seed dos custos das acoes premium
--    4. RPCs publicas:  get_pricing_config()
--    5. RPCs admin:     admin_update_pricing(),
--                       admin_update_coin_package(),
--                       admin_update_plan_definition()
--    6. Refatora 043: activate_boost / set_passport / undo_last_swipe
--                     leem custo de pricing_config (com fallback seguro)
--    7. RPC sync_subscription_from_revenuecat — chamada apos compra
--                     no SDK pra criar/renovar user_subscriptions e
--                     conceder bonus mensal/semanal
--
--  IMPORTANTE: o preco em R$ das ASSINATURAS (Super, Max) NAO esta
--  aqui. Apple e Google exigem que esses precos sejam configurados em
--  App Store Connect / Google Play Console. RevenueCat le esses valores
--  e o app os exibe via package.product.priceString.
--
--  O que ESTA aqui (editavel pelo admin):
--    • Custo em coins de cada acao (Boost, Passaporte, Rewind, ...)
--    • plan_definitions: limites, piques semanais, bonus mensal
--    • coin_packages: quantidade de coins / featured flag
-- ============================================================

-- ─────────────────────────────────────────────────────────────
-- 1. Relaxa CHECK de coin_transactions.reason
--    Os valores antigos eram hardcoded e bloqueavam novos motivos.
--    Trocamos por um padrao "string nao vazia" — auditoria continua,
--    sem amarra de schema.
-- ─────────────────────────────────────────────────────────────
ALTER TABLE coin_transactions
  DROP CONSTRAINT IF EXISTS coin_transactions_reason_check;

ALTER TABLE coin_transactions
  ADD CONSTRAINT coin_transactions_reason_check
  CHECK (length(reason) > 0 AND length(reason) <= 64);

-- ─────────────────────────────────────────────────────────────
-- 2. pricing_config — fonte unica de verdade pra custos em coins
--    key:   identificador estavel usado pelas RPCs (ex: 'boost_30min')
--    value: custo em coins (integer >= 0)
--    label_pt + category: so pra UI do admin
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS pricing_config (
  key        text PRIMARY KEY,
  value      integer NOT NULL CHECK (value >= 0),
  label_pt   text NOT NULL,
  category   text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES users(id)
);

ALTER TABLE pricing_config ENABLE ROW LEVEL SECURITY;

-- Leitura publica (sem dados sensiveis — so precos)
CREATE POLICY pricing_public_read ON pricing_config
  FOR SELECT USING (true);

-- Insert/Update/Delete: apenas service_role via RPC admin
-- (sem policy = nada por authenticated)

-- ─────────────────────────────────────────────────────────────
-- 3. Seed dos precos atuais
--    Idempotente: ON CONFLICT preserva valores ja editados.
-- ─────────────────────────────────────────────────────────────
INSERT INTO pricing_config (key, value, label_pt, category) VALUES
  -- Pista: Boost (apareco no topo do feed)
  ('boost_30min',       100, 'Boost — 30 minutos',     'pista'),
  ('boost_60min',       180, 'Boost — 60 minutos',     'pista'),
  ('boost_180min',      450, 'Boost — 3 horas',        'pista'),
  -- Pista: Passaporte
  ('passport_24h',       50, 'Passaporte — 24 horas',  'pista'),
  -- Pista: Rewind
  ('rewind',             30, 'Voltar atras (Rewind)',  'pista'),
  -- Radar: revelar perfil borrado
  ('reveal_profile',     50, 'Revelar perfil no Radar', 'radar'),
  -- Radar: estender check-in
  ('radar_boost_4h',     30, 'Boost de Radar — 4h',    'radar'),
  ('radar_boost_6h',     50, 'Boost de Radar — 6h',    'radar'),
  -- Pique
  ('pique_send',         50, 'Enviar Pique',            'pique')
ON CONFLICT (key) DO NOTHING;

-- ─────────────────────────────────────────────────────────────
-- 4. Helpers de leitura (anon-safe)
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION get_pricing_config()
RETURNS SETOF pricing_config
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM pricing_config ORDER BY category, key;
$$;

GRANT EXECUTE ON FUNCTION get_pricing_config() TO authenticated, anon;

-- Helper interno: pega 1 preco com fallback
CREATE OR REPLACE FUNCTION pricing_value(p_key text, p_default integer)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT value FROM pricing_config WHERE key = p_key),
    p_default
  );
$$;

-- ─────────────────────────────────────────────────────────────
-- 5. RPCs admin: editar precos
--    admin_update_pricing — altera 1 entrada do pricing_config
--    admin_update_coin_package — altera 1 pacote (mas NAO o price_brl,
--                                que e gerenciado por App Store / Play)
--    admin_update_plan_definition — altera limites de plano
--
--    OBS: o price_brl em coin_packages e plan_definitions e usado
--    apenas como FALLBACK em web (onde IAP nao funciona) ou pra
--    referencia interna no painel. Em iOS/Android sempre vence o
--    preco vindo do RevenueCat (package.product.priceString).
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_update_pricing(
  p_key   text,
  p_value integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;
  IF p_value < 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'value_negative');
  END IF;

  UPDATE pricing_config
    SET value      = p_value,
        updated_at = now(),
        updated_by = auth.uid()
    WHERE key = p_key;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'key_not_found');
  END IF;

  INSERT INTO admin_actions_log(admin_id, target_user, action, detail)
    VALUES (auth.uid(), NULL, 'update_pricing',
            jsonb_build_object('key', p_key, 'value', p_value));

  RETURN jsonb_build_object('success', true, 'key', p_key, 'value', p_value);
END;
$$;

GRANT EXECUTE ON FUNCTION admin_update_pricing(text, integer) TO authenticated;

CREATE OR REPLACE FUNCTION admin_update_coin_package(
  p_id          text,
  p_label_pt    text,
  p_coins       integer,
  p_price_brl   numeric,
  p_is_featured boolean,
  p_is_active   boolean,
  p_sort_order  integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;
  IF p_coins <= 0 OR p_price_brl < 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_values');
  END IF;

  INSERT INTO coin_packages (id, label_pt, coins, price_brl, is_featured, is_active, sort_order)
    VALUES (p_id, p_label_pt, p_coins, p_price_brl, p_is_featured, p_is_active, p_sort_order)
  ON CONFLICT (id) DO UPDATE
    SET label_pt    = EXCLUDED.label_pt,
        coins       = EXCLUDED.coins,
        price_brl   = EXCLUDED.price_brl,
        is_featured = EXCLUDED.is_featured,
        is_active   = EXCLUDED.is_active,
        sort_order  = EXCLUDED.sort_order;

  INSERT INTO admin_actions_log(admin_id, target_user, action, detail)
    VALUES (auth.uid(), NULL, 'update_coin_package',
            jsonb_build_object('id', p_id, 'coins', p_coins, 'price_brl', p_price_brl));

  RETURN jsonb_build_object('success', true, 'id', p_id);
END;
$$;

GRANT EXECUTE ON FUNCTION admin_update_coin_package(text, text, integer, numeric, boolean, boolean, integer) TO authenticated;

CREATE OR REPLACE FUNCTION admin_update_plan_definition(
  p_id                      text,
  p_label_pt                text,
  p_price_brl               numeric,    -- so referencia (App Store manda)
  p_likes_per_day           integer,    -- NULL = ilimitado
  p_ai_messages_per_day     integer,
  p_can_see_who_liked       text,       -- 'none'|'partial'|'full'
  p_can_undo_swipe          boolean,
  p_can_use_incognito       boolean,
  p_weekly_free_piques      integer,
  p_monthly_coins_bonus     integer,
  p_featured_boosts_per_week integer,
  p_battle_pass_premium     boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;
  IF p_can_see_who_liked NOT IN ('none','partial','full') THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_can_see_who_liked');
  END IF;

  UPDATE plan_definitions
    SET label_pt                 = p_label_pt,
        price_brl                = p_price_brl,
        likes_per_day            = p_likes_per_day,
        ai_messages_per_day      = p_ai_messages_per_day,
        can_see_who_liked        = p_can_see_who_liked,
        can_undo_swipe           = p_can_undo_swipe,
        can_use_incognito        = p_can_use_incognito,
        weekly_free_piques       = p_weekly_free_piques,
        monthly_coins_bonus      = p_monthly_coins_bonus,
        featured_boosts_per_week = p_featured_boosts_per_week,
        battle_pass_premium      = p_battle_pass_premium
    WHERE id = p_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'plan_not_found');
  END IF;

  INSERT INTO admin_actions_log(admin_id, target_user, action, detail)
    VALUES (auth.uid(), NULL, 'update_plan',
            jsonb_build_object('id', p_id));

  RETURN jsonb_build_object('success', true, 'id', p_id);
END;
$$;

GRANT EXECUTE ON FUNCTION admin_update_plan_definition(
  text, text, numeric, integer, integer, text,
  boolean, boolean, integer, integer, integer, boolean
) TO authenticated;

-- ─────────────────────────────────────────────────────────────
-- 6. Refatora as RPCs da 043 pra ler precos do pricing_config
--    com fallback seguro (NUNCA quebra se a key sumir).
-- ─────────────────────────────────────────────────────────────

-- 6a. activate_boost
CREATE OR REPLACE FUNCTION activate_boost(
  p_minutes integer DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid    := auth.uid();
  v_key     text;
  v_default integer;
  v_cost    integer;
  v_balance integer;
  v_expires timestamptz;
BEGIN
  -- Mapeia duracao -> chave + default
  CASE p_minutes
    WHEN 30  THEN v_key := 'boost_30min';  v_default := 100;
    WHEN 60  THEN v_key := 'boost_60min';  v_default := 180;
    WHEN 180 THEN v_key := 'boost_180min'; v_default := 450;
    ELSE
      RETURN jsonb_build_object('success', false, 'error', 'invalid_duration');
  END CASE;

  v_cost := pricing_value(v_key, v_default);

  SELECT vamfo_coins_balance INTO v_balance
    FROM wallet WHERE user_id = v_user_id FOR UPDATE;

  IF v_balance IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'wallet_not_found');
  END IF;

  IF v_balance < v_cost THEN
    RETURN jsonb_build_object(
      'success',  false,
      'error',    'insufficient_coins',
      'balance',  v_balance,
      'required', v_cost
    );
  END IF;

  UPDATE wallet
    SET vamfo_coins_balance = vamfo_coins_balance - v_cost,
        updated_at          = now()
    WHERE user_id = v_user_id;

  INSERT INTO coin_transactions (user_id, amount, reason)
    VALUES (v_user_id, -v_cost, v_key);

  v_expires := GREATEST(
    COALESCE((SELECT boost_expires_at FROM users WHERE id = v_user_id), now()),
    now()
  ) + (p_minutes || ' minutes')::interval;

  UPDATE users SET boost_expires_at = v_expires WHERE id = v_user_id;

  RETURN jsonb_build_object(
    'success',       true,
    'expires_at',    v_expires,
    'cost',          v_cost,
    'balance_after', v_balance - v_cost
  );
END;
$$;

-- 6b. set_passport
CREATE OR REPLACE FUNCTION set_passport(
  p_lat   numeric,
  p_lng   numeric,
  p_label text,
  p_hours integer DEFAULT 24
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id  uuid := auth.uid();
  v_base     integer;
  v_cost     integer;
  v_balance  integer;
  v_expires  timestamptz;
BEGIN
  IF p_lat IS NULL OR p_lng IS NULL
     OR p_lat NOT BETWEEN -90 AND 90
     OR p_lng NOT BETWEEN -180 AND 180 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_coords');
  END IF;

  IF p_hours NOT BETWEEN 1 AND 168 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_duration');
  END IF;

  v_base := pricing_value('passport_24h', 50);
  -- Custo proporcional: minimo = base, escala linear pelo tempo
  v_cost := GREATEST(v_base, CEIL(v_base::numeric * p_hours / 24.0))::integer;

  SELECT vamfo_coins_balance INTO v_balance
    FROM wallet WHERE user_id = v_user_id FOR UPDATE;

  IF v_balance IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'wallet_not_found');
  END IF;

  IF v_balance < v_cost THEN
    RETURN jsonb_build_object(
      'success',  false,
      'error',    'insufficient_coins',
      'balance',  v_balance,
      'required', v_cost
    );
  END IF;

  UPDATE wallet
    SET vamfo_coins_balance = vamfo_coins_balance - v_cost,
        updated_at          = now()
    WHERE user_id = v_user_id;

  INSERT INTO coin_transactions (user_id, amount, reason)
    VALUES (v_user_id, -v_cost, 'passport_24h');

  v_expires := now() + (p_hours || ' hours')::interval;

  UPDATE users
    SET passport_lat        = p_lat,
        passport_lng        = p_lng,
        passport_label      = p_label,
        passport_expires_at = v_expires
    WHERE id = v_user_id;

  RETURN jsonb_build_object(
    'success',       true,
    'label',         p_label,
    'expires_at',    v_expires,
    'cost',          v_cost,
    'balance_after', v_balance - v_cost
  );
END;
$$;

-- 6c. undo_last_swipe
CREATE OR REPLACE FUNCTION undo_last_swipe()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id  uuid := auth.uid();
  v_like     record;
  v_pass     record;
  v_kind     text;
  v_target   uuid;
  v_balance  integer;
  v_cost     integer;
  v_free     boolean;
  v_match_id uuid;
BEGIN
  v_free := COALESCE(user_has_feature('can_undo_swipe'), false);
  v_cost := pricing_value('rewind', 30);

  SELECT id, liked_id AS target, created_at INTO v_like
    FROM user_likes WHERE liker_id = v_user_id
    ORDER BY created_at DESC LIMIT 1;

  SELECT id, passed_id AS target, created_at INTO v_pass
    FROM user_passes WHERE passer_id = v_user_id
    ORDER BY created_at DESC LIMIT 1;

  IF v_like.id IS NULL AND v_pass.id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'nothing_to_undo');
  END IF;

  IF v_like.id IS NOT NULL
     AND (v_pass.id IS NULL OR v_like.created_at > v_pass.created_at) THEN
    v_kind := 'like'; v_target := v_like.target;
  ELSE
    v_kind := 'pass'; v_target := v_pass.target;
  END IF;

  IF v_kind = 'like' THEN
    SELECT id INTO v_match_id FROM matches
     WHERE (user1_id = v_user_id AND user2_id = v_target)
        OR (user1_id = v_target  AND user2_id = v_user_id)
     LIMIT 1;
    IF v_match_id IS NOT NULL THEN
      RETURN jsonb_build_object('success', false, 'error', 'match_already_created', 'match_id', v_match_id);
    END IF;
  END IF;

  IF NOT v_free THEN
    SELECT vamfo_coins_balance INTO v_balance
      FROM wallet WHERE user_id = v_user_id FOR UPDATE;
    IF v_balance IS NULL THEN
      RETURN jsonb_build_object('success', false, 'error', 'wallet_not_found');
    END IF;
    IF v_balance < v_cost THEN
      RETURN jsonb_build_object('success', false, 'error', 'insufficient_coins', 'balance', v_balance, 'required', v_cost);
    END IF;

    UPDATE wallet
      SET vamfo_coins_balance = vamfo_coins_balance - v_cost,
          updated_at          = now()
      WHERE user_id = v_user_id;

    INSERT INTO coin_transactions (user_id, amount, reason)
      VALUES (v_user_id, -v_cost, 'rewind');
  END IF;

  IF v_kind = 'like' THEN
    DELETE FROM user_likes WHERE id = v_like.id;
  ELSE
    DELETE FROM user_passes WHERE id = v_pass.id;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'kind',    v_kind,
    'user_id', v_target,
    'free',    v_free,
    'cost',    CASE WHEN v_free THEN 0 ELSE v_cost END
  );
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 7. sync_subscription_from_revenuecat
--    Chamada pelo client logo apos Purchases.purchasePackage().
--    Faz upsert em user_subscriptions e concede bonus do plano:
--      • monthly_coins_bonus      → +X coins
--      • weekly_free_piques       → grant via wallet (futuro)
--      • featured_boosts_per_week → grant boost gratis (futuro)
--
--    Idempotente por revenuecat_id (UNIQUE).
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION sync_subscription_from_revenuecat(
  p_plan_id        text,           -- 'super' | 'max' (entitlement → plan)
  p_revenuecat_id  text,           -- transaction id da compra
  p_store          text,           -- 'app_store' | 'play_store'
  p_period_end     timestamptz     -- expiresDate vindo do RevenueCat
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id   uuid := auth.uid();
  v_existing  uuid;
  v_plan      record;
  v_first_time boolean := false;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  IF p_plan_id NOT IN ('super', 'max') THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_plan');
  END IF;

  IF p_store NOT IN ('app_store','play_store','stripe') THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_store');
  END IF;

  -- Carrega o plano (pra saber bonus)
  SELECT * INTO v_plan FROM plan_definitions WHERE id = p_plan_id;
  IF v_plan IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'plan_definition_missing');
  END IF;

  -- Ja existe registro com esse revenuecat_id? (idempotencia)
  SELECT id INTO v_existing
    FROM user_subscriptions
    WHERE revenuecat_id = p_revenuecat_id;

  IF v_existing IS NOT NULL THEN
    -- Renovacao silenciosa: estende periodo, sem bonus duplicado
    UPDATE user_subscriptions
      SET status              = 'active',
          current_period_end  = p_period_end,
          updated_at          = now()
      WHERE id = v_existing;
    RETURN jsonb_build_object('success', true, 'renewed', true);
  END IF;

  -- Cancela qualquer assinatura ativa anterior do mesmo user
  UPDATE user_subscriptions
    SET status     = 'cancelled',
        updated_at = now()
    WHERE user_id = v_user_id
      AND status  IN ('active','grace_period');

  -- Insere a nova
  INSERT INTO user_subscriptions
    (user_id, plan_id, status, current_period_start, current_period_end, revenuecat_id, store)
  VALUES
    (v_user_id, p_plan_id, 'active', now(), p_period_end, p_revenuecat_id, p_store);

  v_first_time := true;

  -- Bonus mensal de coins (so na primeira compra do ciclo)
  IF v_plan.monthly_coins_bonus > 0 THEN
    UPDATE wallet
      SET vamfo_coins_balance = vamfo_coins_balance + v_plan.monthly_coins_bonus,
          updated_at          = now()
      WHERE user_id = v_user_id;

    INSERT INTO coin_transactions (user_id, amount, reason)
      VALUES (v_user_id, v_plan.monthly_coins_bonus, 'subscription_bonus');
  END IF;

  RETURN jsonb_build_object(
    'success',     true,
    'first_time',  v_first_time,
    'plan',        p_plan_id,
    'expires_at',  p_period_end,
    'coins_bonus', v_plan.monthly_coins_bonus
  );
END;
$$;

GRANT EXECUTE ON FUNCTION sync_subscription_from_revenuecat(text, text, text, timestamptz) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 044_pricing_config_and_revenuecat.sql
--
-- Resultado:
--   • coin_transactions.reason: aceita qualquer string <= 64 chars
--   • pricing_config: tabela editavel pelo admin (custos em coins)
--   • get_pricing_config(): leitura publica
--   • admin_update_pricing/coin_package/plan_definition: edicao admin
--   • activate_boost / set_passport / undo_last_swipe: leem custo
--     do pricing_config (com fallback seguro)
--   • sync_subscription_from_revenuecat: chamada pelo client apos
--     compra IAP — cria/renova subscription + concede bonus
-- ============================================================
