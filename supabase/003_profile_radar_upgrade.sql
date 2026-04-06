-- ============================================================
-- VAMFO - Upgrade: Perfil Completo + Fotos + Radar Monetizado
-- Executar no SQL Editor do Supabase
-- ============================================================

-- ============================================================
-- 1. NOVOS CAMPOS NO PERFIL (users)
-- ============================================================

ALTER TABLE users
  ADD COLUMN birthday       date,
  ADD COLUMN height_cm      smallint CHECK (height_cm BETWEEN 100 AND 250),
  ADD COLUMN city            text CHECK (char_length(city) <= 100),
  ADD COLUMN job_title       text CHECK (char_length(job_title) <= 100),
  ADD COLUMN education       text CHECK (education IN (
    'ensino_medio', 'superior_incompleto', 'superior', 'pos_graduacao', 'mestrado', 'doutorado'
  )),
  ADD COLUMN looking_for     text CHECK (looking_for IN (
    'serious', 'casual', 'friendship', 'not_sure'
  )),
  ADD COLUMN zodiac          text CHECK (zodiac IN (
    'aries', 'touro', 'gemeos', 'cancer', 'leao', 'virgem',
    'libra', 'escorpiao', 'sagitario', 'capricornio', 'aquario', 'peixes'
  )),
  ADD COLUMN smoking         text CHECK (smoking IN ('never', 'sometimes', 'often')),
  ADD COLUMN drinking        text CHECK (drinking IN ('never', 'socially', 'often')),
  ADD COLUMN exercise        text CHECK (exercise IN ('never', 'sometimes', 'regularly', 'daily')),
  ADD COLUMN pets            text CHECK (pets IN ('dog', 'cat', 'both', 'other', 'none')),
  ADD COLUMN kids            text CHECK (kids IN (
    'have_want_more', 'have_done', 'want', 'dont_want', 'maybe'
  )),
  ADD COLUMN languages       text[] DEFAULT '{}',
  ADD COLUMN interests       text[] DEFAULT '{}',
  ADD COLUMN prompt1_question text CHECK (char_length(prompt1_question) <= 100),
  ADD COLUMN prompt1_answer   text CHECK (char_length(prompt1_answer) <= 300),
  ADD COLUMN prompt2_question text CHECK (char_length(prompt2_question) <= 100),
  ADD COLUMN prompt2_answer   text CHECK (char_length(prompt2_answer) <= 300),
  ADD COLUMN profile_completion smallint NOT NULL DEFAULT 0
             CHECK (profile_completion BETWEEN 0 AND 100);

-- ============================================================
-- 2. TABELA DE FOTOS DO PERFIL
-- ============================================================

CREATE TABLE profile_photos (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  photo_path text NOT NULL,
  position   smallint NOT NULL CHECK (position BETWEEN 1 AND 6),
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT one_photo_per_position UNIQUE (user_id, position)
);

ALTER TABLE profile_photos ENABLE ROW LEVEL SECURITY;

CREATE POLICY photos_select ON profile_photos
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY photos_insert ON profile_photos
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY photos_update ON profile_photos
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY photos_delete ON profile_photos
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- Bucket de storage para fotos de perfil
INSERT INTO storage.buckets (id, name, public)
VALUES ('profile-photos', 'profile-photos', true);

-- Qualquer um pode ver fotos de perfil (são públicas)
CREATE POLICY storage_profile_photos_select
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'profile-photos');

-- Usuário só faz upload na própria pasta
CREATE POLICY storage_profile_photos_insert
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'profile-photos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Usuário pode deletar suas próprias fotos
CREATE POLICY storage_profile_photos_delete
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'profile-photos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- ============================================================
-- 3. TABELA DE LIKES NO RADAR
-- ============================================================

CREATE TABLE radar_likes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  liker_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  liked_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  checkin_id   uuid NOT NULL REFERENCES live_checkins (id) ON DELETE CASCADE,
  is_revealed  boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT no_self_like      CHECK (liker_id <> liked_id),
  CONSTRAINT one_like_per_pair UNIQUE (liker_id, liked_id, checkin_id)
);

ALTER TABLE radar_likes ENABLE ROW LEVEL SECURITY;

CREATE POLICY radar_likes_select ON radar_likes
  FOR SELECT TO authenticated
  USING (auth.uid() IN (liker_id, liked_id));

CREATE POLICY radar_likes_insert ON radar_likes
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = liker_id);

CREATE INDEX idx_radar_likes_liked ON radar_likes (liked_id);

-- ============================================================
-- 4. TABELA DE TRANSAÇÕES DE COINS (histórico)
-- ============================================================

CREATE TABLE coin_transactions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  amount      integer NOT NULL,
  reason      text NOT NULL CHECK (reason IN (
    'profile_70', 'profile_100',
    'reveal_profile', 'radar_boost_4h', 'radar_boost_6h',
    'purchase', 'admin_grant'
  )),
  created_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE coin_transactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY transactions_select ON coin_transactions
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- Insert somente via service_role / RPC (sem policy de insert para authenticated)

-- ============================================================
-- 5. ATUALIZAR LIVE_CHECKINS: TTL default 2h (free)
-- ============================================================

