-- ============================================================
--  043_premium_powers.sql
--  Fase 4 — Os Poderes Platinum (estilo Tinder Platinum)
--
--  Implementa:
--    1. Colunas em users: boost_expires_at, passport_*
--    2. RPC activate_boost — prioridade no feed por X minutos
--    3. RPC set_passport / clear_passport — spoof de localização
--    4. RPC undo_last_swipe — desfaz like/pass mais recente
--    5. get_discovery_profiles atualizado com:
--         • Boost no topo do ORDER BY
--         • Passport como origem efetiva (substitui p_lat/p_lng)
--
--  Economia:
--    • Boost 30 min  → 100 coins (gratis: super/max ate 1/dia, futuro)
--    • Passport 24h  → 50 coins  (gratis: max plan, futuro)
--    • Rewind        → 30 coins  (gratis: planos com can_undo_swipe)
--
--  Saldo insuficiente: RPC retorna {success:false, error:'insufficient_coins',
--    balance, required} — o front decide redirecionar pro paywall.
-- ============================================================

-- ─────────────────────────────────────────────────────────────
-- 1. Colunas premium em users
-- ─────────────────────────────────────────────────────────────
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS boost_expires_at    timestamptz,
  ADD COLUMN IF NOT EXISTS passport_lat        numeric(9,6),
  ADD COLUMN IF NOT EXISTS passport_lng        numeric(9,6),
  ADD COLUMN IF NOT EXISTS passport_label      text,
  ADD COLUMN IF NOT EXISTS passport_expires_at timestamptz;

-- Index parcial: o ORDER BY no discovery filtra por boost ativo,
-- entao um indice so dos linhas com boost vivo da o melhor custo.
CREATE INDEX IF NOT EXISTS idx_users_boost_active
  ON users (boost_expires_at)
  WHERE boost_expires_at IS NOT NULL;

-- ─────────────────────────────────────────────────────────────
-- 2. activate_boost — prioridade no topo do feed por X minutos
--    Custo padrao: 100 coins por 30 min.
--    Retorna:
--      { success:true,  expires_at, balance_after }
--      { success:false, error:'insufficient_coins', balance, required }
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION activate_boost(
  p_minutes integer DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id  uuid    := auth.uid();
  v_cost     integer;
  v_balance  integer;
  v_expires  timestamptz;
BEGIN
  -- Tabela de precos por duracao (escalavel)
  v_cost := CASE p_minutes
              WHEN 30  THEN 100
              WHEN 60  THEN 180
              WHEN 180 THEN 450
              ELSE NULL
            END;

  IF v_cost IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_duration');
  END IF;

  -- Lock no saldo (FOR UPDATE) — evita gasto duplicado em race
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

  -- Debita
  UPDATE wallet
    SET vamfo_coins_balance = vamfo_coins_balance - v_cost,
        updated_at          = now()
    WHERE user_id = v_user_id;

  INSERT INTO coin_transactions (user_id, amount, reason)
    VALUES (v_user_id, -v_cost, 'boost_' || p_minutes || 'min');

  -- Se ja tem boost ativo, ESTENDE a partir do fim atual.
  -- Caso contrario, comeca agora.
  v_expires := GREATEST(
    COALESCE((SELECT boost_expires_at FROM users WHERE id = v_user_id), now()),
    now()
  ) + (p_minutes || ' minutes')::interval;

  UPDATE users
    SET boost_expires_at = v_expires
    WHERE id = v_user_id;

  RETURN jsonb_build_object(
    'success',       true,
    'expires_at',    v_expires,
    'balance_after', v_balance - v_cost
  );
END;
$$;

GRANT EXECUTE ON FUNCTION activate_boost(integer) TO authenticated;

-- ─────────────────────────────────────────────────────────────
-- 3. set_passport — spoof de localizacao por X horas
--    Custo padrao: 50 coins por 24h. Maximo 7 dias.
-- ─────────────────────────────────────────────────────────────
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
  v_user_id uuid    := auth.uid();
  v_cost    integer;
  v_balance integer;
  v_expires timestamptz;
BEGIN
  -- Sanitiza coordenadas
  IF p_lat IS NULL OR p_lng IS NULL
     OR p_lat NOT BETWEEN -90 AND 90
     OR p_lng NOT BETWEEN -180 AND 180 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_coords');
  END IF;

  IF p_hours NOT BETWEEN 1 AND 168 THEN  -- max 7 dias
    RETURN jsonb_build_object('success', false, 'error', 'invalid_duration');
  END IF;

  -- Preco escalonado: 50 coins / 24h, proporcional
  v_cost := GREATEST(50, CEIL(50.0 * p_hours / 24.0))::integer;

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

  -- Debita
  UPDATE wallet
    SET vamfo_coins_balance = vamfo_coins_balance - v_cost,
        updated_at          = now()
    WHERE user_id = v_user_id;

  INSERT INTO coin_transactions (user_id, amount, reason)
    VALUES (v_user_id, -v_cost, 'passport_' || p_hours || 'h');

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
    'balance_after', v_balance - v_cost
  );
