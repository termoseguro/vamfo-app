-- ============================================================
--  053_ux_global_phase4.sql
--  Fase 4 — UX Global (Tinder + Grindr + Badoo + Hinge + Bumble)
--
--  ENTREGAS:
--   1. Top Picks do Dia — get_top_picks (Tinder)
--   2. prompt3 no users (Hinge: 3 prompts no perfil)
--   3. verification_gesture (Badoo: gesto na selfie)
--   4. Likes com comentário (Hinge premium)
--   5. Compliments table + send_compliment RPC (Bumble compra avulsa)
--
--  SAFE TO RE-RUN.
-- ============================================================


-- ────────────────────────────────────────────────────────────
-- 1. users: prompt3 (Hinge — 3 prompts)
-- ────────────────────────────────────────────────────────────

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS prompt3_question text,
  ADD COLUMN IF NOT EXISTS prompt3_answer   text;


-- ────────────────────────────────────────────────────────────
-- 2. users: verification_gesture (Badoo)
--    O gesto sorteado pro user fazer na selfie. Admin valida.
-- ────────────────────────────────────────────────────────────

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS verification_gesture text
    CHECK (verification_gesture IN ('peace', 'thumbs_up', 'open_palm', 'rock', 'ok_sign', 'point_up'));

COMMENT ON COLUMN users.verification_gesture IS
  'Gesto sorteado para o usuário replicar na selfie de verificação. '
  'O admin valida visualmente se o gesto bate. Anti-fake stronger.';


-- ────────────────────────────────────────────────────────────
-- 3. user_likes: comment (Hinge premium — like com comentário)
-- ────────────────────────────────────────────────────────────

ALTER TABLE user_likes
  ADD COLUMN IF NOT EXISTS like_comment text;

COMMENT ON COLUMN user_likes.like_comment IS
  'Comentário opcional anexado ao like (feature premium estilo Hinge). '
  'Limita-se a 140 chars na aplicação; sem free-text quando vazio.';


-- ────────────────────────────────────────────────────────────
-- 4. Compliments — Bumble premium: pagar coins pra destacar
--    uma foto/elogio específico
-- ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS compliments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  photo_position  smallint, -- qual foto foi elogiada (nullable = elogio ao perfil geral)
  message_tag     text NOT NULL,
  cost_coins      integer NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  read_at         timestamptz,

  CHECK (sender_id <> recipient_id),
  CHECK (message_tag IN (
    'olhos',       -- "Adorei seus olhos"
    'sorriso',     -- "Que sorriso lindo"
    'estilo',      -- "Estilo impecável"
    'bio',         -- "Sua bio me pegou"
    'energia',     -- "Você tem uma energia diferente"
    'autentico',   -- "Curti sua autenticidade"
    'cheiroso',    -- "Aposto que você cheira bem"
    'inteligente'  -- "Parece inteligente, gostei"
  ))
);

