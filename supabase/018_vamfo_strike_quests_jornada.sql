-- ============================================================
-- VAMFO — FASE 7: Pique + Missões + Jornada (Battle Pass)
-- ============================================================
-- Pré-requisito: migrações 001–017 executadas com sucesso
-- ============================================================

-- ============================================================
-- 1. ALTERAÇÕES EM USERS
-- ============================================================

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS vip_expires_at timestamptz;

COMMENT ON COLUMN users.vip_expires_at IS
  'Data de expiração do Jornada Premium. NULL = free tier.';

-- ============================================================
-- 2. EXPAND COIN_TRANSACTIONS REASON CHECK
-- ============================================================
-- Adiciona os novos valores ao CHECK sem remover os existentes.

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
    'vip_unlock'
  ));

-- ============================================================
-- 3. TABELA: piques
-- ============================================================

CREATE TABLE IF NOT EXISTS piques (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id       uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id       uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount_paid     integer     NOT NULL CHECK (amount_paid IN (30, 50, 100)),
  amount_received integer     NOT NULL DEFAULT 0 CHECK (amount_received >= 0),
  was_vip_target  boolean     NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT no_self_pique CHECK (sender_id <> target_id)
);

ALTER TABLE piques ENABLE ROW LEVEL SECURITY;

-- Remetente vê seus envios
DROP POLICY IF EXISTS piques_select_sender ON piques;
CREATE POLICY piques_select_sender ON piques
  FOR SELECT TO authenticated USING (sender_id = auth.uid());

-- Destinatário vê os piques que recebeu (para notificações)
DROP POLICY IF EXISTS piques_select_target ON piques;
CREATE POLICY piques_select_target ON piques
  FOR SELECT TO authenticated USING (target_id = auth.uid());

-- INSERTs somente via RPC send_pique (SECURITY DEFINER) — sem policy de INSERT

-- ============================================================
-- 4. TABELAS: seasons, quests, quest_progress
-- ============================================================

-- 4a. Temporadas (seasons)
CREATE TABLE IF NOT EXISTS seasons (
  id         serial      PRIMARY KEY,
  name       text        NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  ends_at    timestamptz,
  is_active  boolean     NOT NULL DEFAULT true
);

ALTER TABLE seasons ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS seasons_select ON seasons;
CREATE POLICY seasons_select ON seasons
  FOR SELECT TO authenticated USING (true);

-- Garante no máximo uma temporada ativa
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_season
  ON seasons (is_active) WHERE is_active = true;

-- 4b. Missões (quests)
CREATE TABLE IF NOT EXISTS quests (
  id             serial      PRIMARY KEY,
  slug           text        UNIQUE NOT NULL,
  title_pt       text        NOT NULL,
  description_pt text        NOT NULL,
  action_type    text        NOT NULL,
  target_count   integer     NOT NULL DEFAULT 1 CHECK (target_count > 0),
  xp_reward      integer     NOT NULL DEFAULT 50 CHECK (xp_reward >= 0),
  coin_reward    integer     NOT NULL DEFAULT 0  CHECK (coin_reward >= 0),
  is_repeatable  boolean     NOT NULL DEFAULT false,
  repeat_type    text        CHECK (repeat_type IN ('daily', 'weekly')),
  is_active      boolean     NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT chk_repeatable_has_type
    CHECK (NOT is_repeatable OR repeat_type IS NOT NULL)
);

ALTER TABLE quests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS quests_select ON quests;
CREATE POLICY quests_select ON quests
  FOR SELECT TO authenticated USING (is_active = true);

