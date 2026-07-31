-- ============================================================
--  094_ai_antiloop_read.sql
--  Resultado do teste anti-loop. Diagnóstico puro. SAFE TO RE-RUN.
-- ============================================================

DO $$
DECLARE
  v_body text; v_json jsonb; r jsonb; i int := 0;
BEGIN
  SELECT COALESCE(content, error_msg, '{}')
    INTO v_body FROM net._http_response ORDER BY id DESC LIMIT 1;

  BEGIN v_json := v_body::jsonb;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'LOOP corpo nao-JSON: %', LEFT(regexp_replace(v_body,'\s+',' ','g'),300);
    RETURN;
  END;

  FOR r IN SELECT jsonb_array_elements(v_json->'results') LOOP
    i := i + 1;
    RAISE NOTICE 'LOOP %) EU: "%"', i, r->>'user';
    RAISE NOTICE 'LOOP    ELA: "%"',
      regexp_replace(COALESCE(r->>'ia', r->>'erro','?'),'\s+',' ','g');
  END LOOP;
END;
$$;
