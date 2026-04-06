-- ============================================================
-- VAMFO — SECURITY AUDIT FIXES
-- Corrige: C1–C5 (Crítico), M1–M5 (Moderado), B1–B5 (Melhoria)
-- Aplicar após todos os scripts anteriores (001–016).
-- ============================================================


-- ============================================================
-- C1 — GUARD DE COLUNAS SENSÍVEIS EM USERS
-- ============================================================
-- Problema: users_update policy permite que o usuário atualize
-- is_verified, aura_score, is_shadowbanned etc. diretamente via API.
--
-- Solução: BEFORE UPDATE trigger que bloqueia escrita direta
-- nesses campos. Funções SECURITY DEFINER legítimas (que precisam
-- atualizar esses campos) chamam:
--   PERFORM set_config('app.sd_bypass', 'true', true);
-- antes de fazer o UPDATE. O 'true' final limita o efeito à
-- transação atual — é limpo automaticamente ao fim do request.
-- ============================================================

CREATE OR REPLACE FUNCTION fn_guard_user_sensitive_fields()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  -- Funções SECURITY DEFINER internas sinalizam via variável de sessão
  IF current_setting('app.sd_bypass', true) = 'true' THEN
    RETURN NEW;
  END IF;

  -- Campos gerenciados exclusivamente pelo sistema:
  IF NEW.is_verified        IS DISTINCT FROM OLD.is_verified        THEN
    RAISE EXCEPTION 'is_verified: campo gerenciado pelo sistema';
  END IF;
  IF NEW.aura_score          IS DISTINCT FROM OLD.aura_score          THEN
    RAISE EXCEPTION 'aura_score: campo gerenciado pelo sistema';
  END IF;
  IF NEW.is_top_rated        IS DISTINCT FROM OLD.is_top_rated        THEN
    RAISE EXCEPTION 'is_top_rated: campo gerenciado pelo sistema';
  END IF;
  IF NEW.is_shadowbanned     IS DISTINCT FROM OLD.is_shadowbanned     THEN
    RAISE EXCEPTION 'is_shadowbanned: campo gerenciado pelo sistema';
  END IF;
  IF NEW.assedio_count       IS DISTINCT FROM OLD.assedio_count       THEN
    RAISE EXCEPTION 'assedio_count: campo gerenciado pelo sistema';
  END IF;
  IF NEW.current_season_aura IS DISTINCT FROM OLD.current_season_aura THEN
    RAISE EXCEPTION 'current_season_aura: campo gerenciado pelo sistema';
  END IF;
  IF NEW.lifetime_aura       IS DISTINCT FROM OLD.lifetime_aura       THEN
    RAISE EXCEPTION 'lifetime_aura: campo gerenciado pelo sistema';
  END IF;
  IF NEW.last_review_date    IS DISTINCT FROM OLD.last_review_date    THEN
    RAISE EXCEPTION 'last_review_date: campo gerenciado pelo sistema';
  END IF;
  IF NEW.last_decay_at       IS DISTINCT FROM OLD.last_decay_at       THEN
    RAISE EXCEPTION 'last_decay_at: campo gerenciado pelo sistema';
  END IF;
  IF NEW.profile_completion  IS DISTINCT FROM OLD.profile_completion  THEN
    RAISE EXCEPTION 'profile_completion: campo gerenciado pelo sistema';
  END IF;
  IF NEW.name_changes_left   IS DISTINCT FROM OLD.name_changes_left   THEN
    RAISE EXCEPTION 'name_changes_left: campo gerenciado pelo sistema';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_user_fields ON users;
CREATE TRIGGER trg_guard_user_fields
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION fn_guard_user_sensitive_fields();


-- ============================================================
-- C1 + C2 (parcial) — Funções que legitimamente alteram campos
-- protegidos precisam sinalizar app.sd_bypass = 'true'
-- ============================================================

