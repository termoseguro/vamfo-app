-- ============================================================
--  073_push_selftest_final.sql
--  Lê o resultado do disparo feito na 072 (após o COMMIT).
--
--  Esperado: HTTP 200 vindo da send-push (autenticou, não achou
--  token para o UUID inexistente e retornou). 403 significaria
--  chave errada; 404, função não deployada.
--
--  Diagnóstico puro. SAFE TO RE-RUN.
-- ============================================================

DO $$
DECLARE
  r       record;
  v_achou boolean := false;
BEGIN
  FOR r IN
    SELECT status_code,
           LEFT(COALESCE(content, error_msg, '(sem corpo)'), 140) AS corpo,
           created
      FROM net._http_response
     ORDER BY id DESC
     LIMIT 3
  LOOP
    v_achou := true;
    RAISE NOTICE 'PUSH => HTTP % | % | %', r.status_code, r.corpo, r.created;
  END LOOP;

  IF NOT v_achou THEN
    RAISE WARNING 'Ainda sem resposta HTTP registrada.';
  END IF;
END;
$$;

-- ============================================================
-- FIM — 073_push_selftest_final.sql
-- ============================================================
