-- ============================================================
--  070_push_selftest_result.sql
--  Lê o resultado do disparo feito na 069.
--
--  Por que em outra migration: o pg_net grava a requisição numa
--  fila e o worker em background só a enxerga DEPOIS do COMMIT.
--  Verificar na mesma transação sempre acusaria "nada aconteceu".
--
--  Diagnóstico puro. SAFE TO RE-RUN.
-- ============================================================

DO $$
DECLARE
  r         record;
  v_fila    integer := -1;
  v_achou   boolean := false;
BEGIN
  -- Ainda tem coisa na fila?
  BEGIN
    EXECUTE 'SELECT count(*) FROM net.http_request_queue' INTO v_fila;
  EXCEPTION WHEN OTHERS THEN
    v_fila := -1;
  END;
  RAISE NOTICE 'Requisicoes ainda na fila: %', v_fila;

  -- Últimas respostas HTTP registradas
  FOR r IN
    SELECT status_code,
           LEFT(COALESCE(content, error_msg, '(sem corpo)'), 130) AS corpo,
           created
      FROM net._http_response
     ORDER BY id DESC
     LIMIT 5
  LOOP
    v_achou := true;
    RAISE NOTICE 'PUSH => HTTP % | % | %', r.status_code, r.corpo, r.created;
  END LOOP;

  IF NOT v_achou THEN
    RAISE WARNING 'Nenhuma resposta HTTP encontrada. Se a fila acima estiver > 0, o worker do pg_net pode estar parado.';
  END IF;
END;
$$;

-- ============================================================
-- FIM — 070_push_selftest_result.sql
-- ============================================================
