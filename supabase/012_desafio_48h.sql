-- ============================================================
-- VAMFO - Desafio 48h
-- Adiciona prazo de 48h ao Trato aceito
-- ============================================================

-- 1. Adiciona coluna expires_at em o_trato_logs
ALTER TABLE o_trato_logs
  ADD COLUMN IF NOT EXISTS expires_at timestamptz;

-- 2. Atualiza trigger para setar expires_at ao aceitar
--    (trg_immutable_trato não verifica expires_at → sem conflito)
DROP TRIGGER IF EXISTS trg_set_accepted_at ON o_trato_logs;
DROP FUNCTION IF EXISTS fn_set_accepted_at();

CREATE OR REPLACE FUNCTION fn_set_accepted_at()
RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'accepted' AND (OLD.status IS NULL OR OLD.status <> 'accepted') THEN
    NEW.accepted_at := now();
    NEW.expires_at  := now() + INTERVAL '48 hours';
    NEW.ip_accepting := COALESCE(
      NULLIF(current_setting('request.header.x-forwarded-for', true), ''),
      NULLIF(current_setting('request.header.x-real-ip', true), ''),
      inet_client_addr()::text
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_set_accepted_at
  BEFORE UPDATE ON o_trato_logs
  FOR EACH ROW EXECUTE FUNCTION fn_set_accepted_at();

-- 3. Atualiza get_trato_status para retornar expires_at
CREATE OR REPLACE FUNCTION get_trato_status(p_match_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user_id uuid := auth.uid();
  r         o_trato_logs%ROWTYPE;
BEGIN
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

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM
-- ============================================================
