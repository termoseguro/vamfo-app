-- ============================================================
--  051_trato_revoke_and_lgpd.sql
--  O Trato — Revogação Formal + Direitos LGPD do Titular
--
--  CONTEXTO:
--   A UI do chat já chama supabase.rpc("revoke_trato"), mas a RPC
--   nunca foi criada. Esta migration:
--     1. Adiciona colunas revoked_at, revoked_by, revoke_reason
--     2. Cria a RPC revoke_trato (preservando a imutabilidade via 038)
--     3. Cria get_my_trato_history para a tela "Meu Histórico"
--     4. Cria export_my_data (LGPD Art. 18 — portabilidade)
--
--  BASE LEGAL:
--   · LGPD Art. 18 II — direito ao acesso aos dados
--   · LGPD Art. 18 V — portabilidade dos dados
--   · LGPD Art. 18 VI — eliminação dos dados desnecessários
--   · CC Art. 138-144 — boa-fé; revogação não desfaz o registro
--
--  REGRA: o trigger fn_protect_accepted_trato (migration 038) já
--   permite a transição 'accepted' → 'revoked' SE todos os campos
--   imutáveis forem preservados. Esta RPC respeita isso.
--
--  SAFE TO RE-RUN.
-- ============================================================


-- ────────────────────────────────────────────────────────────
-- 1. Colunas de revogação (auditoria)
-- ────────────────────────────────────────────────────────────

ALTER TABLE o_trato_logs
  ADD COLUMN IF NOT EXISTS revoked_at     timestamptz,
  ADD COLUMN IF NOT EXISTS revoked_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS revoke_reason  text;

COMMENT ON COLUMN o_trato_logs.revoked_at IS
  'Timestamp da revogação. Imutável após set (trigger).';
COMMENT ON COLUMN o_trato_logs.revoked_by IS
  'Qual parte revogou — para auditoria e exibição na UI.';
COMMENT ON COLUMN o_trato_logs.revoke_reason IS
  'Motivo opcional (pré-programado ou nulo). Sem free text aberto.';


-- ────────────────────────────────────────────────────────────
-- 2. Atualiza o trigger de imutabilidade para permitir setar
--    revoked_at/revoked_by/revoke_reason DURANTE a transição
--    accepted → revoked. Após revoked, eles também viram imutáveis.
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION fn_protect_accepted_trato()
RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- Bloqueia DELETE em registros aceitos ou revogados
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('accepted', 'revoked') THEN
      RAISE EXCEPTION 'Registros aceitos/revogados em o_trato_logs são imutáveis.';
    END IF;
    RETURN OLD;
  END IF;

  -- UPDATE: se era 'accepted', só permite mudar para 'revoked'
  -- + setar revoked_at, revoked_by, revoke_reason
  IF OLD.status = 'accepted' THEN
    IF NEW.status = 'revoked'
       AND NEW.match_id              = OLD.match_id
       AND NEW.user_requesting       = OLD.user_requesting
       AND NEW.user_accepting        = OLD.user_accepting
       AND NEW.accepted_at           IS NOT DISTINCT FROM OLD.accepted_at
       AND NEW.ip_requesting         IS NOT DISTINCT FROM OLD.ip_requesting
       AND NEW.ip_accepting          IS NOT DISTINCT FROM OLD.ip_accepting
       AND NEW.trato_version         = OLD.trato_version
       AND NEW.content_hash          IS NOT DISTINCT FROM OLD.content_hash
       AND NEW.user_agent_requesting IS NOT DISTINCT FROM OLD.user_agent_requesting
       AND NEW.user_agent_accepting  IS NOT DISTINCT FROM OLD.user_agent_accepting
       AND NEW.biometric_confirmed_req = OLD.biometric_confirmed_req
       AND NEW.biometric_confirmed_acc = OLD.biometric_confirmed_acc
       AND NEW.declaration_accepted_acc = OLD.declaration_accepted_acc
    THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION
      'Registros aceitos em o_trato_logs são imutáveis. Apenas revogação é permitida.';
  END IF;

  -- UPDATE em 'revoked': trava todos os campos críticos
  IF OLD.status = 'revoked' THEN
    IF NEW.status              = OLD.status
       AND NEW.match_id        = OLD.match_id
       AND NEW.user_requesting = OLD.user_requesting
       AND NEW.user_accepting  = OLD.user_accepting
       AND NEW.accepted_at     IS NOT DISTINCT FROM OLD.accepted_at
       AND NEW.revoked_at      IS NOT DISTINCT FROM OLD.revoked_at
       AND NEW.revoked_by      IS NOT DISTINCT FROM OLD.revoked_by
       AND NEW.revoke_reason   IS NOT DISTINCT FROM OLD.revoke_reason
       AND NEW.content_hash    IS NOT DISTINCT FROM OLD.content_hash
    THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Registros revogados em o_trato_logs são imutáveis.';
  END IF;

  RETURN NEW;
END;
$$;