END;
$$;

GRANT EXECUTE ON FUNCTION set_passport(numeric, numeric, text, integer) TO authenticated;

-- ─────────────────────────────────────────────────────────────
-- 4. clear_passport — volta a usar localizacao real (sem custo)
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION clear_passport()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE users
    SET passport_lat        = NULL,
        passport_lng        = NULL,
        passport_label      = NULL,
        passport_expires_at = NULL
    WHERE id = auth.uid();

  RETURN jsonb_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION clear_passport() TO authenticated;

-- ─────────────────────────────────────────────────────────────
-- 5. undo_last_swipe — desfaz o ultimo like/pass
--
--    Logica:
--      • Pega o registro mais recente entre user_likes (proprios) e
--        user_passes (proprios) do usuario logado.
--      • Se o ultimo foi um LIKE que ja gerou MATCH → bloqueia
--        (rewind nao destroi conversas, padrao Tinder).
--      • Se gratis (plano com can_undo_swipe) → nao cobra.
--      • Caso contrario → debita 30 coins. Se nao tiver, retorna
--        insufficient_coins (front redireciona pro paywall).
--      • Apaga o registro (e o match orfao se nao deu mutual ainda).
--      • Retorna o user_id desfeito (front re-insere no topo).
-- ─────────────────────────────────────────────────────────────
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
  v_when     timestamptz;
  v_balance  integer;
  v_cost     integer := 30;
  v_free     boolean;
  v_match_id uuid;
BEGIN
  -- 1. Plano premium — pode ter rewind gratis
  v_free := COALESCE(user_has_feature('can_undo_swipe'), false);

  -- 2. Mais recente entre likes e passes
  SELECT id, liked_id AS target, created_at
    INTO v_like
    FROM user_likes
   WHERE liker_id = v_user_id
   ORDER BY created_at DESC
   LIMIT 1;

  SELECT id, passed_id AS target, created_at
    INTO v_pass
    FROM user_passes
   WHERE passer_id = v_user_id
   ORDER BY created_at DESC
   LIMIT 1;

  IF v_like.id IS NULL AND v_pass.id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'nothing_to_undo');
  END IF;

  IF v_like.id IS NOT NULL
     AND (v_pass.id IS NULL OR v_like.created_at > v_pass.created_at) THEN
    v_kind   := 'like';
    v_target := v_like.target;
    v_when   := v_like.created_at;
  ELSE
    v_kind   := 'pass';
    v_target := v_pass.target;
    v_when   := v_pass.created_at;
  END IF;

  -- 3. Bloqueia rewind se ja virou match (preserva conversas)
  IF v_kind = 'like' THEN
    SELECT id INTO v_match_id
      FROM matches
     WHERE (user1_id = v_user_id AND user2_id = v_target)
        OR (user1_id = v_target  AND user2_id = v_user_id)
     LIMIT 1;

    IF v_match_id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'success', false,
        'error',   'match_already_created',
        'match_id', v_match_id
      );
    END IF;
  END IF;

  -- 4. Cobra coins se nao for premium
  IF NOT v_free THEN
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
      VALUES (v_user_id, -v_cost, 'rewind');
  END IF;

  -- 5. Apaga o registro do swipe
  IF v_kind = 'like' THEN
    DELETE FROM user_likes WHERE id = v_like.id;
  ELSE
    DELETE FROM user_passes WHERE id = v_pass.id;
  END IF;

  RETURN jsonb_build_object(
    'success',  true,
    'kind',     v_kind,
    'user_id',  v_target,
    'free',     v_free,
    'cost',     CASE WHEN v_free THEN 0 ELSE v_cost END
  );
