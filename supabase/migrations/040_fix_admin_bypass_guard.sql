-- ============================================================
--  040_fix_admin_bypass_guard.sql
--
--  BUG: admin_set_verification e admin_shadowban_user fazem
--  UPDATE em campos protegidos (is_verified, is_shadowbanned)
--  sem sinalizar app.sd_bypass = 'true'.
--
--  O trigger fn_guard_user_sensitive_fields bloqueia qualquer
--  UPDATE nesses campos a menos que sd_bypass esteja ativo.
--  Resultado: admin não consegue verificar ninguém — o trigger
--  levanta "is_verified: campo gerenciado pelo sistema".
--
--  Correção: adicionar PERFORM set_config('app.sd_bypass',
--  'true', true) antes de cada UPDATE, como todas as outras
--  funções SECURITY DEFINER já fazem.
-- ============================================================

-- ── 1. admin_set_verification — adiciona sd_bypass ───────────

CREATE OR REPLACE FUNCTION admin_set_verification(
  p_user_id uuid,
  p_verified boolean,
  p_reason   text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target_is_admin boolean;
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  -- Não pode agir sobre si mesmo
  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'cannot_act_on_self';
  END IF;

  -- Não pode remover/conceder verificação de outro admin
  SELECT is_admin INTO v_target_is_admin FROM users WHERE id = p_user_id;
  IF COALESCE(v_target_is_admin, false) THEN
    RAISE EXCEPTION 'cannot_act_on_admin';
  END IF;

  -- Sinaliza bypass do trigger de guarda de campos sensíveis
  PERFORM set_config('app.sd_bypass', 'true', true);

  UPDATE users
    SET is_verified = p_verified
    WHERE id = p_user_id;

  UPDATE verification_requests
    SET status        = CASE WHEN p_verified THEN 'approved' ELSE 'rejected' END,
        reviewed_at   = now(),
        reviewer_note = p_reason
    WHERE user_id = p_user_id
      AND status  = 'pending';

  INSERT INTO admin_actions_log(admin_id, target_user, action, detail)
    VALUES(
      auth.uid(),
      p_user_id,
      'set_verification',
      jsonb_build_object('verified', p_verified, 'reason', p_reason)
    );
END;
$$;

GRANT EXECUTE ON FUNCTION admin_set_verification(uuid, boolean, text) TO authenticated;

-- ── 2. admin_shadowban_user — adiciona sd_bypass ─────────────

CREATE OR REPLACE FUNCTION admin_shadowban_user(
  p_user_id uuid,
  p_banned  boolean,
  p_reason  text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'cannot_act_on_self';
  END IF;

  -- Sinaliza bypass do trigger de guarda de campos sensíveis
  PERFORM set_config('app.sd_bypass', 'true', true);

  UPDATE users SET is_shadowbanned = p_banned WHERE id = p_user_id;

  INSERT INTO admin_actions_log(admin_id, target_user, action, detail)
    VALUES(
      auth.uid(),
      p_user_id,
      'shadowban',
      jsonb_build_object('banned', p_banned, 'reason', p_reason)
    );
END;
$$;

GRANT EXECUTE ON FUNCTION admin_shadowban_user(uuid, boolean, text) TO authenticated;

-- ── FIM ──────────────────────────────────────────────────────
-- Correção: ambas as funções agora chamam set_config antes do
-- UPDATE, igual a todas as outras funções SD do sistema.
-- ============================================================
