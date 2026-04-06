-- ============================================================
--  036_admin_verification_hardening.sql
--
--  Problemas corrigidos:
--  1. reviewer_note adicionado a verification_requests
--  2. admin_get_pending_verifications — campos corretos
--     (selfie_path, user_email, profile_photo_path)
--  3. admin_set_verification — salva reviewer_note,
--     bloqueia ação sobre própria conta e sobre outros admins
--  4. admin_shadowban_user — bloqueia ação sobre própria conta
--  5. Storage policy — admins podem ler qualquer selfie de
--     verificação (sem isso createSignedUrl sempre falha)
-- ============================================================

-- ── 1. Coluna reviewer_note em verification_requests ─────────

ALTER TABLE verification_requests
  ADD COLUMN IF NOT EXISTS reviewer_note text;

-- ── 2. admin_get_pending_verifications — campos completos ─────
-- Retorna selfie_path (era photo_path), user_email (via auth),
-- profile_photo_path (foto principal do perfil)

CREATE OR REPLACE FUNCTION admin_get_pending_verifications(
  p_limit integer DEFAULT 50
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  RETURN (
    SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.created_at ASC), '[]')
    FROM (
      SELECT
        vr.id,
        vr.user_id,
        u.name                                                     AS user_name,
        (SELECT au.email FROM auth.users au WHERE au.id = u.id)   AS user_email,
        vr.photo_path                                              AS selfie_path,
        (SELECT pp.photo_path FROM profile_photos pp
         WHERE pp.user_id = vr.user_id AND pp.position = 1
         LIMIT 1)                                                  AS profile_photo_path,
        vr.challenge_text,
        vr.status,
        vr.reviewer_note,
        vr.reviewed_at,
        vr.created_at
      FROM verification_requests vr
      JOIN users u ON u.id = vr.user_id
      WHERE vr.status = 'pending'
      LIMIT p_limit
    ) t
  );
END;
$$;

GRANT EXECUTE ON FUNCTION admin_get_pending_verifications(integer) TO authenticated;

-- ── 3. admin_set_verification — endurecida ────────────────────
-- Bloqueia: própria conta, contas de outros admins.
-- Salva reviewer_note na linha da verification_request.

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

-- ── 4. admin_shadowban_user — bloqueia ação sobre si mesmo ───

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

-- ── 5. Storage policy — admin lê qualquer selfie ─────────────
-- A policy existente bloqueia admins (só permite ler a própria pasta).
-- Adicionamos uma segunda policy que permite leitura a admins.

DROP POLICY IF EXISTS "admin_read_verification_selfies" ON storage.objects;

CREATE POLICY "admin_read_verification_selfies"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'verification-selfies'
    AND is_admin_user()
  );

-- ── FIM ───────────────────────────────────────────────────────
-- Mudanças:
--  · verification_requests.reviewer_note (text)
--  · admin_get_pending_verifications → selfie_path, user_email, profile_photo_path
--  · admin_set_verification → self/admin guard + salva reviewer_note
--  · admin_shadowban_user  → self guard
--  · storage policy        → admins lêem verification-selfies
-- ============================================================
