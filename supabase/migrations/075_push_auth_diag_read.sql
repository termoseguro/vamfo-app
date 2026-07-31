-- ============================================================
--  075_push_auth_diag_read.sql
--  Lê o diagnóstico de auth devolvido pela send-push.
--  Diagnóstico puro. SAFE TO RE-RUN.
-- ============================================================

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT status_code, LEFT(COALESCE(content, error_msg, '(vazio)'), 300) AS corpo
      FROM net._http_response
     ORDER BY id DESC
     LIMIT 2
  LOOP
    RAISE NOTICE 'RESPOSTA => HTTP % | %', r.status_code, r.corpo;
  END LOOP;
END;
$$;
