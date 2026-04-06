-- ============================================================
-- VAMFO - Modo Às Cegas
-- Match com fotos ocultas até 5 mensagens trocadas
-- ============================================================

-- 1. Coluna is_blind em user_likes (quem curtiu às cegas)
ALTER TABLE user_likes
  ADD COLUMN IF NOT EXISTS is_blind boolean NOT NULL DEFAULT false;

-- 2. Coluna blind_mode em matches (match gerado a partir de um like cego)
ALTER TABLE matches
  ADD COLUMN IF NOT EXISTS blind_mode boolean NOT NULL DEFAULT false;

-- 3. Atualiza like_user para aceitar p_blind e propagar blind_mode ao match
CREATE OR REPLACE FUNCTION like_user(p_liked_id uuid, p_blind boolean DEFAULT false)
RETURNS jsonb AS $$
DECLARE
  v_user_id         uuid := auth.uid();
  v_is_mutual       boolean;
  v_match_id        uuid;
  v_other_was_blind boolean := false;
BEGIN
  -- Não pode curtir a si mesmo
  IF v_user_id = p_liked_id THEN
    RETURN jsonb_build_object('success', false, 'error', 'cannot_like_self');
  END IF;

  -- Registrar o like (ignora se já existe)
  INSERT INTO user_likes (liker_id, liked_id, is_blind)
    VALUES (v_user_id, p_liked_id, p_blind)
    ON CONFLICT (liker_id, liked_id) DO NOTHING;

  -- Checar se é mútuo
  SELECT EXISTS(
    SELECT 1 FROM user_likes
    WHERE liker_id = p_liked_id AND liked_id = v_user_id
  ) INTO v_is_mutual;

  IF v_is_mutual THEN
    -- Verificar se o outro lado curtiu às cegas
    SELECT COALESCE(is_blind, false) INTO v_other_was_blind
      FROM user_likes WHERE liker_id = p_liked_id AND liked_id = v_user_id;

    -- Verificar se já existe match entre os dois
    SELECT id INTO v_match_id FROM matches
    WHERE (user1_id = v_user_id AND user2_id = p_liked_id)
       OR (user1_id = p_liked_id AND user2_id = v_user_id)
    LIMIT 1;

    IF v_match_id IS NULL THEN
      INSERT INTO matches (user1_id, user2_id, status, blind_mode)
        VALUES (
          LEAST(v_user_id, p_liked_id),
          GREATEST(v_user_id, p_liked_id),
          'vamfo',
          p_blind OR v_other_was_blind
        )
        RETURNING id INTO v_match_id;
    ELSE
      UPDATE matches
        SET status = 'vamfo', blind_mode = p_blind OR v_other_was_blind
        WHERE id = v_match_id;
    END IF;

    RETURN jsonb_build_object(
      'success',    true,
      'is_match',   true,
      'match_id',   v_match_id,
      'blind_mode', p_blind OR v_other_was_blind
    );
  END IF;

  RETURN jsonb_build_object('success', true, 'is_match', false);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

GRANT EXECUTE ON FUNCTION like_user(uuid, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM
-- ============================================================
