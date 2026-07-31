-- ============================================================
--  077_push_final_result.sql
--  Resultado do disparo da 076.
--
--  Esperado agora: HTTP 200. A send-push autentica, procura tokens
--  do UUID inexistente, não acha nenhum e retorna com sucesso —
--  provando que banco → pg_net → edge function → auth está inteiro.
--
--  Diagnóstico puro. SAFE TO RE-RUN.
-- ============================================================

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT status_code, LEFT(COALESCE(content, error_msg, '(vazio)'), 200) AS corpo, created
      FROM net._http_response
     ORDER BY id DESC
     LIMIT 2
  LOOP
    RAISE NOTICE 'PUSH => HTTP % | % | %', r.status_code, r.corpo, r.created;
  END LOOP;
END;
$$;