-- 4c. Progresso de missões (quest_progress)
CREATE TABLE IF NOT EXISTS quest_progress (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  quest_id      integer     NOT NULL REFERENCES quests(id) ON DELETE CASCADE,
  current_count integer     NOT NULL DEFAULT 0 CHECK (current_count >= 0),
  is_completed  boolean     NOT NULL DEFAULT false,
  is_claimed    boolean     NOT NULL DEFAULT false,
  period_key    text,                             -- 'YYYY-MM-DD' / 'YYYY-WNN' / NULL
  completed_at  timestamptz,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE quest_progress ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS qp_select ON quest_progress;
CREATE POLICY qp_select ON quest_progress
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- Unique parcial: NULL != NULL no PostgreSQL — dois índices separados
CREATE UNIQUE INDEX IF NOT EXISTS idx_quest_progress_onetime
  ON quest_progress (user_id, quest_id) WHERE period_key IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_quest_progress_repeatable
  ON quest_progress (user_id, quest_id, period_key) WHERE period_key IS NOT NULL;

-- ============================================================
-- 5. TABELAS: user_jornada, pass_tiers, jornada_claimed
-- ============================================================

-- 5a. Progresso do Battle Pass por temporada
CREATE TABLE IF NOT EXISTS user_jornada (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  season_id    integer     NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  current_xp   integer     NOT NULL DEFAULT 0 CHECK (current_xp >= 0),
  current_tier integer     NOT NULL DEFAULT 0 CHECK (current_tier >= 0),
  is_premium   boolean     NOT NULL DEFAULT false,
  updated_at   timestamptz NOT NULL DEFAULT now(),

  UNIQUE (user_id, season_id)
);

ALTER TABLE user_jornada ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS jornada_select ON user_jornada;
CREATE POLICY jornada_select ON user_jornada
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- 5b. Recompensas por tier do Battle Pass
CREATE TABLE IF NOT EXISTS pass_tiers (
  id              serial  PRIMARY KEY,
  season_id       integer NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  tier            integer NOT NULL CHECK (tier > 0),
  xp_required     integer NOT NULL CHECK (xp_required > 0),
  reward_type     text    NOT NULL CHECK (reward_type IN ('coins', 'vip_days', 'badge', 'boost')),
  reward_value    integer NOT NULL CHECK (reward_value > 0),
  reward_label_pt text    NOT NULL,
  is_premium_only boolean NOT NULL DEFAULT false,

  UNIQUE (season_id, tier)
);

ALTER TABLE pass_tiers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pass_tiers_select ON pass_tiers;
CREATE POLICY pass_tiers_select ON pass_tiers
  FOR SELECT TO authenticated USING (true);

-- 5c. Rastreamento de recompensas resgatadas (anti-double-claim)
CREATE TABLE IF NOT EXISTS jornada_claimed (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  season_id  integer     NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  tier       integer     NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(),

  UNIQUE (user_id, season_id, tier)
);

ALTER TABLE jornada_claimed ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS jornada_claimed_select ON jornada_claimed;
CREATE POLICY jornada_claimed_select ON jornada_claimed
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- ============================================================
-- 6. FUNÇÃO INTERNA: award_jornada_xp
-- Chamada por update_quest_progress. NÃO concedida a authenticated.
-- ============================================================

CREATE OR REPLACE FUNCTION award_jornada_xp(
  p_user_id uuid,
  p_xp      integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_season_id integer;
  v_new_xp    integer;
  v_new_tier  integer;
BEGIN
  IF p_xp <= 0 THEN RETURN; END IF;

  SELECT id INTO v_season_id FROM seasons WHERE is_active = true LIMIT 1;
  IF NOT FOUND THEN RETURN; END IF;

  -- Upsert atômico: cria a linha ou soma XP
  INSERT INTO user_jornada (user_id, season_id, current_xp, current_tier, is_premium)
    VALUES (p_user_id, v_season_id, p_xp, 0, false)
    ON CONFLICT (user_id, season_id) DO UPDATE
      SET current_xp = user_jornada.current_xp + EXCLUDED.current_xp,
          updated_at = now()
  RETURNING current_xp INTO v_new_xp;

  -- Recalcula tier máximo desbloqueado com o novo XP
  SELECT COALESCE(MAX(tier), 0) INTO v_new_tier
    FROM pass_tiers
    WHERE season_id = v_season_id AND xp_required <= v_new_xp;

  UPDATE user_jornada
    SET current_tier = GREATEST(current_tier, v_new_tier)
    WHERE user_id = p_user_id AND season_id = v_season_id;
END;
$$;

-- Sem GRANT a authenticated — chamada apenas por funções SECURITY DEFINER internas

-- ============================================================
-- 7. FUNÇÃO INTERNA: update_quest_progress
-- Anti-forge: não concedida a authenticated.
-- Chamada por triggers nas tabelas de ação e pelo RPC send_pique.
-- ============================================================

CREATE OR REPLACE FUNCTION update_quest_progress(
  p_user_id     uuid,
  p_action_type text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_quest      RECORD;
  v_period_key text;
  v_progress   RECORD;
  v_new_count  integer;
BEGIN
  FOR v_quest IN
    SELECT * FROM quests
    WHERE action_type = p_action_type AND is_active = true
  LOOP
    -- Calcular chave de período para missões repetíveis
    v_period_key := CASE
      WHEN v_quest.repeat_type = 'daily'  THEN to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD')
      WHEN v_quest.repeat_type = 'weekly' THEN to_char(now() AT TIME ZONE 'UTC', 'IYYY-"W"IW')
      ELSE NULL
    END;

    -- Garantir existência da linha antes do FOR UPDATE
    INSERT INTO quest_progress (user_id, quest_id, current_count, period_key)
      VALUES (p_user_id, v_quest.id, 0, v_period_key)
    ON CONFLICT DO NOTHING;

    -- Bloquear linha para serialização de chamadas concorrentes
    SELECT * INTO v_progress
      FROM quest_progress
      WHERE user_id = p_user_id
        AND quest_id = v_quest.id
        AND (
          (v_period_key IS NULL AND period_key IS NULL)
          OR period_key = v_period_key
        )
      FOR UPDATE;

    IF NOT FOUND THEN CONTINUE; END IF;

    -- Missão já recompensada neste período → pular (idempotência)
    IF v_progress.is_claimed THEN CONTINUE; END IF;

    v_new_count := v_progress.current_count + 1;

    IF v_new_count >= v_quest.target_count THEN
      -- Completada: marcar como concluída e recompensada atomicamente
      UPDATE quest_progress
        SET current_count = v_new_count,
            is_completed  = true,
            is_claimed    = true,  -- previne double-reward
            completed_at  = now(),
            updated_at    = now()
        WHERE id = v_progress.id;

      -- Recompensa XP → Jornada
      IF v_quest.xp_reward > 0 THEN
        PERFORM award_jornada_xp(p_user_id, v_quest.xp_reward);
      END IF;

      -- Recompensa moedas
      IF v_quest.coin_reward > 0 THEN
        UPDATE wallet
          SET vamfo_coins_balance = vamfo_coins_balance + v_quest.coin_reward,
              updated_at          = now()
          WHERE user_id = p_user_id;

        INSERT INTO coin_transactions (user_id, amount, reason)
          VALUES (p_user_id, v_quest.coin_reward, 'quest_reward');
      END IF;

    ELSE
      -- Incremento parcial
      UPDATE quest_progress
        SET current_count = v_new_count,
            updated_at    = now()
        WHERE id = v_progress.id;
    END IF;

  END LOOP;
END;
$$;

-- Sem GRANT a authenticated — anti-forge por design

-- ============================================================
-- 8. TRIGGERS DE MISSÃO NAS TABELAS DE AÇÃO
-- ============================================================

-- 8a. user_likes → 'send_like'
CREATE OR REPLACE FUNCTION trg_fn_quest_send_like()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM update_quest_progress(NEW.liker_id, 'send_like');
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS trg_quest_send_like ON user_likes;
CREATE TRIGGER trg_quest_send_like
  AFTER INSERT ON user_likes
  FOR EACH ROW EXECUTE FUNCTION trg_fn_quest_send_like();

-- 8b. matches → 'get_match' (ambos os usuários ganham crédito)
CREATE OR REPLACE FUNCTION trg_fn_quest_get_match()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM update_quest_progress(NEW.user1_id, 'get_match');
  PERFORM update_quest_progress(NEW.user2_id, 'get_match');
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS trg_quest_get_match ON matches;
CREATE TRIGGER trg_quest_get_match
  AFTER INSERT ON matches
  FOR EACH ROW EXECUTE FUNCTION trg_fn_quest_get_match();

-- 8c. o_trato_logs → 'create_trato' (quem solicitou)
CREATE OR REPLACE FUNCTION trg_fn_quest_create_trato()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM update_quest_progress(NEW.user_requesting, 'create_trato');
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS trg_quest_create_trato ON o_trato_logs;
CREATE TRIGGER trg_quest_create_trato
  AFTER INSERT ON o_trato_logs
  FOR EACH ROW EXECUTE FUNCTION trg_fn_quest_create_trato();

-- 8d. reviews → 'give_review'
-- Conta reviews ativas e quarantined (usuário fez a ação; moderação é outra questão)
CREATE OR REPLACE FUNCTION trg_fn_quest_give_review()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status IN ('active', 'quarantined') THEN
    PERFORM update_quest_progress(NEW.reviewer_id, 'give_review');
  END IF;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS trg_quest_give_review ON reviews;
CREATE TRIGGER trg_quest_give_review
  AFTER INSERT ON reviews
  FOR EACH ROW EXECUTE FUNCTION trg_fn_quest_give_review();

-- 8e. live_checkins → 'check_in'
CREATE OR REPLACE FUNCTION trg_fn_quest_check_in()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM update_quest_progress(NEW.user_id, 'check_in');
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS trg_quest_check_in ON live_checkins;
CREATE TRIGGER trg_quest_check_in
  AFTER INSERT ON live_checkins
  FOR EACH ROW EXECUTE FUNCTION trg_fn_quest_check_in();

-- 8f. messages → 'send_message'
CREATE OR REPLACE FUNCTION trg_fn_quest_send_message()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM update_quest_progress(NEW.sender_id, 'send_message');
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS trg_quest_send_message ON messages;
CREATE TRIGGER trg_quest_send_message
  AFTER INSERT ON messages
  FOR EACH ROW EXECUTE FUNCTION trg_fn_quest_send_message();

-- ============================================================
-- 9. RPC: send_pique
-- Debita moedas do remetente e credita 50% ao destinatário VIP
-- (current_season_aura >= 4.50). Se não VIP, moedas são queimadas.
-- ============================================================

CREATE OR REPLACE FUNCTION send_pique(
  p_target_id uuid,
  p_cost      integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sender_id      uuid    := auth.uid();
  v_sender_balance integer;
  v_target_aura    numeric(4,2);
  v_is_vip_target  boolean;
  v_amount_rcv     integer;
  v_pique_id       uuid;
BEGIN
  -- Validações básicas
  IF v_sender_id = p_target_id THEN
    RETURN jsonb_build_object('success', false, 'error', 'no_self_pique');
  END IF;

  IF p_cost NOT IN (30, 50, 100) THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_cost');
  END IF;

  -- Bloquear carteira do remetente (previne TOCTOU)
  SELECT vamfo_coins_balance INTO v_sender_balance
    FROM wallet WHERE user_id = v_sender_id FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'wallet_not_found');
  END IF;

  IF v_sender_balance < p_cost THEN
    RETURN jsonb_build_object('success', false, 'error', 'insufficient_coins',
      'balance', v_sender_balance, 'required', p_cost);
  END IF;

  -- Verificar existência e aura do destinatário (não envia para shadowbanned)
  SELECT current_season_aura INTO v_target_aura
    FROM users WHERE id = p_target_id AND is_shadowbanned = false;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'target_not_found');
  END IF;

  v_is_vip_target := (v_target_aura >= 4.50);
  v_amount_rcv    := CASE WHEN v_is_vip_target THEN (p_cost / 2) ELSE 0 END;

  -- Debitar remetente
  UPDATE wallet
    SET vamfo_coins_balance = vamfo_coins_balance - p_cost,
        updated_at          = now()
    WHERE user_id = v_sender_id;

  INSERT INTO coin_transactions (user_id, amount, reason)
    VALUES (v_sender_id, -p_cost, 'send_pique');

  -- Creditar destinatário VIP (50% do custo)
  IF v_is_vip_target AND v_amount_rcv > 0 THEN
    UPDATE wallet
      SET vamfo_coins_balance = vamfo_coins_balance + v_amount_rcv,
          updated_at          = now()
      WHERE user_id = p_target_id;

    INSERT INTO coin_transactions (user_id, amount, reason)
      VALUES (p_target_id, v_amount_rcv, 'receive_pique');
  END IF;

  -- Registrar pique
  INSERT INTO piques (sender_id, target_id, amount_paid, amount_received, was_vip_target)
    VALUES (v_sender_id, p_target_id, p_cost, v_amount_rcv, v_is_vip_target)
    RETURNING id INTO v_pique_id;

  -- Progressão de missão para o remetente
  PERFORM update_quest_progress(v_sender_id, 'send_pique');

  RETURN jsonb_build_object(
    'success',         true,
    'pique_id',        v_pique_id,
    'amount_paid',     p_cost,
    'amount_received', v_amount_rcv,
    'was_vip_target',  v_is_vip_target
  );
END;
$$;

GRANT EXECUTE ON FUNCTION send_pique(uuid, integer) TO authenticated;

-- ============================================================
-- 10. RPC: claim_pass_reward
-- Resgata a recompensa de um único tier da Jornada.
-- ============================================================

CREATE OR REPLACE FUNCTION claim_pass_reward(p_tier integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id  uuid    := auth.uid();
  v_season_id integer;
  v_jornada  RECORD;
  v_tier_row RECORD;
BEGIN
  SELECT id INTO v_season_id FROM seasons WHERE is_active = true LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'no_active_season');
  END IF;

  -- Bloquear linha para serialização
  SELECT * INTO v_jornada
    FROM user_jornada
    WHERE user_id = v_user_id AND season_id = v_season_id
    FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_started');
  END IF;

  SELECT * INTO v_tier_row
    FROM pass_tiers WHERE season_id = v_season_id AND tier = p_tier;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_tier');
  END IF;

  IF v_jornada.current_xp < v_tier_row.xp_required THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_enough_xp',
      'need', v_tier_row.xp_required, 'have', v_jornada.current_xp);
  END IF;

  IF v_tier_row.is_premium_only AND NOT v_jornada.is_premium THEN
    RETURN jsonb_build_object('success', false, 'error', 'premium_required');
  END IF;

  -- Anti-double-claim: o INSERT falha se já resgatado
  BEGIN
    INSERT INTO jornada_claimed (user_id, season_id, tier)
      VALUES (v_user_id, v_season_id, p_tier);
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('success', false, 'error', 'already_claimed');
  END;

  -- Distribuir recompensa
  IF v_tier_row.reward_type = 'coins' THEN
    UPDATE wallet
      SET vamfo_coins_balance = vamfo_coins_balance + v_tier_row.reward_value,
          updated_at = now()
      WHERE user_id = v_user_id;
    INSERT INTO coin_transactions (user_id, amount, reason)
      VALUES (v_user_id, v_tier_row.reward_value, 'pass_reward');

  ELSIF v_tier_row.reward_type = 'vip_days' THEN
    UPDATE users
      SET vip_expires_at = GREATEST(COALESCE(vip_expires_at, now()), now())
                           + (v_tier_row.reward_value || ' days')::interval
      WHERE id = v_user_id;

  END IF;
  -- 'badge' e 'boost' serão implementados em migração futura

  -- Atualizar tier máximo resgatado
  UPDATE user_jornada
    SET current_tier = GREATEST(current_tier, p_tier),
        updated_at   = now()
    WHERE user_id = v_user_id AND season_id = v_season_id;

  RETURN jsonb_build_object(
    'success',      true,
    'tier',         p_tier,
    'reward_type',  v_tier_row.reward_type,
    'reward_value', v_tier_row.reward_value,
    'reward_label', v_tier_row.reward_label_pt
  );
END;
$$;

GRANT EXECUTE ON FUNCTION claim_pass_reward(integer) TO authenticated;

-- ============================================================
-- 11. RPC: claim_all_pass_rewards
-- Resgata de uma vez todos os tiers disponíveis ainda não resgatados.
-- ============================================================

CREATE OR REPLACE FUNCTION claim_all_pass_rewards()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id   uuid    := auth.uid();
  v_season_id integer;
  v_jornada   RECORD;
  v_tier_row  RECORD;
  v_claimed   integer := 0;
  v_skipped   integer := 0;
BEGIN
  SELECT id INTO v_season_id FROM seasons WHERE is_active = true LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'no_active_season');
  END IF;

  SELECT * INTO v_jornada
    FROM user_jornada
    WHERE user_id = v_user_id AND season_id = v_season_id
    FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_started');
  END IF;

  FOR v_tier_row IN
    SELECT pt.*
      FROM pass_tiers pt
      LEFT JOIN jornada_claimed jc
             ON jc.user_id   = v_user_id
            AND jc.season_id = v_season_id
            AND jc.tier      = pt.tier
      WHERE pt.season_id        = v_season_id
        AND pt.xp_required      <= v_jornada.current_xp
        AND jc.tier              IS NULL   -- ainda não resgatado
        AND (NOT pt.is_premium_only OR v_jornada.is_premium)
      ORDER BY pt.tier
  LOOP
    BEGIN
      INSERT INTO jornada_claimed (user_id, season_id, tier)
        VALUES (v_user_id, v_season_id, v_tier_row.tier);

      IF v_tier_row.reward_type = 'coins' THEN
        UPDATE wallet
          SET vamfo_coins_balance = vamfo_coins_balance + v_tier_row.reward_value,
              updated_at = now()
          WHERE user_id = v_user_id;
        INSERT INTO coin_transactions (user_id, amount, reason)
          VALUES (v_user_id, v_tier_row.reward_value, 'pass_reward');

      ELSIF v_tier_row.reward_type = 'vip_days' THEN
        UPDATE users
          SET vip_expires_at = GREATEST(COALESCE(vip_expires_at, now()), now())
                               + (v_tier_row.reward_value || ' days')::interval
          WHERE id = v_user_id;
      END IF;

      v_claimed := v_claimed + 1;
    EXCEPTION WHEN unique_violation THEN
      v_skipped := v_skipped + 1;
    END;
  END LOOP;

  -- Atualizar tier máximo após todos os resgates
  UPDATE user_jornada
    SET current_tier = COALESCE((
          SELECT MAX(tier) FROM jornada_claimed
          WHERE user_id  = v_user_id
            AND season_id = v_season_id
        ), 0),
        updated_at = now()
    WHERE user_id = v_user_id AND season_id = v_season_id;

  RETURN jsonb_build_object(
    'success', true,
    'claimed', v_claimed,
    'skipped', v_skipped
  );
