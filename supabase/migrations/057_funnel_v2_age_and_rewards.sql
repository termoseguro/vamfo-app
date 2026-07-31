-- ============================================================
--  057_funnel_v2_age_and_rewards.sql
--  Funil v2 — Auditoria de cadastro (jul-2026)
--
--  ENTREGAS:
--   1. Trava de idade 18+ no banco (trigger em users.birthday).
--      O BirthdayPicker web aceita digitação livre — o max do
--      <input type=date> é só sugestão. Defesa em profundidade.
--   2. reward_profile_completion v2: calcula a completude NO
--      SERVIDOR. A versão anterior confiava no p_completion do
--      client — farmável (rpc com p_completion=100 → 150 coins).
--      A assinatura é mantida por compatibilidade; o parâmetro
--      passa a ser ignorado.
--   3. reward_six_photos: novo marco — 6 fotos = +30 coins.
--      Conta as fotos no servidor; idempotente via reason.
--
--  SAFE TO RE-RUN.
-- ============================================================


-- ────────────────────────────────────────────────────────────
-- 1. Trava de idade: 18+ obrigatório
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION fn_enforce_adult_birthday()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.birthday IS NOT NULL
     AND NEW.birthday > (CURRENT_DATE - INTERVAL '18 years') THEN
    RAISE EXCEPTION 'underage_forbidden'
      USING HINT = 'O VAMFO é exclusivo para maiores de 18 anos.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_adult_birthday ON users;
CREATE TRIGGER trg_enforce_adult_birthday
  BEFORE INSERT OR UPDATE OF birthday ON users
  FOR EACH ROW
  EXECUTE FUNCTION fn_enforce_adult_birthday();


-- ────────────────────────────────────────────────────────────
-- 2. reward_profile_completion v2 — cálculo server-side
--    Espelha os pesos de app/lib/profileOptions.ts
--    (calculateProfileCompletion). Se mudar lá, mudar aqui.
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION calculate_profile_completion_sql(p_user_id uuid)
RETURNS smallint
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  u          users%ROWTYPE;
  v_has_photo boolean;
  v_total    numeric := 0;
BEGIN
  SELECT * INTO u FROM users WHERE id = p_user_id;
  IF NOT FOUND THEN RETURN 0; END IF;

  SELECT EXISTS(SELECT 1 FROM profile_photos WHERE user_id = p_user_id)
    INTO v_has_photo;

  -- Básico (30%) — 4 campos, 7.5 cada
  IF COALESCE(u.name, '')       <> '' THEN v_total := v_total + 7.5; END IF;
  IF COALESCE(u.bio, '')        <> '' THEN v_total := v_total + 7.5; END IF;
  IF COALESCE(u.gender, '')     <> '' THEN v_total := v_total + 7.5; END IF;
  IF COALESCE(u.preference, '') <> '' THEN v_total := v_total + 7.5; END IF;

  -- Intermediário (40%) — 7 campos
  IF u.birthday IS NOT NULL              THEN v_total := v_total + 5.7; END IF;
  IF v_has_photo                         THEN v_total := v_total + 5.7; END IF;
  IF u.height_cm IS NOT NULL             THEN v_total := v_total + 5.7; END IF;
  IF COALESCE(u.city, '')        <> ''   THEN v_total := v_total + 5.7; END IF;
  IF COALESCE(u.job_title, '')   <> ''   THEN v_total := v_total + 5.7; END IF;
  IF COALESCE(u.education, '')   <> ''   THEN v_total := v_total + 5.7; END IF;
  IF COALESCE(u.looking_for, '') <> ''   THEN v_total := v_total + 5.9; END IF;

  -- Completo (30%) — 10 campos, 3 cada
  IF COALESCE(u.zodiac, '')   <> ''                          THEN v_total := v_total + 3; END IF;
  IF COALESCE(u.smoking, '')  <> ''                          THEN v_total := v_total + 3; END IF;
  IF COALESCE(u.drinking, '') <> ''                          THEN v_total := v_total + 3; END IF;
  IF COALESCE(u.exercise, '') <> ''                          THEN v_total := v_total + 3; END IF;
  IF COALESCE(u.pets, '')     <> ''                          THEN v_total := v_total + 3; END IF;
  IF COALESCE(u.kids, '')     <> ''                          THEN v_total := v_total + 3; END IF;
  IF u.languages IS NOT NULL AND array_length(u.languages, 1) > 0 THEN v_total := v_total + 3; END IF;
  IF u.interests IS NOT NULL AND array_length(u.interests, 1) > 0 THEN v_total := v_total + 3; END IF;
  IF COALESCE(u.prompt1_answer, '') <> ''                    THEN v_total := v_total + 3; END IF;
  IF COALESCE(u.prompt2_answer, '') <> ''                    THEN v_total := v_total + 3; END IF;

  RETURN LEAST(100, ROUND(v_total))::smallint;
