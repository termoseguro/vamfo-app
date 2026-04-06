-- ============================================================
-- VAMFO - Sistema de Matches
-- Executar no SQL Editor do Supabase
-- ============================================================

-- 1. Tabela de likes (quem curtiu quem — separada dos matches)
CREATE TABLE user_likes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  liker_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  liked_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT no_self_like_users CHECK (liker_id <> liked_id),
  CONSTRAINT one_like_per_pair  UNIQUE (liker_id, liked_id)
);

ALTER TABLE user_likes ENABLE ROW LEVEL SECURITY;

CREATE POLICY likes_select ON user_likes
  FOR SELECT TO authenticated
  USING (auth.uid() IN (liker_id, liked_id));

CREATE POLICY likes_insert ON user_likes
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = liker_id);

CREATE INDEX idx_user_likes_liked ON user_likes (liked_id);

-- 2. Tabela de passes (quem rejeitou quem — pra não mostrar de novo)
CREATE TABLE user_passes (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  passer_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  passed_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT no_self_pass CHECK (passer_id <> passed_id),
  CONSTRAINT one_pass_per_pair UNIQUE (passer_id, passed_id)
);

ALTER TABLE user_passes ENABLE ROW LEVEL SECURITY;

CREATE POLICY passes_insert ON user_passes
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = passer_id);

-- 3. Função RPC: curtir um usuário e detectar match mútuo
CREATE OR REPLACE FUNCTION like_user(p_liked_id uuid)
RETURNS jsonb AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_is_mutual boolean;
  v_match_id uuid;
BEGIN
  -- Não pode curtir a si mesmo
  IF v_user_id = p_liked_id THEN
    RETURN jsonb_build_object('success', false, 'error', 'cannot_like_self');
  END IF;

  -- Registrar o like (ignora se já existe)
  INSERT INTO user_likes (liker_id, liked_id)
    VALUES (v_user_id, p_liked_id)
    ON CONFLICT (liker_id, liked_id) DO NOTHING;

  -- Checar se é mútuo (a outra pessoa já me curtiu?)
  SELECT EXISTS(
    SELECT 1 FROM user_likes
    WHERE liker_id = p_liked_id AND liked_id = v_user_id
  ) INTO v_is_mutual;

  IF v_is_mutual THEN
    -- Verificar se já existe um match entre os dois
    SELECT id INTO v_match_id FROM matches
    WHERE (user1_id = v_user_id AND user2_id = p_liked_id)
       OR (user1_id = p_liked_id AND user2_id = v_user_id)
    LIMIT 1;

    IF v_match_id IS NULL THEN
      -- Criar o match com status 'vamfo' (match confirmado!)
      INSERT INTO matches (user1_id, user2_id, status)
        VALUES (LEAST(v_user_id, p_liked_id), GREATEST(v_user_id, p_liked_id), 'vamfo')
        RETURNING id INTO v_match_id;
    ELSE
      -- Atualizar match existente pra 'vamfo'
      UPDATE matches SET status = 'vamfo' WHERE id = v_match_id;
    END IF;

    RETURN jsonb_build_object(
      'success', true,
      'is_match', true,
      'match_id', v_match_id
    );
  END IF;

  -- Like registrado, mas sem match ainda
  RETURN jsonb_build_object(
    'success', true,
    'is_match', false
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 4. Função RPC: buscar perfis pra descoberta
--    Retorna perfis verificados que eu ainda não curti nem rejeitei
CREATE OR REPLACE FUNCTION get_discovery_profiles(p_limit integer DEFAULT 10)
RETURNS SETOF jsonb AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_my_gender text;
  v_my_preference text;
BEGIN
  -- Pegar meu gênero e preferência
  SELECT gender, preference INTO v_my_gender, v_my_preference
    FROM users WHERE id = v_user_id;

  RETURN QUERY
  SELECT jsonb_build_object(
    'id', u.id,
    'name', u.name,
    'bio', u.bio,
    'birthday', u.birthday,
    'city', u.city,
    'job_title', u.job_title,
    'height_cm', u.height_cm,
    'education', u.education,
    'looking_for', u.looking_for,
    'aura_score', u.aura_score,
    'is_top_rated', u.is_top_rated,
    'interests', u.interests,
    'prompt1_question', u.prompt1_question,
    'prompt1_answer', u.prompt1_answer,
    'prompt2_question', u.prompt2_question,
    'prompt2_answer', u.prompt2_answer
  )
  FROM users u
  WHERE u.id <> v_user_id
    AND u.is_verified = true
    -- Filtro de preferência: mostrar quem eu quero ver
    AND (v_my_preference = 'other' OR u.gender = v_my_preference)
    -- Filtro reverso: só mostrar quem quer me ver
    AND (u.preference = 'other' OR u.preference = v_my_gender)
    -- Não mostrar quem eu já curti
    AND NOT EXISTS (
      SELECT 1 FROM user_likes
      WHERE liker_id = v_user_id AND liked_id = u.id
    )
    -- Não mostrar quem eu já rejeitei
    AND NOT EXISTS (
      SELECT 1 FROM user_passes
      WHERE passer_id = v_user_id AND passed_id = u.id
    )
  ORDER BY u.aura_score DESC, u.created_at DESC
  LIMIT p_limit;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============================================================
-- FIM
-- ============================================================