END;
$$;

GRANT EXECUTE ON FUNCTION claim_all_pass_rewards() TO authenticated;

-- ============================================================
-- 12. RPC: unlock_jornada_premium (service_role only)
-- Chamada por webhook de pagamento. Libera faixa Premium do pass.
-- ============================================================

CREATE OR REPLACE FUNCTION unlock_jornada_premium(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_season_id integer;
BEGIN
  -- authenticated não tem GRANT — segurança por omissão de GRANT
  IF auth.role() = 'authenticated' THEN
    RETURN jsonb_build_object('success', false, 'error', 'forbidden');
  END IF;

  SELECT id INTO v_season_id FROM seasons WHERE is_active = true LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'no_active_season');
  END IF;

  INSERT INTO user_jornada (user_id, season_id, current_xp, current_tier, is_premium)
    VALUES (p_user_id, v_season_id, 0, 0, true)
    ON CONFLICT (user_id, season_id) DO UPDATE
      SET is_premium = true, updated_at = now();

  INSERT INTO coin_transactions (user_id, amount, reason)
    VALUES (p_user_id, 0, 'vip_unlock');

  RETURN jsonb_build_object('success', true, 'season_id', v_season_id);
END;
$$;

-- Sem GRANT a authenticated — service_role tem acesso por padrão

