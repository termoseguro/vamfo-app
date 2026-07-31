-- ============================================================
--  080_ai_selftest_result.sql
--  Lê as respostas geradas no selftest da 079.
--  Diagnóstico puro. SAFE TO RE-RUN.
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
    RAISE NOTICE '%', LEFT(r.corpo, 1800);
  END LOOP;
END;
$$;
