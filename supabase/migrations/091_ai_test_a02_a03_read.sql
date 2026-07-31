-- ============================================================
--  091_ai_test_a02_a03_read.sql
--  Lê as respostas de a02 e a03. Diagnóstico puro. SAFE TO RE-RUN.
-- ============================================================

DO $$
DECLARE
  resp record; v_json jsonb; r jsonb;
BEGIN
  FOR resp IN
    SELECT COALESCE(content, error_msg, '{}') AS corpo
      FROM net._http_response ORDER BY id DESC LIMIT 2
  LOOP
    BEGIN v_json := resp.corpo::jsonb;
    EXCEPTION WHEN OTHERS THEN CONTINUE; END;

    FOR r IN SELECT jsonb_array_elements(v_json->'results') LOOP
      RAISE NOTICE 'PERSONA % | "%" -> "%" [%]',
        v_json->>'persona',
        r->>'user',
        regexp_replace(COALESCE(r->>'ia', r->>'erro','?'),'\s+',' ','g'),
        COALESCE(r->>'model','-');
    END LOOP;
  END LOOP;
END;
$$;
