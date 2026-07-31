-- ============================================================
--  050_user_presence.sql
--  Status presence (online / visto há X) — Grindr-style
--
--  CONTEXTO:
--   Para o Radar Grid mostrar quem está online e "visto há X",
--   precisamos rastrear o último heartbeat do usuário.
--   Privacidade: SOMENTE o user pode setar o próprio last_seen_at
--   (via RPC SECURITY DEFINER que valida auth.uid()).
--
--  SAFE TO RE-RUN: ALTER TABLE usa IF NOT EXISTS.
-- ============================================================


-- ────────────────────────────────────────────────────────────
-- 1. users: + last_seen_at
--    Default = now() para usuários existentes (não bloqueia).
-- ────────────────────────────────────────────────────────────

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS last_seen_at timestamptz NOT NULL DEFAULT now();

COMMENT ON COLUMN users.last_seen_at IS
  'Último heartbeat do usuário (foreground/focus). Atualizado via RPC '
  'touch_last_seen(). Usado pelo Radar Grid e UI de presence.';


-- ────────────────────────────────────────────────────────────
-- 2. Index para queries de "quem está online"
--    Útil pra filtros do tipo last_seen_at > now() - interval '5 min'.
-- ────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_users_last_seen_at
  ON users (last_seen_at DESC);


-- ────────────────────────────────────────────────────────────
-- 3. RPC touch_last_seen — heartbeat do usuário
--    Idempotente. Chamada pelo AuthProvider em mount e foco.
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION touch_last_seen()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  UPDATE users
    SET last_seen_at = now()
    WHERE id = v_user_id;

  RETURN jsonb_build_object('success', true, 'at', now());
END;
$$;

GRANT EXECUTE ON FUNCTION touch_last_seen() TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 4. PostgREST: reload schema
-- ────────────────────────────────────────────────────────────

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 050_user_presence.sql
-- ============================================================
