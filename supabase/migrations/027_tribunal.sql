-- ============================================================
--  027_tribunal.sql
--  O Tribunal — Disputas de O Trato
-- ============================================================

-- Tabela de disputas
CREATE TABLE IF NOT EXISTS trato_disputes (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  trato_id     uuid        NOT NULL REFERENCES o_trato_logs(id) ON DELETE CASCADE,
  reporter_id  uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reported_id  uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason       text        NOT NULL
                 CHECK (reason IN ('breach_of_agreement','harassment','coercion','no_show','other')),
  description  text,
  status       text        NOT NULL DEFAULT 'open'
                 CHECK (status IN ('open','resolved','dismissed')),
  admin_note   text,
  resolved_by  uuid        REFERENCES users(id),
  resolved_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE(reporter_id, trato_id)
);

ALTER TABLE trato_disputes ENABLE ROW LEVEL SECURITY;

-- Usuário vê e cria as próprias
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'trato_disputes' AND policyname = 'own_disputes'
  ) THEN
    CREATE POLICY "own_disputes"
      ON trato_disputes FOR ALL USING (reporter_id = auth.uid());
  END IF;
END;
$$;

-- RPC: usuário abre uma disputa
CREATE OR REPLACE FUNCTION submit_trato_dispute(
  p_trato_id   uuid,
  p_reported_id uuid,
  p_reason     text,
  p_description text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'unauthenticated'; END IF;
  IF auth.uid() = p_reported_id THEN RAISE EXCEPTION 'cannot_self_report'; END IF;

  -- Valida que o auth.uid() é parte do trato
  IF NOT EXISTS (
    SELECT 1 FROM o_trato_logs
    WHERE id = p_trato_id
      AND (user_requesting = auth.uid() OR user_accepting = auth.uid())
  ) THEN
    RAISE EXCEPTION 'not_participant';
  END IF;

  INSERT INTO trato_disputes(trato_id, reporter_id, reported_id, reason, description)
    VALUES(p_trato_id, auth.uid(), p_reported_id, p_reason, p_description)
    ON CONFLICT (reporter_id, trato_id) DO NOTHING;
END;
$$;

-- RPC admin: lista disputas
CREATE OR REPLACE FUNCTION admin_get_trato_disputes(
  p_status text    DEFAULT 'open',
  p_limit  integer DEFAULT 50
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  RETURN (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id',            td.id,
      'created_at',    td.created_at,
      'status',        td.status,
      'reason',        td.reason,
      'description',   td.description,
      'admin_note',    td.admin_note,
      'trato_id',      td.trato_id,
      'trato_status',  ot.status,
      'trato_version', ot.trato_version,
      'reporter_id',   u1.id,
      'reporter_name', u1.name,
      'reported_id',   u2.id,
      'reported_name', u2.name
    ) ORDER BY td.created_at DESC), '[]')
    FROM trato_disputes td
    JOIN users u1 ON u1.id = td.reporter_id
    JOIN users u2 ON u2.id = td.reported_id
    JOIN o_trato_logs ot ON ot.id = td.trato_id
    WHERE (p_status = 'all' OR td.status = p_status)
    LIMIT p_limit
  );
END;
$$;

-- RPC admin: resolve disputa
CREATE OR REPLACE FUNCTION admin_resolve_trato_dispute(
  p_dispute_id uuid,
  p_action     text,    -- 'resolved' | 'dismissed'
  p_note       text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reported_id uuid;
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  SELECT reported_id INTO v_reported_id FROM trato_disputes WHERE id = p_dispute_id;

  UPDATE trato_disputes
    SET status      = p_action,
        admin_note  = p_note,
        resolved_by = auth.uid(),
        resolved_at = now()
    WHERE id = p_dispute_id;

  INSERT INTO admin_actions_log(admin_id, target_user, action, detail)
    VALUES(auth.uid(), v_reported_id, 'resolve_trato_dispute',
           jsonb_build_object('dispute_id', p_dispute_id, 'action', p_action, 'note', p_note));
END;
$$;

-- Grants
GRANT EXECUTE ON FUNCTION submit_trato_dispute(uuid,uuid,text,text)  TO authenticated;
GRANT EXECUTE ON FUNCTION admin_get_trato_disputes(text,integer)      TO authenticated;
GRANT EXECUTE ON FUNCTION admin_resolve_trato_dispute(uuid,text,text) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- FIM — 027_tribunal.sql