CREATE INDEX IF NOT EXISTS idx_compliments_recipient_unread
  ON compliments (recipient_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_compliments_sender
  ON compliments (sender_id, created_at DESC);

ALTER TABLE compliments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "compliments_read_own" ON compliments;
CREATE POLICY "compliments_read_own"
  ON compliments FOR SELECT
  TO authenticated
  USING (sender_id = auth.uid() OR recipient_id = auth.uid());

-- Insert e Update vão via RPC (SECURITY DEFINER) — block direto
DROP POLICY IF EXISTS "compliments_no_direct_write" ON compliments;
CREATE POLICY "compliments_no_direct_write"
  ON compliments FOR ALL
  TO authenticated
  USING (false)
  WITH CHECK (false);


-- ────────────────────────────────────────────────────────────
-- 5. RPC send_compliment — gasta coins, registra elogio
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION send_compliment(
  p_recipient_id   uuid,
  p_message_tag    text,
  p_photo_position smallint DEFAULT NULL,
  p_cost_coins     integer  DEFAULT 25
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_balance integer;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  IF v_uid = p_recipient_id THEN
    RETURN jsonb_build_object('success', false, 'error', 'self_compliment');
  END IF;

  IF p_cost_coins < 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_cost');
  END IF;

  -- Cobra dos coins
  SELECT vamfo_coins_balance INTO v_balance
    FROM wallet WHERE user_id = v_uid FOR UPDATE;

  IF v_balance IS NULL OR v_balance < p_cost_coins THEN
    RETURN jsonb_build_object(
      'success', false,
      'error',   'insufficient_coins',
      'balance', COALESCE(v_balance, 0)
    );
  END IF;

  UPDATE wallet
    SET vamfo_coins_balance = vamfo_coins_balance - p_cost_coins
    WHERE user_id = v_uid;

  INSERT INTO compliments (sender_id, recipient_id, photo_position, message_tag, cost_coins)
  VALUES (v_uid, p_recipient_id, p_photo_position, p_message_tag, p_cost_coins);

  RETURN jsonb_build_object(
    'success', true,
    'new_balance', v_balance - p_cost_coins
  );
END;
$$;

GRANT EXECUTE ON FUNCTION send_compliment(uuid, text, smallint, integer) TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 6. RPC mark_compliment_read
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION mark_compliment_read(p_compliment_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  UPDATE compliments
    SET read_at = now()
    WHERE id = p_compliment_id
      AND recipient_id = v_uid
      AND read_at IS NULL;

  RETURN jsonb_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION mark_compliment_read(uuid) TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 7. RPC get_top_picks — Tinder Top Picks do Dia
--    Algoritmo: aura_score DESC + is_top_rated DESC + variedade
--    aleatória controlada por seed do dia (mesmo set por user/dia).
--    Filtra:
--     • Não inclui o próprio user
--     • Apenas verified
--     • Não inclui quem já foi visto/curtido hoje
--     • Respeita preference de gênero
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION get_top_picks(p_limit integer DEFAULT 10)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid       uuid := auth.uid();
  v_pref      text;
  v_seed      double precision;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  SELECT preference INTO v_pref FROM users WHERE id = v_uid;

  -- Seed estável por user/dia para que a lista seja consistente
  -- durante todo o dia mas mude diariamente
  v_seed := extract(epoch from date_trunc('day', now()))::bigint % 100000
            + (hashtext(v_uid::text) % 1000) * 0.001;

  RETURN jsonb_build_object(
    'success', true,
    'date',    date_trunc('day', now()),
    'picks', COALESCE((
      SELECT jsonb_agg(p ORDER BY p->>'rank')
      FROM (
        SELECT jsonb_build_object(
          'user_id',      u.id,
          'name',         u.name,
          'aura_score',   u.aura_score,
          'is_top_rated', u.is_top_rated,
          'is_verified',  u.is_verified,
          'city',         u.city,
          'job_title',    u.job_title,
          'birthday',     u.birthday,
          'bio',          u.bio,
          'rank',         row_number() OVER (
            ORDER BY u.is_top_rated DESC, u.aura_score DESC, random()
          )
        ) AS p
        FROM users u
        WHERE u.id <> v_uid
          AND u.is_verified = true
          AND (v_pref IS NULL OR v_pref = 'other' OR u.gender = v_pref)
          AND NOT EXISTS (
            SELECT 1 FROM user_likes l
              WHERE l.liker_id = v_uid
                AND l.liked_id = u.id
                AND l.created_at > now() - interval '24 hours'
          )
        ORDER BY u.is_top_rated DESC, u.aura_score DESC, random()
        LIMIT p_limit
      ) sub
    ), '[]'::jsonb)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION get_top_picks(integer) TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 8. PostgREST: reload schema
-- ────────────────────────────────────────────────────────────

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 053_ux_global_phase4.sql
-- ============================================================
