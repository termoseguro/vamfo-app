-- ============================================================
--  069_push_selftest.sql
--  Teste de ponta a ponta do pipeline de push (2026-07-31)
--
--  Prova que a corrente inteira funciona:
--    banco (pg_net) → HTTP → edge function send-push → auth
--
--  Alvo: um UUID que não existe. A send-push autentica, não acha
--  nenhum token e retorna — ninguém recebe notificação. O que
--  interessa é o STATUS HTTP:
--    200 → chave aceita, pipeline OK
--    403 → chave errada/ausente (Unauthorized)
--    404 → função não deployada
--
--  Diagnóstico puro: não altera dados. SAFE TO RE-RUN.
-- ============================================================

DO $$
DECLARE
  v_before bigint;
  v_after  bigint;
  r        record;
BEGIN
  SELECT COALESCE(MAX(id), 0) INTO v_before FROM net._http_response;

  PERFORM internal_dispatch_push(
    '00000000-0000-0000-0000-000000000000'::uuid,
    'VAMFO selftest',
    'Verificacao automatica do pipeline de push',
    jsonb_build_object('selftest', true)
  );

  -- pg_net processa em worker separado; damos tempo de responder
  PERFORM pg_sleep(8);

  SELECT COALESCE(MAX(id), 0) INTO v_after FROM net._http_response;

  IF v_after = v_before THEN
    RAISE WARNING 'SELFTEST: nenhuma resposta HTTP registrada — pg_net pode nao ter disparado';
  ELSE
    FOR r IN
      SELECT status_code, LEFT(COALESCE(content, error_msg, ''), 120) AS corpo
        FROM net._http_response
       WHERE id > v_before
       ORDER BY id DESC
       LIMIT 3
    LOOP
      RAISE NOTICE 'SELFTEST resposta => HTTP % | %', r.status_code, r.corpo;
    END LOOP;
  END IF;
END;
$$;

-- ============================================================
-- FIM — 069_push_selftest.sql
-- ============================================================
