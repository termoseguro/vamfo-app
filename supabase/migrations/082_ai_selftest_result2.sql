-- ============================================================
--  082_ai_selftest_result2.sql
--  Resultado do selftest da 081. Diagnóstico puro. SAFE TO RE-RUN.
-- ============================================================

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT status_code, COALESCE(content, error_msg, '(vazio)') AS corpo
      FROM net._http_response
     ORDER BY id DESC
     LIMIT 1
  LOOP
    RAISE NOTICE 'HTTP %', r.status_code;
    RAISE NOTICE '%', LEFT(r.corpo, 2000);
  END LOOP;
END;
$$;
