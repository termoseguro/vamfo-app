-- ============================================================
-- VAMFO - O Trato (refinado) + Reviews + Date Confirmation
-- ============================================================

-- 1. Refinar o_trato_logs
ALTER TABLE o_trato_logs
  ADD COLUMN IF NOT EXISTS ip_requesting  text,
  ADD COLUMN IF NOT EXISTS ip_accepting   text,
  ADD COLUMN IF NOT EXISTS revoked_by     uuid REFERENCES users (id),
  ADD COLUMN IF NOT EXISTS revoked_at     timestamptz,
  ADD COLUMN IF NOT EXISTS trato_version  text NOT NULL DEFAULT 'v1.0';

-- Renomear ip_address legado (se existir e ip_requesting ainda não existir)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_name='o_trato_logs' AND column_name='ip_address')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_name='o_trato_logs' AND column_name='ip_requesting')
  THEN
    ALTER TABLE o_trato_logs RENAME COLUMN ip_address TO ip_requesting;
  END IF;
END $$;

-- 2. Date confirmation no match
ALTER TABLE matches
  ADD COLUMN IF NOT EXISTS date_confirmed_at timestamptz;

-- 3. Trigger de imutabilidade refinado
--    Aceita aceito→revogado, bloqueia tudo o mais
DROP TRIGGER IF EXISTS trg_immutable_trato ON o_trato_logs;
DROP FUNCTION IF EXISTS fn_protect_accepted_trato();

CREATE OR REPLACE FUNCTION fn_protect_accepted_trato()
RETURNS trigger AS $$
BEGIN
  -- Bloqueia DELETE em registros aceitos
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'accepted' THEN
      RAISE EXCEPTION 'Registros aceitos em o_trato_logs são imutáveis.';
    END IF;
    RETURN OLD;
  END IF;

  -- UPDATE: se era 'accepted', só permite mudar para 'revoked'
  -- Campos imutáveis: match_id, user_requesting, user_accepting,
  --                   accepted_at, ip_requesting, ip_accepting, trato_version
  IF OLD.status = 'accepted' THEN
    IF NEW.status = 'revoked'
       AND NEW.match_id        = OLD.match_id
       AND NEW.user_requesting = OLD.user_requesting
       AND NEW.user_accepting  = OLD.user_accepting
       AND NEW.accepted_at     IS NOT DISTINCT FROM OLD.accepted_at
       AND NEW.ip_requesting   IS NOT DISTINCT FROM OLD.ip_requesting
       AND NEW.ip_accepting    IS NOT DISTINCT FROM OLD.ip_accepting
       AND NEW.trato_version   = OLD.trato_version
    THEN
      RETURN NEW; -- Única atualização permitida: revogação
    END IF;
    RAISE EXCEPTION
      'Registros aceitos em o_trato_logs são imutáveis. Apenas revogação é permitida.';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_immutable_trato
  BEFORE UPDATE OR DELETE ON o_trato_logs
  FOR EACH ROW EXECUTE FUNCTION fn_protect_accepted_trato();

-- 4. Trigger: preencher accepted_at automaticamente
DROP TRIGGER IF EXISTS trg_set_accepted_at ON o_trato_logs;
DROP FUNCTION IF EXISTS fn_set_accepted_at();

CREATE OR REPLACE FUNCTION fn_set_accepted_at()
RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'accepted' AND (OLD.status IS NULL OR OLD.status <> 'accepted') THEN
    NEW.accepted_at := now();
    -- Captura melhor esforço do IP pelo header x-forwarded-for (Supabase)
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

-- 5. RLS: ambas as partes podem atualizar (revogar)
DROP POLICY IF EXISTS trato_update ON o_trato_logs;
CREATE POLICY trato_update ON o_trato_logs
  FOR UPDATE TO authenticated
  USING (auth.uid() IN (user_requesting, user_accepting));

-- ============================================================
-- RPCs DO TRATO
-- ============================================================

-- propose_trato
CREATE OR REPLACE FUNCTION propose_trato(p_match_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user_id  uuid := auth.uid();
  v_other_id uuid;
  v_id       uuid;
BEGIN
  SELECT CASE WHEN user1_id = v_user_id THEN user2_id ELSE user1_id END
    INTO v_other_id
    FROM matches
    WHERE id = p_match_id
      AND v_user_id IN (user1_id, user2_id)
      AND status = 'vamfo';

  IF v_other_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'match_not_found');
  END IF;

  SELECT id INTO v_id FROM o_trato_logs
    WHERE match_id = p_match_id AND status IN ('pending', 'accepted') LIMIT 1;

  IF v_id IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'already_exists', 'trato_id', v_id);
  END IF;

  INSERT INTO o_trato_logs (match_id, user_requesting, user_accepting, trato_version,
    ip_requesting)
    VALUES (p_match_id, v_user_id, v_other_id, 'v1.0',
      COALESCE(
        NULLIF(current_setting('request.header.x-forwarded-for', true), ''),
        NULLIF(current_setting('request.header.x-real-ip', true), ''),
        inet_client_addr()::text
      ))
    RETURNING id INTO v_id;

  RETURN jsonb_build_object('success', true, 'trato_id', v_id);