ALTER TABLE live_checkins
  ALTER COLUMN expires_at SET DEFAULT (now() + interval '2 hours');

-- ============================================================
-- 6. FUNÇÕES RPC (Stored Procedures)
-- ============================================================

-- 6a. Revelar perfil no radar (gasta 50 coins)
CREATE OR REPLACE FUNCTION reveal_radar_profile(
  p_liked_user_id uuid,
  p_like_id uuid
)
RETURNS jsonb AS $$
DECLARE
  v_balance integer;
  v_user_id uuid := auth.uid();
  v_profile jsonb;
BEGIN
  -- Buscar saldo atual
  SELECT vamfo_coins_balance INTO v_balance
    FROM wallet WHERE user_id = v_user_id FOR UPDATE;

  IF v_balance IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'wallet_not_found');
  END IF;

  IF v_balance < 50 THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'insufficient_coins',
      'balance', v_balance,
      'required', 50
    );
  END IF;

  -- Debitar 50 coins
  UPDATE wallet
    SET vamfo_coins_balance = vamfo_coins_balance - 50,
        updated_at = now()
    WHERE user_id = v_user_id;

  -- Registrar transação
  INSERT INTO coin_transactions (user_id, amount, reason)
    VALUES (v_user_id, -50, 'reveal_profile');

  -- Marcar like como revelado
  UPDATE radar_likes SET is_revealed = true WHERE id = p_like_id;

  -- Buscar perfil completo do usuário revelado
  SELECT jsonb_build_object(
    'id', u.id,
    'name', u.name,
    'bio', u.bio,
    'age', EXTRACT(YEAR FROM age(u.birthday)),
    'city', u.city,
    'job_title', u.job_title,
    'aura_score', u.aura_score,
    'is_verified', u.is_verified
  ) INTO v_profile
  FROM users u WHERE u.id = p_liked_user_id;

  RETURN jsonb_build_object(
    'success', true,
    'profile', v_profile,
    'new_balance', v_balance - 50
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 6b. Boost de radar (pagar por mais tempo)
CREATE OR REPLACE FUNCTION boost_radar_checkin(
  p_checkin_id uuid,
  p_hours integer  -- 4 ou 6
)
RETURNS jsonb AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_balance integer;
  v_cost integer;
  v_reason text;
BEGIN
  -- Validar horas
  IF p_hours = 4 THEN
    v_cost := 30;
    v_reason := 'radar_boost_4h';
  ELSIF p_hours = 6 THEN
    v_cost := 50;
    v_reason := 'radar_boost_6h';
  ELSE
    RETURN jsonb_build_object('success', false, 'error', 'invalid_hours');
  END IF;

  -- Verificar saldo
  SELECT vamfo_coins_balance INTO v_balance
    FROM wallet WHERE user_id = v_user_id FOR UPDATE;

  IF v_balance < v_cost THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'insufficient_coins',
      'balance', v_balance,
      'required', v_cost
    );
  END IF;

  -- Verificar que o checkin pertence ao usuário
  IF NOT EXISTS (
    SELECT 1 FROM live_checkins
    WHERE id = p_checkin_id AND user_id = v_user_id
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'checkin_not_found');
  END IF;

  -- Debitar coins
  UPDATE wallet
    SET vamfo_coins_balance = vamfo_coins_balance - v_cost,
        updated_at = now()
    WHERE user_id = v_user_id;

  -- Registrar transação
  INSERT INTO coin_transactions (user_id, amount, reason)
    VALUES (v_user_id, -v_cost, v_reason);

  -- Estender tempo do checkin
  UPDATE live_checkins
    SET expires_at = created_at + (p_hours || ' hours')::interval
    WHERE id = p_checkin_id;

  RETURN jsonb_build_object(
    'success', true,
    'new_balance', v_balance - v_cost,
    'new_hours', p_hours
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 6c. Recompensar preenchimento de perfil
CREATE OR REPLACE FUNCTION reward_profile_completion(
  p_completion smallint
)
RETURNS jsonb AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_current_completion smallint;
  v_reward integer := 0;
  v_reason text;
BEGIN
  SELECT profile_completion INTO v_current_completion
    FROM users WHERE id = v_user_id;

  -- Recompensa por atingir 70% (se ainda não recebeu)
  IF p_completion >= 70 AND v_current_completion < 70 THEN
    v_reward := 50;
    v_reason := 'profile_70';
  -- Recompensa por atingir 100% (se ainda não recebeu)
  ELSIF p_completion >= 100 AND v_current_completion < 100 THEN
    v_reward := 150;
    v_reason := 'profile_100';
  END IF;

  -- Atualizar percentual
  UPDATE users SET profile_completion = p_completion WHERE id = v_user_id;

  -- Se tem recompensa, creditar
  IF v_reward > 0 THEN
    UPDATE wallet
      SET vamfo_coins_balance = vamfo_coins_balance + v_reward,
          updated_at = now()
      WHERE user_id = v_user_id;

    INSERT INTO coin_transactions (user_id, amount, reason)
      VALUES (v_user_id, v_reward, v_reason);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'completion', p_completion,
    'reward', v_reward,
    'reason', v_reason
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============================================================
-- FIM
-- ============================================================
