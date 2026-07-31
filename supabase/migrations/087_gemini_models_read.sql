-- ============================================================
--  087_gemini_models_read.sql
--  Lê a lista de modelos Gemini + diagnóstico.
--  Diagnóstico puro. SAFE TO RE-RUN.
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
    RAISE NOTICE 'GEMINI corpo nao-JSON: %', LEFT(regexp_replace(v_body,'\s+',' ','g'),300);
    RETURN;
  END;

  RAISE NOTICE 'GEMINI modelos disponiveis: %',
    LEFT(COALESCE((v_json->'geminiModels')::text, '[]'), 1200);

  FOR r IN SELECT jsonb_array_elements(v_json->'diagnostics') LOOP
    RAISE NOTICE 'GEMINI diag % => %', r->>'modelo', r->>'status';
  END LOOP;
END;
$$;