END;
$$;

GRANT EXECUTE ON FUNCTION undo_last_swipe() TO authenticated;

-- ─────────────────────────────────────────────────────────────
-- 6. get_discovery_profiles — V2 com boost prioritario + passport
--
--    Mudancas vs 039:
--      A. Le passport_lat/lng do usuario logado. Se ativo, USA esses
--         valores como origem (ignora p_lat/p_lng do client).
--      B. Adiciona is_boosted no JSON (ja util pro front mostrar selo).
--      C. ORDER BY: usuarios com boost vivo aparecem PRIMEIRO,
--         antes de "online recente", "top rated", etc.
-- ─────────────────────────────────────────────────────────────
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

  -- Passport ativo? Se sim, sobrescreve a origem.
  SELECT
    CASE WHEN passport_expires_at > now() THEN passport_lat   ELSE NULL END,
    CASE WHEN passport_expires_at > now() THEN passport_lng   ELSE NULL END,
    CASE WHEN passport_expires_at > now() THEN passport_label ELSE NULL END
    INTO v_eff_lat, v_eff_lng, v_passport_label
    FROM users WHERE id = v_user_id;

  -- Fallback: usa o que veio do client
  IF v_eff_lat IS NULL THEN v_eff_lat := p_lat; END IF;
  IF v_eff_lng IS NULL THEN v_eff_lng := p_lng; END IF;

  RETURN QUERY
  WITH candidates AS (
    SELECT
      u.*,
      au.last_sign_in_at,
      (au.last_sign_in_at > now() - interval '24 hours') AS is_recently_active,
      (u.boost_expires_at IS NOT NULL AND u.boost_expires_at > now()) AS is_boosted,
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
    'origin_label',        v_passport_label   -- NULL se nao tem passport
  )
  FROM candidates c
  WHERE (
    v_eff_lat IS NULL
    OR c.default_lat IS NULL
    OR c.distance_km <= p_max_km
  )
  ORDER BY
    -- 0. BOOST: usuarios com boost vivo SEMPRE no topo
    c.is_boosted DESC,
    -- 1. Online nas ultimas 24h
    c.is_recently_active DESC,
    -- 2. Top rated
    c.is_top_rated DESC,
    -- 3. Disponivel hoje
    (c.availability_status = 'bora_hoje') DESC,
    -- 4. Aura score
    c.aura_score DESC,
    -- 5. Shuffle leve
    (c.aura_score * 0.7 + random() * 0.3) DESC
  LIMIT p_limit;
END;
$$;

GRANT EXECUTE ON FUNCTION get_discovery_profiles(integer, numeric, numeric, numeric, text) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 043_premium_powers.sql
--
-- Resultado:
--   • users.boost_expires_at      — janela de prioridade no feed
--   • users.passport_*            — origem alternativa de busca
--   • activate_boost(p_minutes)   — debita coins, marca boost
--   • set_passport(lat,lng,...)   — debita coins, marca passport
--   • clear_passport()            — limpa (gratis)
--   • undo_last_swipe()           — desfaz like/pass (gratis se premium)
--   • get_discovery_profiles      — V2: boost no topo + passport como origem
--
-- Erros padronizados (todos retornam jsonb):
--   { success:false, error:'insufficient_coins', balance, required }
--   { success:false, error:'invalid_duration' }
--   { success:false, error:'invalid_coords' }
--   { success:false, error:'wallet_not_found' }
--   { success:false, error:'nothing_to_undo' }
--   { success:false, error:'match_already_created', match_id }
-- ============================================================
