-- ============================================================
--  084_ai_diag_dispatch.sql
--  Dispara o selftest com diagnóstico por modelo (descobre por que
--  o Gemini estava caindo para o fallback do OpenRouter).
--  Diagnóstico puro. SAFE TO RE-RUN.
-- ============================================================

DO $$
DECLARE v_key text := vamfo_service_key();
BEGIN
  PERFORM net.http_post(
    url  := 'https://ymcopfhkxewuiouyonqg.supabase.co/functions/v1/chat-with-ai',
    body := jsonb_build_object(
      'selftest',     true,
      'persona_slug', 'a01',
      'messages', jsonb_build_array(
        jsonb_build_object('role','user','content','e aí bora?')
      )
    ),
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || v_key
    ),
    timeout_milliseconds := 55000
  );
  RAISE NOTICE 'diagnostico disparado';
END;
$$;