END;
$$;

CREATE OR REPLACE FUNCTION reward_profile_completion(p_completion smallint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id            uuid := auth.uid();
  v_current_completion smallint;
  v_real_completion    smallint;
  v_reward             integer := 0;
  v_reason             text;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  -- FOR UPDATE: serializa calls concorrentes do mesmo usuário (M1/017)
  SELECT profile_completion INTO v_current_completion
    FROM users WHERE id = v_user_id
    FOR UPDATE;

  -- v2: o parâmetro do client é IGNORADO — o servidor calcula.
  v_real_completion := calculate_profile_completion_sql(v_user_id);

  IF v_real_completion >= 100 AND v_current_completion < 100 THEN
    IF NOT EXISTS (
      SELECT 1 FROM coin_transactions
      WHERE user_id = v_user_id AND reason = 'profile_100'
    ) THEN
      v_reward := 150;
      v_reason := 'profile_100';
    END IF;
  ELSIF v_real_completion >= 70 AND v_current_completion < 70 THEN
    IF NOT EXISTS (
      SELECT 1 FROM coin_transactions
      WHERE user_id = v_user_id AND reason = 'profile_70'
    ) THEN
      v_reward := 50;
      v_reason := 'profile_70';
    END IF;
  END IF;

  PERFORM set_config('app.sd_bypass', 'true', true);
  UPDATE users SET profile_completion = v_real_completion WHERE id = v_user_id;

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
    'completion', v_real_completion,
    'reward',     v_reward
  );
END;
$$;

GRANT EXECUTE ON FUNCTION reward_profile_completion(smallint) TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 3. reward_six_photos — marco de 6 fotos (+30 coins)
--    Conta no servidor (não confia no client). Idempotente.
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION reward_six_photos()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_count   integer;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  SELECT count(*) INTO v_count
    FROM profile_photos WHERE user_id = v_user_id;

  IF v_count < 6 THEN
    RETURN jsonb_build_object('success', true, 'rewarded', false, 'photos', v_count);
  END IF;

  IF EXISTS (
    SELECT 1 FROM coin_transactions
    WHERE user_id = v_user_id AND reason = 'photos_6'
  ) THEN
    RETURN jsonb_build_object('success', true, 'rewarded', false, 'photos', v_count);
  END IF;

  UPDATE wallet
    SET vamfo_coins_balance = vamfo_coins_balance + 30,
        updated_at = now()
    WHERE user_id = v_user_id;

  INSERT INTO coin_transactions (user_id, amount, reason)
    VALUES (v_user_id, 30, 'photos_6');

  RETURN jsonb_build_object('success', true, 'rewarded', true, 'photos', v_count, 'reward', 30);
END;
$$;

GRANT EXECUTE ON FUNCTION reward_six_photos() TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 4. PostgREST: reload schema
-- ────────────────────────────────────────────────────────────

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 057_funnel_v2_age_and_rewards.sql
-- ============================================================