-- fn_on_verification_approved (002_verification.sql)
CREATE OR REPLACE FUNCTION fn_on_verification_approved()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NEW.status = 'approved' AND OLD.status = 'pending' THEN
    NEW.reviewed_at := now();
    PERFORM set_config('app.sd_bypass', 'true', true);
    UPDATE users SET is_verified = true WHERE id = NEW.user_id;
  END IF;
  IF NEW.status = 'rejected' AND OLD.status = 'pending' THEN
    NEW.reviewed_at := now();
  END IF;
  RETURN NEW;
END;
$$;

-- process_review_and_aura (016_aura2_engine.sql) — reescrita completa
-- com sd_bypass + is_red_flag por tags (substituindo fn_set_red_flag)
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

  -- is_red_flag baseado em tags (substitui fn_set_red_flag com threshold errado)
  -- stars <= 3 era o critério antigo; agora usamos a taxonomia de tags
  NEW.is_red_flag := (
    v_is_low_star
    OR EXISTS (
      SELECT 1 FROM unnest(NEW.tags) AS t(slug)
      JOIN review_tags rt ON rt.slug = t.slug AND rt.is_red_flag = true
    )
  );

  -- Stats do reviewer (única query, reutilizada nas Travas 1 e 3)
  SELECT
    COUNT(*)                            AS total,
    COUNT(*) FILTER (WHERE stars <= 2)  AS low_count
  INTO v_reviewer_total, v_reviewer_low
  FROM reviews
  WHERE reviewer_id = NEW.reviewer_id
    AND status != 'rejected';

  -- TRAVA 1 — Maturação: < 5 reviews dadas → peso 0 para notas baixas
  IF v_is_low_star AND v_reviewer_total < 5 THEN
    v_weight := 0.000;
  END IF;

  -- TRAVA 2 — Credibilidade: aura < 3.0 atacando aura > 4.5 com nota 1 → −90%
  IF v_weight > 0 AND NEW.stars = 1 THEN
    SELECT aura_score INTO v_reviewer_aura FROM users WHERE id = NEW.reviewer_id;
    SELECT aura_score INTO v_reviewed_aura FROM users WHERE id = NEW.reviewed_id;
    IF COALESCE(v_reviewer_aura, 0) < 3.0
       AND COALESCE(v_reviewed_aura, 0) > 4.5
    THEN
      v_weight := v_weight * 0.100;
    END IF;
  END IF;

  -- TRAVA 3 — Troll Penalty: > 60% notas baixas (mín. 5 reviews) → peso 0
  IF v_weight > 0
     AND v_reviewer_total >= 5
     AND v_reviewer_low::numeric / v_reviewer_total > 0.60
  THEN
    v_weight := 0.000;
  END IF;

  -- TRAVA 4 — Discrepância: 5⭐ + 1⭐ no mesmo match → quarentena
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

  -- Assédio grave: quarentena + auto-shadowban em 2 reports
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

-- calculate_dynamic_aura (014_aura2.sql) — adiciona sd_bypass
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
  v_floor         CONSTANT numeric(3,2) := 1.00;
BEGIN
  FOR v_row IN
    SELECT u.id, u.aura_score, u.last_review_date, u.last_decay_at, u.created_at
      FROM users u
      WHERE u.aura_score > 1.00
        AND COALESCE(u.last_review_date, u.created_at) < now() - INTERVAL '60 days'
        AND (u.last_decay_at IS NULL OR u.last_decay_at < now() - INTERVAL '30 days')
  LOOP
    v_days_inactive := EXTRACT(
      DAY FROM (now() - COALESCE(v_row.last_review_date, v_row.created_at))
    )::integer;

    v_new_score := GREATEST(v_floor, ROUND(v_row.aura_score - 0.05, 2));

    PERFORM set_config('app.sd_bypass', 'true', true);
    UPDATE users
      SET aura_score   = v_new_score,
          is_top_rated = (v_new_score >= 4.5),
          last_decay_at = now()
      WHERE id = v_row.id;

    affected_user_id := v_row.id;
    old_score        := v_row.aura_score;
    new_score        := v_new_score;
    days_inactive    := v_days_inactive;
    RETURN NEXT;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION calculate_dynamic_aura() TO authenticated;