END;
$$;

-- accept_trato
CREATE OR REPLACE FUNCTION accept_trato(p_trato_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_status  text;
  v_accepting uuid;
BEGIN
  SELECT status, user_accepting INTO v_status, v_accepting
    FROM o_trato_logs WHERE id = p_trato_id;

  IF v_status IS NULL   THEN RETURN jsonb_build_object('success', false, 'error', 'not_found'); END IF;
  IF v_accepting <> v_user_id THEN RETURN jsonb_build_object('success', false, 'error', 'not_authorized'); END IF;
  IF v_status <> 'pending'    THEN RETURN jsonb_build_object('success', false, 'error', 'invalid_status'); END IF;

  -- Trigger fn_set_accepted_at preenche accepted_at e ip_accepting automaticamente
  UPDATE o_trato_logs SET status = 'accepted' WHERE id = p_trato_id;

  RETURN jsonb_build_object('success', true);
END;
$$;

-- revoke_trato
CREATE OR REPLACE FUNCTION revoke_trato(p_trato_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_status  text;
  v_req     uuid;
  v_acc     uuid;
BEGIN
  SELECT status, user_requesting, user_accepting INTO v_status, v_req, v_acc
    FROM o_trato_logs WHERE id = p_trato_id;

  IF v_status IS NULL THEN RETURN jsonb_build_object('success', false, 'error', 'not_found'); END IF;
  IF v_user_id NOT IN (v_req, v_acc) THEN RETURN jsonb_build_object('success', false, 'error', 'not_authorized'); END IF;
  IF v_status = 'revoked' THEN RETURN jsonb_build_object('success', false, 'error', 'already_revoked'); END IF;

  -- Proposta ainda não aceita: cancela (delete permitido)
  IF v_status = 'pending' THEN
    DELETE FROM o_trato_logs WHERE id = p_trato_id;
    RETURN jsonb_build_object('success', true, 'action', 'cancelled');
  END IF;

  -- Aceito → revogar (trigger imutabilidade permite só isso)
  UPDATE o_trato_logs
    SET status = 'revoked', revoked_by = v_user_id, revoked_at = now()
    WHERE id = p_trato_id;

  RETURN jsonb_build_object('success', true, 'action', 'revoked');
END;
$$;

-- get_trato_status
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
    'revoked_at',       r.revoked_at,
    'trato_version',    r.trato_version,
    'i_am_requesting',  r.user_requesting = v_user_id
  );
END;
$$;

-- confirm_date
CREATE OR REPLACE FUNCTION confirm_date(p_match_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  -- Exige trato aceito ou revogado (indica que houve encontro)
  IF NOT EXISTS (
    SELECT 1 FROM o_trato_logs
    WHERE match_id = p_match_id AND status IN ('accepted', 'revoked')
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'no_accepted_trato');
  END IF;

  UPDATE matches
    SET date_confirmed_at = now()
    WHERE id = p_match_id
      AND v_user_id IN (user1_id, user2_id)
      AND date_confirmed_at IS NULL;

  RETURN jsonb_build_object('success', true);
END;
$$;

-- submit_review (só tags, sem texto livre — prevenção de cyberbullying)
CREATE OR REPLACE FUNCTION submit_review(
  p_match_id uuid,
  p_stars    smallint,
  p_tags     text[]
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user_id  uuid := auth.uid();
  v_other_id uuid;
  v_rev_id   uuid;
BEGIN
  IF p_stars NOT BETWEEN 1 AND 5 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_stars');
  END IF;

  SELECT CASE WHEN user1_id = v_user_id THEN user2_id ELSE user1_id END
    INTO v_other_id
    FROM matches WHERE id = p_match_id AND v_user_id IN (user1_id, user2_id);

  IF v_other_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'match_not_found');
  END IF;

  -- Review só disponível após O Trato ter sido aceito
  IF NOT EXISTS (
    SELECT 1 FROM o_trato_logs
    WHERE match_id = p_match_id AND status IN ('accepted', 'revoked')
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'no_trato');
  END IF;

  INSERT INTO reviews (reviewer_id, reviewed_id, match_id, stars, tags)
    VALUES (v_user_id, v_other_id, p_match_id, p_stars, p_tags)
    RETURNING id INTO v_rev_id;

  RETURN jsonb_build_object('success', true, 'review_id', v_rev_id);
END;
$$;

-- ============================================================
-- Permissões
-- ============================================================
GRANT EXECUTE ON FUNCTION propose_trato(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION accept_trato(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION revoke_trato(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION get_trato_status(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION confirm_date(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION submit_review(uuid, smallint, text[]) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM
-- ============================================================
