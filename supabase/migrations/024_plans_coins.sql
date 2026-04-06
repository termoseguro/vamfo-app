-- ============================================================
--  024_plans_coins.sql
--  Sistema de planos pagos e pacotes de Vamfo Coins
-- ============================================================

-- ─────────────────────────────────────────────────────────────
-- 1. Definição dos planos (tabela master — imutável em prod)
-- ─────────────────────────────────────────────────────────────
CREATE TABLE plan_definitions (
  id                       text PRIMARY KEY,           -- 'free' | 'super' | 'max'
  label_pt                 text         NOT NULL,
  price_brl                numeric(8,2),               -- NULL = grátis
  -- Limites de uso
  likes_per_day            integer,                    -- NULL = ilimitado
  ai_messages_per_day      integer      NOT NULL DEFAULT 15,
  ai_personas_unlocked     text[]       NOT NULL DEFAULT '{"a01"}',
  -- Feature flags
  can_see_who_liked        text         NOT NULL DEFAULT 'none'
                             CHECK (can_see_who_liked IN ('none','partial','full')),
  can_undo_swipe           boolean      NOT NULL DEFAULT false,
  can_use_incognito        boolean      NOT NULL DEFAULT false,
  -- Recompensas periódicas
  weekly_free_piques       integer      NOT NULL DEFAULT 0,
  monthly_coins_bonus      integer      NOT NULL DEFAULT 0,
  featured_boosts_per_week integer      NOT NULL DEFAULT 0,
  battle_pass_premium      boolean      NOT NULL DEFAULT false,
  created_at               timestamptz  NOT NULL DEFAULT now()
);

INSERT INTO plan_definitions VALUES
  ('free',  'Free',  NULL,  20,   15, '{"a01"}',             'none',    false, false, 0,  0,  0, false, now()),
  ('super', 'Super', 29.90, NULL, 30, '{"a01","a02"}',       'partial', true,  false, 1,  0,  1, true,  now()),
  ('max',   'Max',   59.90, NULL, 50, '{"a01","a02","a03"}', 'full',    true,  true,  3,  50, 7, true,  now());

-- ─────────────────────────────────────────────────────────────
-- 2. Assinaturas ativas por usuário
-- ─────────────────────────────────────────────────────────────
CREATE TABLE user_subscriptions (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id               text        NOT NULL REFERENCES plan_definitions(id),
  status                text        NOT NULL
                          CHECK (status IN ('active','cancelled','expired','grace_period')),
  current_period_start  timestamptz NOT NULL DEFAULT now(),
  current_period_end    timestamptz NOT NULL,
  revenuecat_id         text        UNIQUE,        -- ID da transação RevenueCat
  store                 text        CHECK (store IN ('app_store','play_store','stripe','admin')),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

-- Garante no máximo 1 assinatura ativa por usuário
CREATE UNIQUE INDEX user_subscriptions_one_active_idx
  ON user_subscriptions(user_id)
  WHERE status IN ('active','grace_period');

-- ─────────────────────────────────────────────────────────────
-- 3. Pacotes de coins disponíveis na loja
-- ─────────────────────────────────────────────────────────────
CREATE TABLE coin_packages (
  id          text        PRIMARY KEY,
  label_pt    text        NOT NULL,
  coins       integer     NOT NULL CHECK (coins > 0),
  price_brl   numeric(8,2) NOT NULL,
  is_featured boolean     NOT NULL DEFAULT false,
  is_active   boolean     NOT NULL DEFAULT true,
  sort_order  integer     NOT NULL DEFAULT 0
);

INSERT INTO coin_packages VALUES
  ('starter', 'Starter',   100,  4.99, false, true, 1),
  ('popular', 'Popular',   300, 12.99, true,  true, 2),
  ('premium', 'Premium',   650, 24.99, false, true, 3),
  ('mega',    'Mega',     1500, 49.99, false, true, 4);

-- ─────────────────────────────────────────────────────────────
-- 4. Histórico de compras de coins (audit trail)
-- ─────────────────────────────────────────────────────────────
CREATE TABLE coin_purchases (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  package_id     text        REFERENCES coin_packages(id),
  coins_granted  integer     NOT NULL CHECK (coins_granted > 0),
  price_brl      numeric(8,2),
  store          text        CHECK (store IN ('app_store','play_store','stripe','admin')),
  transaction_id text        UNIQUE,                   -- ID externo (RevenueCat / Stripe)
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- ─────────────────────────────────────────────────────────────
-- 5. get_user_plan — plano atual do usuário (anon-safe)
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION get_user_plan(p_user_id uuid DEFAULT auth.uid())
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT to_jsonb(pd.*)
  FROM plan_definitions pd
  LEFT JOIN user_subscriptions us
    ON  us.user_id             = p_user_id
    AND us.status              IN ('active', 'grace_period')
    AND us.current_period_end  > now()
  WHERE pd.id = COALESCE(us.plan_id, 'free')
  LIMIT 1;
$$;

-- ─────────────────────────────────────────────────────────────
-- 6. user_has_feature — checagem booleana de feature por plano
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION user_has_feature(p_feature text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE p_feature
    WHEN 'unlimited_likes'     THEN (get_user_plan()->'likes_per_day')     IS NULL
    WHEN 'can_undo_swipe'      THEN (get_user_plan()->>'can_undo_swipe')::boolean
    WHEN 'can_use_incognito'   THEN (get_user_plan()->>'can_use_incognito')::boolean
    WHEN 'battle_pass_premium' THEN (get_user_plan()->>'battle_pass_premium')::boolean
    WHEN 'see_who_liked_full'  THEN (get_user_plan()->>'can_see_who_liked') = 'full'
    WHEN 'see_who_liked_any'   THEN (get_user_plan()->>'can_see_who_liked') IN ('partial','full')
    ELSE false
  END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 7. get_coin_packages — lista para a loja
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION get_coin_packages()
RETURNS SETOF coin_packages
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM coin_packages WHERE is_active = true ORDER BY sort_order;
$$;

-- ─────────────────────────────────────────────────────────────
-- 8. RLS
-- ─────────────────────────────────────────────────────────────
ALTER TABLE plan_definitions    ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_subscriptions  ENABLE ROW LEVEL SECURITY;
ALTER TABLE coin_packages        ENABLE ROW LEVEL SECURITY;
ALTER TABLE coin_purchases       ENABLE ROW LEVEL SECURITY;

CREATE POLICY "plans_public_read"
  ON plan_definitions FOR SELECT USING (true);

CREATE POLICY "packages_public_read"
  ON coin_packages FOR SELECT USING (true);

CREATE POLICY "own_subscription"
  ON user_subscriptions FOR SELECT USING (user_id = auth.uid());

CREATE POLICY "own_purchases"
  ON coin_purchases FOR SELECT USING (user_id = auth.uid());

-- ─────────────────────────────────────────────────────────────
-- 9. Grants
-- ─────────────────────────────────────────────────────────────
GRANT EXECUTE ON FUNCTION get_user_plan(uuid)      TO authenticated;
GRANT EXECUTE ON FUNCTION user_has_feature(text)   TO authenticated;
GRANT EXECUTE ON FUNCTION get_coin_packages()      TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 024_plans_coins.sql
-- plan_definitions: free / super / max
-- user_subscriptions: assinatura ativa por usuário
-- coin_packages: pacotes da loja
-- coin_purchases: histórico de compras
-- ============================================================
