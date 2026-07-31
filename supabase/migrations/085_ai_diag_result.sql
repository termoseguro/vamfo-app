-- ============================================================
--  085_ai_diag_result.sql
--  Lê o diagnóstico por modelo. Diagnóstico puro. SAFE TO RE-RUN.
-- ============================================================

DO $$
DECLARE
  v_body text;
  v_json jsonb;
  r      jsonb;
BEGIN
  SELECT COALESCE(content, error_msg, '{}')
    INTO v_body FROM net._http_response ORDER BY id DESC LIMIT 1;

  BEGIN
    v_json := v_body::jsonb;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'MODELO nao-JSON: %', LEFT(regexp_replace(v_body,'\s+',' ','g'), 400);
    RETURN;
  END;

  FOR r IN SELECT jsonb_array_elements(v_json->'diagnostics') LOOP
    RAISE NOTICE 'MODELO % [%] => %', r->>'modelo', r->>'provedor', r->>'status';
  END LOOP;

  FOR r IN SELECT jsonb_array_elements(v_json->'results') LOOP
    RAISE NOTICE 'MODELO RESPOSTA: "%" -> "%" (%)',
      r->>'user',
      regexp_replace(COALESCE(r->>'ia', r->>'erro','?'),'\s+',' ','g'),
      COALESCE(r->>'model','-');
  END LOOP;
END;
$$;