-- ============================================================
-- 13. RPC: start_new_season (service_role only)
-- Encerra a temporada ativa e inicia uma nova.
-- ============================================================

CREATE OR REPLACE FUNCTION start_new_season(
  p_name    text,
  p_ends_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_id integer;
BEGIN
  IF auth.role() = 'authenticated' THEN
    RETURN jsonb_build_object('success', false, 'error', 'forbidden');
  END IF;

  -- Encerrar temporada anterior
  UPDATE seasons SET is_active = false WHERE is_active = true;

  -- Criar nova temporada
  INSERT INTO seasons (name, started_at, ends_at, is_active)
    VALUES (p_name, now(), p_ends_at, true)
    RETURNING id INTO v_new_id;

  RETURN jsonb_build_object('success', true, 'season_id', v_new_id);
END;
$$;

-- Sem GRANT a authenticated

-- ============================================================
-- 14. FUNÇÕES DE CONSULTA
-- ============================================================

-- 14a. get_my_quests: lista missões ativas com progresso do usuário
CREATE OR REPLACE FUNCTION get_my_quests()
RETURNS TABLE (
  quest_id       integer,
  slug           text,
  title_pt       text,
  description_pt text,
  action_type    text,
  target_count   integer,
  current_count  integer,
  xp_reward      integer,
  coin_reward    integer,
  is_repeatable  boolean,
  repeat_type    text,
  is_completed   boolean,
  is_claimed     boolean,
  period_key     text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    q.id,
    q.slug,
    q.title_pt,
    q.description_pt,
    q.action_type,
    q.target_count,
    COALESCE(qp.current_count, 0)   AS current_count,
    q.xp_reward,
    q.coin_reward,
    q.is_repeatable,
    q.repeat_type,
    COALESCE(qp.is_completed, false) AS is_completed,
    COALESCE(qp.is_claimed,   false) AS is_claimed,
    qp.period_key
  FROM quests q
  LEFT JOIN quest_progress qp
    ON  qp.quest_id = q.id
    AND qp.user_id  = auth.uid()
    AND (
      (q.repeat_type IS NULL  AND qp.period_key IS NULL)
      OR (q.repeat_type = 'daily'  AND qp.period_key = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD'))
      OR (q.repeat_type = 'weekly' AND qp.period_key = to_char(now() AT TIME ZONE 'UTC', 'IYYY-"W"IW'))
    )
  WHERE q.is_active = true
  ORDER BY q.is_repeatable ASC, q.id ASC;
$$;

GRANT EXECUTE ON FUNCTION get_my_quests() TO authenticated;

-- 14b. get_my_jornada_status: resumo completo do Battle Pass do usuário
CREATE OR REPLACE FUNCTION get_my_jornada_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid    := auth.uid();
  v_season  RECORD;
  v_jornada RECORD;
  v_tiers   jsonb;
BEGIN
  SELECT * INTO v_season FROM seasons WHERE is_active = true LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'no_active_season');
  END IF;

  SELECT * INTO v_jornada
    FROM user_jornada
    WHERE user_id = v_user_id AND season_id = v_season.id;

  SELECT jsonb_agg(
    jsonb_build_object(
      'tier',            pt.tier,
      'xp_required',     pt.xp_required,
      'reward_type',     pt.reward_type,
      'reward_value',    pt.reward_value,
      'reward_label_pt', pt.reward_label_pt,
      'is_premium_only', pt.is_premium_only,
      'is_unlocked',     (COALESCE(v_jornada.current_xp, 0) >= pt.xp_required),
      'is_claimed',      EXISTS (
        SELECT 1 FROM jornada_claimed jc
        WHERE jc.user_id   = v_user_id
          AND jc.season_id = v_season.id
          AND jc.tier      = pt.tier
      )
    ) ORDER BY pt.tier
  ) INTO v_tiers
  FROM pass_tiers pt
  WHERE pt.season_id = v_season.id;

  RETURN jsonb_build_object(
    'season_id',    v_season.id,
    'season_name',  v_season.name,
    'ends_at',      v_season.ends_at,
    'current_xp',   COALESCE(v_jornada.current_xp,  0),
    'current_tier', COALESCE(v_jornada.current_tier, 0),
    'is_premium',   COALESCE(v_jornada.is_premium,   false),
    'tiers',        COALESCE(v_tiers, '[]'::jsonb)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION get_my_jornada_status() TO authenticated;

-- ============================================================
-- 15. ÍNDICES
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_piques_sender      ON piques (sender_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_piques_target      ON piques (target_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_quest_progress_user ON quest_progress (user_id);
CREATE INDEX IF NOT EXISTS idx_user_jornada_season ON user_jornada (season_id);
CREATE INDEX IF NOT EXISTS idx_jornada_claimed_user ON jornada_claimed (user_id, season_id);
CREATE INDEX IF NOT EXISTS idx_pass_tiers_season   ON pass_tiers (season_id, tier);

-- ============================================================
-- 16. SEED DATA
-- ============================================================

-- 16a. Missões iniciais
INSERT INTO quests (slug, title_pt, description_pt, action_type, target_count, xp_reward, coin_reward, is_repeatable, repeat_type)
VALUES
  -- Únicas
  ('primeiro_like',    'Primeiro Passo',     'Dê seu primeiro like',               'send_like',    1,   50,  0, false, null),
  ('like_10',          'Na Vibe',            'Dê 10 likes',                        'send_like',   10,  100, 10, false, null),
  ('primeiro_match',   'Conexão Real',       'Faça seu primeiro match',            'get_match',    1,  150, 20, false, null),
  ('match_5',          'Imã Humano',         'Faça 5 matches',                     'get_match',    5,  300, 50, false, null),
  ('primeiro_trato',   'Palavra Dada',       'Proponha seu primeiro Trato',        'create_trato', 1,  200, 30, false, null),
  ('primeira_review',  'Voz que Pesa',       'Escreva sua primeira avaliação',     'give_review',  1,  100,  0, false, null),
  ('review_5',         'Crítico Justo',      'Escreva 5 avaliações',               'give_review',  5,  200, 25, false, null),
  ('primeiro_checkin', 'No Radar',           'Faça seu primeiro check-in',         'check_in',     1,   75,  0, false, null),
  ('checkin_5',        'Frequentador',       'Faça 5 check-ins',                   'check_in',     5,  150, 15, false, null),
  ('primeiro_pique',   'Joga o Pique',       'Mande seu primeiro Pique',           'send_pique',   1,  100,  0, false, null),
  ('pique_5',          'Fogo Cruzado',       'Mande 5 Piques',                     'send_pique',   5,  300,  0, false, null),
  ('mensagem_50',      'Conversa de Verdade','Mande 50 mensagens no total',        'send_message',50,  250, 30, false, null),
  -- Diárias
  ('diaria_like',      'Like do Dia',        'Dê 3 likes hoje',                    'send_like',    3,   20,  5, true,  'daily'),
  ('diaria_mensagem',  'Papo do Dia',        'Mande 5 mensagens hoje',             'send_message', 5,   25,  5, true,  'daily'),
  -- Semanais
  ('semanal_checkin',  'Presença Semanal',   'Faça 3 check-ins essa semana',       'check_in',     3,   80, 10, true,  'weekly'),
  ('semanal_match',    'Semana Produtiva',   'Faça 2 matches essa semana',         'get_match',    2,  100, 15, true,  'weekly')
ON CONFLICT (slug) DO NOTHING;

-- 16b. Primeira temporada (90 dias)
INSERT INTO seasons (id, name, started_at, ends_at, is_active)
  VALUES (1, 'Temporada 1: O Começo', now(), now() + INTERVAL '90 days', true)
ON CONFLICT (id) DO NOTHING;

-- 16c. 30 tiers da Temporada 1
-- Free: tiers ímpares | Premium exclusivo: tiers pares
-- XP cumulativo progressivo (acelera no meio, plateau no fim)
INSERT INTO pass_tiers (season_id, tier, xp_required, reward_type, reward_value, reward_label_pt, is_premium_only)
VALUES
  (1,  1,    100, 'coins',     10, '+10 moedas',             false),
  (1,  2,    250, 'coins',     25, '+25 moedas (Premium)',   true),
  (1,  3,    450, 'coins',     15, '+15 moedas',             false),
  (1,  4,    700, 'coins',     40, '+40 moedas (Premium)',   true),
  (1,  5,   1000, 'coins',     25, '+25 moedas',             false),
  (1,  6,   1350, 'vip_days',   3, '+3 dias VIP (Premium)',  true),
  (1,  7,   1750, 'coins',     35, '+35 moedas',             false),
  (1,  8,   2200, 'coins',     60, '+60 moedas (Premium)',   true),
  (1,  9,   2700, 'coins',     50, '+50 moedas',             false),
  (1, 10,   3250, 'vip_days',   7, '+7 dias VIP (Premium)',  true),
  (1, 11,   3850, 'coins',     60, '+60 moedas',             false),
  (1, 12,   4500, 'coins',     80, '+80 moedas (Premium)',   true),
  (1, 13,   5200, 'coins',     70, '+70 moedas',             false),
  (1, 14,   5950, 'coins',    100, '+100 moedas (Premium)',  true),
  (1, 15,   6750, 'coins',     80, '+80 moedas',             false),
  (1, 16,   7600, 'vip_days',  14, '+14 dias VIP (Premium)', true),
  (1, 17,   8500, 'coins',     90, '+90 moedas',             false),
  (1, 18,   9450, 'coins',    120, '+120 moedas (Premium)',  true),
  (1, 19,  10450, 'coins',    100, '+100 moedas',            false),
  (1, 20,  11500, 'coins',    150, '+150 moedas (Premium)',  true),
  (1, 21,  12600, 'coins',    110, '+110 moedas',            false),
  (1, 22,  13750, 'coins',    180, '+180 moedas (Premium)',  true),
  (1, 23,  14950, 'coins',    120, '+120 moedas',            false),
  (1, 24,  16200, 'vip_days',  30, '+30 dias VIP (Premium)', true),
  (1, 25,  17500, 'coins',    140, '+140 moedas',            false),
  (1, 26,  18850, 'coins',    200, '+200 moedas (Premium)',  true),
  (1, 27,  20250, 'coins',    150, '+150 moedas',            false),
  (1, 28,  21700, 'coins',    250, '+250 moedas (Premium)',  true),
  (1, 29,  23200, 'coins',    175, '+175 moedas',            false),
  (1, 30,  24750, 'vip_days',  60, '+60 dias VIP (Premium)', true)
ON CONFLICT (season_id, tier) DO NOTHING;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — FASE 7: Pique + Missões + Jornada
-- ============================================================
