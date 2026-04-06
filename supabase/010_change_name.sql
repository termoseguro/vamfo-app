-- ============================================================
-- VAMFO - Alteração de nome com limite anti-fake
-- ============================================================

-- 1. Adiciona contador de alterações de nome (1 por padrão)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS name_changes_left SMALLINT NOT NULL DEFAULT 1;

-- 2. RPC: change_name
--    - Valida tamanho e conteúdo
--    - Bloqueia se verificado (nome vinculado à identidade)
--    - Bloqueia se não tem alterações restantes
--    - Decrementa atomicamente
CREATE OR REPLACE FUNCTION change_name(p_name text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user_id     uuid := auth.uid();
  v_is_verified boolean;
  v_changes_left smallint;
  v_clean        text := trim(p_name);
BEGIN
  -- Validação básica
  IF length(v_clean) < 2 OR length(v_clean) > 50 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_length');
  END IF;

  -- Bloqueia URLs e @
  IF v_clean ~* '(https?://|www\.|\.com|\.net|@)' THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_chars');
  END IF;

  SELECT is_verified, name_changes_left
    INTO v_is_verified, v_changes_left
    FROM users WHERE id = v_user_id;

  IF v_is_verified THEN
    RETURN jsonb_build_object('success', false, 'error', 'verified_locked');
  END IF;

  IF v_changes_left <= 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'no_changes_left');
  END IF;

  UPDATE users
    SET name = v_clean,
        name_changes_left = name_changes_left - 1
    WHERE id = v_user_id;

  RETURN jsonb_build_object('success', true, 'changes_left', v_changes_left - 1);
END;
$$;

GRANT EXECUTE ON FUNCTION change_name(text) TO authenticated;
NOTIFY pgrst, 'reload schema';