-- reset_season_rankings (016_aura2_engine.sql) — adiciona sd_bypass
CREATE OR REPLACE FUNCTION reset_season_rankings()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_affected integer;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'unauthorized');
  END IF;

  PERFORM set_config('app.sd_bypass', 'true', true);
  UPDATE users
    SET current_season_aura = 0,
        is_top_rated        = false;

  GET DIAGNOSTICS v_affected = ROW_COUNT;

  RETURN jsonb_build_object(
    'success',        true,
    'users_affected', v_affected,
    'reset_at',       now()
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION reset_season_rankings() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION reset_season_rankings() FROM authenticated;
GRANT  EXECUTE ON FUNCTION reset_season_rankings() TO service_role;

-- change_name (010_change_name.sql) — adiciona sd_bypass + atômico (B4)
CREATE OR REPLACE FUNCTION change_name(p_name text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id    uuid := auth.uid();
  v_clean      text := trim(p_name);
  v_rows       integer;
BEGIN
  IF length(v_clean) < 2 OR length(v_clean) > 50 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_length');
  END IF;

  IF v_clean ~* '(https?://|www\.|\.com|\.net|@)' THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_chars');
  END IF;

  -- UPDATE atômico: decrementa e valida em um único statement
  -- Evita race condition do SELECT + UPDATE separado
  PERFORM set_config('app.sd_bypass', 'true', true);
  UPDATE users
    SET name             = v_clean,
        name_changes_left = name_changes_left - 1
    WHERE id              = v_user_id
      AND is_verified     = false
      AND name_changes_left > 0;

  GET DIAGNOSTICS v_rows = ROW_COUNT;

  IF v_rows = 0 THEN
    -- Descobrir o motivo do bloqueio para retornar erro correto
    IF EXISTS (SELECT 1 FROM users WHERE id = v_user_id AND is_verified = true) THEN
      RETURN jsonb_build_object('success', false, 'error', 'verified_locked');
    END IF;
    RETURN jsonb_build_object('success', false, 'error', 'no_changes_left');
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'changes_left', (SELECT name_changes_left FROM users WHERE id = v_user_id)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION change_name(text) TO authenticated;


-- ============================================================
-- C2 — get_trato_status: verificação de autorização
-- ============================================================
-- Qualquer auth.uid() podia chamar com qualquer match_id e ver
-- os dados (user_requesting, user_accepting, IPs, timestamps).
-- Corrigido: verificamos que o chamador é participante do match.
-- ============================================================

CREATE OR REPLACE FUNCTION get_trato_status(p_match_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  r         o_trato_logs%ROWTYPE;
BEGIN
  -- Verificar que o usuário é participante do match ANTES de ler o trato
  IF NOT EXISTS (
    SELECT 1 FROM matches
    WHERE id = p_match_id
      AND v_user_id IN (user1_id, user2_id)
  ) THEN
    -- Retorna 'none' sem revelar que o match existe
    RETURN jsonb_build_object('status', 'none');
  END IF;

  SELECT * INTO r FROM o_trato_logs
    WHERE match_id = p_match_id
    ORDER BY created_at DESC LIMIT 1;

  IF r.id IS NULL THEN
    RETURN jsonb_build_object('status', 'none');
  END IF;

  RETURN jsonb_build_object(
    'id',               r.id,
    'status',           r.status,
    'user_requesting',  r.user_requesting,
    'user_accepting',   r.user_accepting,
    'accepted_at',      r.accepted_at,
    'expires_at',       r.expires_at,
    'revoked_at',       r.revoked_at,
    'trato_version',    r.trato_version,
    'i_am_requesting',  r.user_requesting = v_user_id
  );
END;
$$;

GRANT EXECUTE ON FUNCTION get_trato_status(uuid) TO authenticated;


-- ============================================================
-- C3 — reveal_radar_profile: correção de IDOR
-- ============================================================
-- Antes: p_like_id e p_liked_user_id eram independentes.
-- Ataque: marcar like de outro usuário como revelado +
--         receber perfil de qualquer pessoa gastando 50 coins.
-- Correção: validar que o like pertence ao caller e aponta
--           para o mesmo p_liked_user_id informado.
-- ============================================================

CREATE OR REPLACE FUNCTION reveal_radar_profile(
  p_liked_user_id uuid,
  p_like_id       uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_balance integer;
  v_profile jsonb;
BEGIN
  -- CORREÇÃO IDOR: garantir que o like pertence ao caller e aponta para o alvo correto
  IF NOT EXISTS (
    SELECT 1 FROM radar_likes
    WHERE id       = p_like_id
      AND liker_id = v_user_id        -- like é meu
      AND liked_id = p_liked_user_id  -- aponta para o usuário informado
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_like');
  END IF;

  -- Verificar saldo com FOR UPDATE (evita race condition de saldo negativo)
  SELECT vamfo_coins_balance INTO v_balance
    FROM wallet WHERE user_id = v_user_id FOR UPDATE;

  IF v_balance IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'wallet_not_found');
  END IF;

  IF v_balance < 50 THEN
    RETURN jsonb_build_object(
      'success',  false,
      'error',    'insufficient_coins',
      'balance',  v_balance,
      'required', 50
    );
  END IF;

  UPDATE wallet
    SET vamfo_coins_balance = vamfo_coins_balance - 50,
        updated_at = now()
    WHERE user_id = v_user_id;

  INSERT INTO coin_transactions (user_id, amount, reason)
    VALUES (v_user_id, -50, 'reveal_profile');

  UPDATE radar_likes SET is_revealed = true WHERE id = p_like_id;

  SELECT jsonb_build_object(
    'id',          u.id,
    'name',        u.name,
    'bio',         u.bio,
    'age',         EXTRACT(YEAR FROM age(u.birthday)),
    'city',        u.city,
    'job_title',   u.job_title,
    'aura_score',  u.aura_score,
    'is_verified', u.is_verified
  ) INTO v_profile
  FROM users u WHERE u.id = p_liked_user_id;

  RETURN jsonb_build_object(
    'success',     true,
    'profile',     v_profile,
    'new_balance', v_balance - 50
  );
END;
$$;

GRANT EXECUTE ON FUNCTION reveal_radar_profile(uuid, uuid) TO authenticated;


-- ============================================================
-- C4 — like_user: race condition no INSERT de matches
-- ============================================================
-- Antes: SELECT match_exists + INSERT separados → two concurrent
--        transactions ambas inserem, segunda falha com unique_violation.
-- Correção: ON CONFLICT (user1_id, user2_id) DO UPDATE elimina
--           o TOCTOU: INSERT é atômico e idempotente.
-- ============================================================

CREATE OR REPLACE FUNCTION like_user(p_liked_id uuid, p_blind boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id         uuid := auth.uid();
  v_is_mutual       boolean;
  v_match_id        uuid;
  v_other_was_blind boolean := false;
  v_blind_mode      boolean;
BEGIN
  IF v_user_id = p_liked_id THEN
    RETURN jsonb_build_object('success', false, 'error', 'cannot_like_self');
  END IF;

  INSERT INTO user_likes (liker_id, liked_id, is_blind)
    VALUES (v_user_id, p_liked_id, p_blind)
    ON CONFLICT (liker_id, liked_id) DO NOTHING;

  SELECT EXISTS(
    SELECT 1 FROM user_likes
    WHERE liker_id = p_liked_id AND liked_id = v_user_id
  ) INTO v_is_mutual;

  IF NOT v_is_mutual THEN
    RETURN jsonb_build_object('success', true, 'is_match', false);
  END IF;

  SELECT COALESCE(is_blind, false) INTO v_other_was_blind
    FROM user_likes WHERE liker_id = p_liked_id AND liked_id = v_user_id;

  v_blind_mode := p_blind OR v_other_was_blind;

  -- CORREÇÃO C4: INSERT atômico com ON CONFLICT
  -- Elimina a race condition do SELECT-then-INSERT anterior.
  -- Se dois likes chegam simultaneamente, um vence o INSERT e o
  -- outro faz o DO UPDATE — ambos retornam o mesmo match_id.
  INSERT INTO matches (user1_id, user2_id, status, blind_mode)
    VALUES (
      LEAST(v_user_id, p_liked_id),
      GREATEST(v_user_id, p_liked_id),
      'vamfo',
      v_blind_mode
    )
    ON CONFLICT (user1_id, user2_id) DO UPDATE
      SET status     = 'vamfo',
          blind_mode = EXCLUDED.blind_mode
    RETURNING id INTO v_match_id;

  RETURN jsonb_build_object(
    'success',    true,
    'is_match',   true,
    'match_id',   v_match_id,
    'blind_mode', v_blind_mode
  );
END;
$$;

GRANT EXECUTE ON FUNCTION like_user(uuid, boolean) TO authenticated;


-- ============================================================
-- C5 — accept_trato: SELECT FOR UPDATE (elimina TOCTOU)
-- ============================================================

CREATE OR REPLACE FUNCTION accept_trato(p_trato_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id  uuid := auth.uid();
  v_status   text;
  v_accepting uuid;
BEGIN
  -- FOR UPDATE serializa transações concorrentes neste trato
  SELECT status, user_accepting INTO v_status, v_accepting
    FROM o_trato_logs WHERE id = p_trato_id
    FOR UPDATE;

  IF v_status IS NULL    THEN RETURN jsonb_build_object('success', false, 'error', 'not_found');      END IF;
  IF v_accepting <> v_user_id THEN RETURN jsonb_build_object('success', false, 'error', 'not_authorized'); END IF;
  IF v_status <> 'pending'    THEN RETURN jsonb_build_object('success', false, 'error', 'invalid_status'); END IF;

  UPDATE o_trato_logs SET status = 'accepted' WHERE id = p_trato_id;

  RETURN jsonb_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION accept_trato(uuid) TO authenticated;


-- ============================================================
-- M1 — reward_profile_completion: FOR UPDATE + idempotência
-- ============================================================
-- Antes: SELECT completion sem lock → dois calls simultâneos
--        creditavam coins duplos para o mesmo threshold.
-- Correção: SELECT FOR UPDATE serializa + checar coin_transactions
--           para garantir idempotência mesmo se a transação repetir.
-- ============================================================

CREATE OR REPLACE FUNCTION reward_profile_completion(p_completion smallint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id            uuid := auth.uid();
  v_current_completion smallint;
  v_reward             integer := 0;
  v_reason             text;
BEGIN
  -- FOR UPDATE: serializa calls concorrentes do mesmo usuário
  SELECT profile_completion INTO v_current_completion
    FROM users WHERE id = v_user_id
    FOR UPDATE;

  IF p_completion >= 100 AND v_current_completion < 100 THEN
    -- Idempotência: só credita se nunca recebeu esta recompensa
    IF NOT EXISTS (
      SELECT 1 FROM coin_transactions
      WHERE user_id = v_user_id AND reason = 'profile_100'
    ) THEN
      v_reward := 150;
      v_reason := 'profile_100';
    END IF;
  ELSIF p_completion >= 70 AND v_current_completion < 70 THEN
    IF NOT EXISTS (
      SELECT 1 FROM coin_transactions
      WHERE user_id = v_user_id AND reason = 'profile_70'
    ) THEN
      v_reward := 50;
      v_reason := 'profile_70';
    END IF;
  END IF;

  PERFORM set_config('app.sd_bypass', 'true', true);
  UPDATE users SET profile_completion = p_completion WHERE id = v_user_id;

  IF v_reward > 0 THEN
    UPDATE wallet
      SET vamfo_coins_balance = vamfo_coins_balance + v_reward,
          updated_at = now()
      WHERE user_id = v_user_id;

    INSERT INTO coin_transactions (user_id, amount, reason)
      VALUES (v_user_id, v_reward, v_reason);
  END IF;

  RETURN jsonb_build_object(
    'success',    true,
    'completion', p_completion,
    'reward',     v_reward,
    'reason',     v_reason
  );
END;
$$;

GRANT EXECUTE ON FUNCTION reward_profile_completion(smallint) TO authenticated;


-- ============================================================
-- M2 — boost_radar_checkin: base correta para expiração
-- ============================================================
-- Antes: expires_at = created_at + N hours
--        → se criado há 2h e boosta 4h = expira em +2h (não +4h)
--        → segundo boost repartiria da criação de novo
-- Correção: expires_at = GREATEST(expires_at, now()) + N hours
--           → sempre adiciona N horas a partir de agora ou da
--              expiração atual, o que for maior
-- ============================================================

CREATE OR REPLACE FUNCTION boost_radar_checkin(
  p_checkin_id uuid,
  p_hours      integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_balance integer;
  v_cost    integer;
  v_reason  text;
BEGIN
  IF p_hours = 4 THEN
    v_cost := 30; v_reason := 'radar_boost_4h';
  ELSIF p_hours = 6 THEN
    v_cost := 50; v_reason := 'radar_boost_6h';
  ELSE
    RETURN jsonb_build_object('success', false, 'error', 'invalid_hours');
  END IF;

  SELECT vamfo_coins_balance INTO v_balance
    FROM wallet WHERE user_id = v_user_id FOR UPDATE;

  IF v_balance < v_cost THEN
    RETURN jsonb_build_object(
      'success',  false,
      'error',    'insufficient_coins',
      'balance',  v_balance,
      'required', v_cost
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM live_checkins
    WHERE id = p_checkin_id AND user_id = v_user_id
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'checkin_not_found');
  END IF;

  UPDATE wallet
    SET vamfo_coins_balance = vamfo_coins_balance - v_cost,
        updated_at = now()
    WHERE user_id = v_user_id;

  INSERT INTO coin_transactions (user_id, amount, reason)
    VALUES (v_user_id, -v_cost, v_reason);

  -- CORREÇÃO M2: base = GREATEST(expires_at atual, now()) + N horas
  -- Garante sempre N horas adicionais independente de quando foi criado
  UPDATE live_checkins
    SET expires_at = GREATEST(expires_at, now()) + (p_hours || ' hours')::interval
    WHERE id = p_checkin_id;

  RETURN jsonb_build_object(
    'success',     true,
    'new_balance', v_balance - v_cost,
    'new_hours',   p_hours
  );
END;
$$;

GRANT EXECUTE ON FUNCTION boost_radar_checkin(uuid, integer) TO authenticated;


-- ============================================================
-- M3 + M4 — get_discovery_profiles: shadowban + side-effect
-- ============================================================
-- M3: is_shadowbanned = false adicionado ao WHERE
-- M4: UPDATE global de availability removido (lazy no CASE WHEN)
-- B1: Haversine calculada uma única vez via CTE lateral
-- ============================================================

DROP FUNCTION IF EXISTS get_discovery_profiles(integer, numeric, numeric, numeric, text);

CREATE OR REPLACE FUNCTION get_discovery_profiles(
  p_limit        integer  DEFAULT 20,
  p_lat          numeric  DEFAULT NULL,
  p_lng          numeric  DEFAULT NULL,
  p_max_km       numeric  DEFAULT 100,
  p_availability text     DEFAULT NULL
)
RETURNS SETOF jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id       uuid := auth.uid();
  v_my_gender     text;
  v_my_preference text;
BEGIN
  SELECT gender::text, preference::text
    INTO v_my_gender, v_my_preference
    FROM users WHERE id = v_user_id;

  RETURN QUERY
  -- CTE lateral calcula Haversine uma única vez por usuário (B1)
  WITH candidates AS (
    SELECT
      u.*,
      CASE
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
      END AS distance_km
    FROM users u
    WHERE u.id          <> v_user_id
      AND u.is_verified  = true
      AND u.is_shadowbanned = false   -- M3: exclui shadowbanned
      AND (v_my_preference = 'other' OR u.gender::text = v_my_preference)
      AND (u.preference::text = 'other' OR u.preference::text = v_my_gender)
      AND NOT EXISTS (SELECT 1 FROM user_likes  WHERE liker_id  = v_user_id AND liked_id  = u.id)
      AND NOT EXISTS (SELECT 1 FROM user_passes WHERE passer_id = v_user_id AND passed_id = u.id)
      AND (p_availability IS NULL OR u.availability_status = p_availability)
  )
  SELECT jsonb_build_object(
    'id',                c.id,
    'name',              c.name,
    'bio',               c.bio,
    'birthday',          c.birthday,
    'city',              c.city,
    'neighborhood',      c.neighborhood,
    'job_title',         c.job_title,
    'height_cm',         c.height_cm,
    'education',         c.education,
    'looking_for',       c.looking_for,
    'aura_score',        c.aura_score,
    'is_top_rated',      c.is_top_rated,
    'interests',         c.interests,
    'prompt1_question',  c.prompt1_question,
    'prompt1_answer',    c.prompt1_answer,
    'prompt2_question',  c.prompt2_question,
    'prompt2_answer',    c.prompt2_answer,
    -- Lazily trata availability expirada sem UPDATE global (M4)
    'availability_status', CASE
        WHEN c.availability_expires_at IS NOT NULL
             AND c.availability_expires_at < now() THEN NULL
        ELSE c.availability_status
      END,
    'distance_km',       c.distance_km   -- calculada uma vez na CTE (B1)
  )
  FROM candidates c
  -- Filtro de distância usa o valor já calculado (sem recalcular)
  WHERE (
    p_lat IS NULL
    OR c.default_lat IS NULL
    OR c.distance_km <= p_max_km
  )
  ORDER BY
    c.is_top_rated DESC,
    (c.availability_status = 'bora_hoje') DESC,
    c.aura_score DESC,
    c.created_at DESC
  LIMIT p_limit;
END;
$$;

GRANT EXECUTE ON FUNCTION get_discovery_profiles(integer, numeric, numeric, numeric, text) TO authenticated;

-- get_vip_profiles: adiciona filtro shadowban (M3)
CREATE OR REPLACE FUNCTION get_vip_profiles(p_limit integer DEFAULT 10)
RETURNS SETOF jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  RETURN QUERY
  SELECT jsonb_build_object(
    'id',           u.id,
    'name',         u.name,
    'aura_score',   u.aura_score,
    'city',         u.city,
    'is_top_rated', u.is_top_rated
  )
  FROM users u
  WHERE u.id              <> v_user_id
    AND u.is_verified      = true
    AND u.is_shadowbanned  = false   -- M3
    AND u.profile_completion >= 50
    AND NOT EXISTS (SELECT 1 FROM user_likes  WHERE liker_id  = v_user_id AND liked_id  = u.id)
    AND NOT EXISTS (SELECT 1 FROM user_passes WHERE passer_id = v_user_id AND passed_id = u.id)
  ORDER BY u.is_top_rated DESC, u.aura_score DESC, u.profile_completion DESC
  LIMIT p_limit;
END;
$$;

GRANT EXECUTE ON FUNCTION get_vip_profiles(integer) TO authenticated;


-- ============================================================
-- M5 — Drop trigger fn_set_red_flag (threshold errado + redundante)
-- ============================================================
-- is_red_flag agora é calculado dentro de process_review_and_aura
-- baseado em tags (is_red_flag = true na review_tags), não em stars <= 3.
-- stars <= 3 era demasiado abrangente (incluía 3 estrelas como "red flag").
-- ============================================================

DROP TRIGGER IF EXISTS trg_review_red_flag ON reviews;
DROP FUNCTION IF EXISTS fn_set_red_flag();


-- ============================================================
-- B2 — Índices faltando em colunas críticas
-- ============================================================

-- Discovery: filtro mais frequente do sistema
CREATE INDEX IF NOT EXISTS idx_users_verified_active
  ON users (is_verified, is_shadowbanned)
  WHERE is_verified = true AND is_shadowbanned = false;

-- propose_trato, discovery, mensagens
CREATE INDEX IF NOT EXISTS idx_matches_status
  ON matches (status);

-- Histórico de transações por usuário
CREATE INDEX IF NOT EXISTS idx_coin_transactions_user
  ON coin_transactions (user_id, created_at DESC);

-- Busca do checkin próprio no radar + checkin ativo de um usuário
CREATE INDEX IF NOT EXISTS idx_checkins_user_active
  ON live_checkins (user_id, expires_at);

-- Moderação: busca de usuários com shadowban ou assédio pendente
CREATE INDEX IF NOT EXISTS idx_users_moderation_queue
  ON users (assedio_count, is_shadowbanned)
  WHERE assedio_count > 0 OR is_shadowbanned = true;


-- ============================================================
-- B3 — GRANTs faltando
-- ============================================================

GRANT EXECUTE ON FUNCTION set_availability(text)          TO authenticated;
GRANT EXECUTE ON FUNCTION reveal_radar_profile(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION boost_radar_checkin(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION reward_profile_completion(smallint) TO authenticated;
GRANT EXECUTE ON FUNCTION get_discovery_profiles(integer, numeric, numeric, numeric, text) TO authenticated;


-- ============================================================
-- B5 — verification_requests: partial unique index correto
-- ============================================================
-- Antes: UNIQUE (user_id, status) — semântica errada, impede
--        múltiplas rejeitadas no histórico de auditoria.
-- Correção: partial index — só uma pendente por vez, múltiplas
--           aprovadas/rejeitadas são permitidas (histórico completo).
-- ============================================================

-- Remove constraint antiga (não pode ser DROP IF EXISTS diretamente em constraint)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'one_pending_per_user'
      AND conrelid = 'verification_requests'::regclass
  ) THEN
    ALTER TABLE verification_requests DROP CONSTRAINT one_pending_per_user;
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_one_pending_verification_per_user
  ON verification_requests (user_id)
  WHERE status = 'pending';


-- Fila de reviews para moderação humana
CREATE INDEX IF NOT EXISTS idx_reviews_moderation_queue
  ON reviews (needs_moderation, status, created_at DESC)
  WHERE needs_moderation = true AND status = 'quarantined';


NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — SECURITY AUDIT FIXES
-- ============================================================
--
-- Resumo das correções aplicadas:
--   C1  users_update bypass → trigger fn_guard_user_sensitive_fields
--       + app.sd_bypass em todas as funções SD que atualizam users
--   C2  get_trato_status → verificação de participação no match
--   C3  reveal_radar_profile → validação IDOR do p_like_id
--   C4  like_user → ON CONFLICT eliminando race condition
--   C5  accept_trato → SELECT FOR UPDATE
--   M1  reward_profile_completion → FOR UPDATE + idempotência
--   M2  boost_radar_checkin → GREATEST(expires_at, now()) como base
--   M3  get_discovery/vip_profiles → filtro is_shadowbanned = false
--   M4  get_discovery_profiles → UPDATE global removido
--   M5  fn_set_red_flag/trg_review_red_flag → dropped
--       is_red_flag agora calculado por tags em process_review_and_aura
--   B1  get_discovery_profiles → CTE lateral: Haversine 1× por linha
--   B2  Índices: users(verified+shadowban), matches(status),
--               coin_transactions(user_id), live_checkins(user_id)
--   B3  GRANTs: 5 funções sem GRANT explícito corrigidas
--   B4  change_name → UPDATE atômico (sem SELECT separado)
--   B5  verification_requests → partial unique index
-- ============================================================
