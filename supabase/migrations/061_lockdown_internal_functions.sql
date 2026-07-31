-- ============================================================
--  061_lockdown_internal_functions.sql
--  HOTFIX DE SEGURANÇA — 2026-07-30
--
--  ACHADO (probe real via anon key): funções "internas sem GRANT"
--  eram EXECUTÁVEIS por qualquer caller. O template do Supabase
--  concede EXECUTE em funções novas para PUBLIC/anon/authenticated
--  por default — a premissa "sem GRANT = sem acesso" (migrations
--  017/018) era FALSA. Impacto antes deste fix:
--    • award_jornada_xp(qualquer_user, 99999) → XP infinito
--    • update_quest_progress(qualquer_user, ...) → quests forjadas
--    • credit_coin_purchase(...) → tentativa de crédito direto
--
--  Correção em 2 camadas:
--   1. REVOKE explícito nas internas existentes (DO-block tolerante
--      a assinatura ausente, p/ ambientes parciais).
--   2. ALTER DEFAULT PRIVILEGES: funções futuras nascem TRANCADAS
--      para anon/authenticated — o GRANT explícito (que todas as
--      migrations deste repo já fazem para RPCs de client) passa a
--      ser obrigatório de fato.
--
--  service_role mantém acesso (edge functions credit-coins/send-push).
--
--  SAFE TO RE-RUN.
-- ============================================================


-- ────────────────────────────────────────────────────────────
-- 1. Lockdown das funções internas existentes
-- ────────────────────────────────────────────────────────────

DO $$
DECLARE
  fn text;
  fns text[] := ARRAY[
    'update_quest_progress(uuid, text)',
    'award_jornada_xp(uuid, integer)',
    'unlock_jornada_premium(uuid)',
    'start_new_season(text, timestamptz)',
    'calculate_dynamic_aura()',
    'reset_season_rankings()',
    'cleanup_old_location_logs()',
    'calculate_profile_completion_sql(uuid)',
    'credit_coin_purchase(uuid, text, text, text)',
    'fn_send_push(uuid, text, text, jsonb)'
  ];
BEGIN
  FOREACH fn IN ARRAY fns LOOP
    BEGIN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn);
      RAISE NOTICE 'lockdown ok: %', fn;
    EXCEPTION WHEN undefined_function THEN
      RAISE NOTICE 'lockdown skip (nao existe): %', fn;
    END;
  END LOOP;
END;
$$;


-- ────────────────────────────────────────────────────────────
-- 2. Funções futuras nascem trancadas para clients
--    (toda RPC de client DEVE ter GRANT explícito — convenção
--    que o repo já segue em 100% das migrations)
-- ────────────────────────────────────────────────────────────

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;


-- ────────────────────────────────────────────────────────────
-- 3. PostgREST: reload schema
-- ────────────────────────────────────────────────────────────

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 061_lockdown_internal_functions.sql
-- ============================================================