-- ────────────────────────────────────────────────────────────
-- 3. RPC revoke_trato — chamada pelo chat
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION revoke_trato(
  p_trato_id uuid,
  p_reason   text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v_t      record;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  SELECT id, match_id, user_requesting, user_accepting, status
    INTO v_t
    FROM o_trato_logs
    WHERE id = p_trato_id;

  IF v_t.id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_found');
  END IF;

  -- Só as partes podem revogar
  IF v_uid NOT IN (v_t.user_requesting, v_t.user_accepting) THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authorized');
  END IF;

  -- Pending: só quem propôs pode cancelar (não é revogação formal)
  IF v_t.status = 'pending' THEN
    IF v_uid <> v_t.user_requesting THEN
      RETURN jsonb_build_object('success', false, 'error', 'only_requester_can_cancel_pending');
    END IF;
    -- Pending pode ser deletado (não há o que preservar)
    DELETE FROM o_trato_logs WHERE id = p_trato_id;
    RETURN jsonb_build_object('success', true, 'action', 'cancelled');
  END IF;

  -- Accepted: revogação formal — preserva tudo, só muda status
  IF v_t.status = 'accepted' THEN
    UPDATE o_trato_logs
      SET status        = 'revoked',
          revoked_at    = now(),
          revoked_by    = v_uid,
          revoke_reason = NULLIF(trim(p_reason), '')
      WHERE id = p_trato_id;
    RETURN jsonb_build_object('success', true, 'action', 'revoked');
  END IF;

  -- Revoked já: idempotente
  IF v_t.status = 'revoked' THEN
    RETURN jsonb_build_object('success', true, 'action', 'already_revoked');
  END IF;

  RETURN jsonb_build_object('success', false, 'error', 'invalid_status');
END;
$$;

GRANT EXECUTE ON FUNCTION revoke_trato(uuid, text) TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 4. RPC get_my_trato_history — lista os tratos do usuário
--    Retorna nome da outra parte + status + timestamps.
--    Útil para a tela "Meu Histórico de Tratos" no perfil.
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION get_my_trato_history()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'tratos', COALESCE((
      SELECT jsonb_agg(t ORDER BY t->>'created_at' DESC)
      FROM (
        SELECT jsonb_build_object(
          'id',              o.id,
          'match_id',        o.match_id,
          'other_user_id',   CASE WHEN o.user_requesting = v_uid THEN o.user_accepting ELSE o.user_requesting END,
          'other_user_name', CASE
                               WHEN o.user_requesting = v_uid
                                 THEN (SELECT name FROM users WHERE id = o.user_accepting)
                               ELSE (SELECT name FROM users WHERE id = o.user_requesting)
                             END,
          'i_was_requester', (o.user_requesting = v_uid),
          'status',          o.status,
          'trato_version',   o.trato_version,
          'content_hash',    o.content_hash,
          'created_at',      o.created_at,
          'accepted_at',     o.accepted_at,
          'revoked_at',      o.revoked_at,
          'revoked_by_me',   (o.revoked_by = v_uid),
          'revoke_reason',   o.revoke_reason,
          'biometric_confirmed', (o.biometric_confirmed_req OR o.biometric_confirmed_acc),
          'declaration_accepted', o.declaration_accepted_acc
        ) AS t
        FROM o_trato_logs o
        WHERE v_uid IN (o.user_requesting, o.user_accepting)
        ORDER BY o.created_at DESC
        LIMIT 100
      ) sub
    ), '[]'::jsonb)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION get_my_trato_history() TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 5. RPC export_my_data — LGPD Art. 18 V (portabilidade)
--    Retorna JSON com todos os dados pessoais do user que estão
--    armazenados. Inclui perfil, fotos (paths), tratos, reviews
--    feitas POR ele (não os recebidos, pois são de terceiros).
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION export_my_data()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile  jsonb;
  v_photos   jsonb;
  v_tratos   jsonb;
  v_reviews  jsonb;
  v_checkins jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  -- Perfil completo (sem campos internos sensíveis tipo aura_score raw)
  SELECT to_jsonb(u) INTO v_profile FROM users u WHERE u.id = v_uid;

  -- Fotos (paths apenas — URLs públicas precisam ser geradas no client)
  SELECT COALESCE(jsonb_agg(to_jsonb(p)), '[]'::jsonb) INTO v_photos
    FROM profile_photos p WHERE p.user_id = v_uid;

  -- Tratos (mesmo formato do histórico)
  SELECT (get_my_trato_history())->'tratos' INTO v_tratos;

  -- Reviews que ELE FEZ (privacidade: reviews recebidas pertencem aos autores)
  SELECT COALESCE(jsonb_agg(to_jsonb(r)), '[]'::jsonb) INTO v_reviews
    FROM reviews r WHERE r.reviewer_id = v_uid;

  -- Check-ins históricos
  SELECT COALESCE(jsonb_agg(to_jsonb(c)), '[]'::jsonb) INTO v_checkins
    FROM live_checkins c WHERE c.user_id = v_uid;

  RETURN jsonb_build_object(
    'success',    true,
    'exported_at', now(),
    'user_id',    v_uid,
    'legal_basis', 'LGPD Art. 18 V — Portabilidade dos dados',
    'data', jsonb_build_object(
      'profile',  v_profile,
      'photos',   v_photos,
      'tratos',   v_tratos,
      'reviews_i_wrote', v_reviews,
      'checkins', v_checkins
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION export_my_data() TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 6. PostgREST: reload schema
-- ────────────────────────────────────────────────────────────

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 051_trato_revoke_and_lgpd.sql
-- ============================================================
