-- ============================================================
--  081_ai_selftest_retry.sql
--  Refaz o selftest com timeout adequado.
--
--  A 079 estourou o timeout PADRÃO do pg_net (5000 ms) — geração de
--  IA leva mais que isso. net.http_post aceita timeout_milliseconds.
--  Reduzido para 2 frases para caber com folga.
--
--  Diagnóstico puro. SAFE TO RE-RUN.
-- ============================================================

DO $$
DECLARE
  v_key text := vamfo_service_key();
BEGIN
  PERFORM net.http_post(
    url  := 'https://ymcopfhkxewuiouyonqg.supabase.co/functions/v1/chat-with-ai',
    body := jsonb_build_object(
      'selftest',     true,
      'persona_slug', 'a01',
      'messages', jsonb_build_array(
        jsonb_build_object('role','user','content','e aí bora?'),
        jsonb_build_object('role','user','content','tu é difícil hein')
      )
    ),
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || v_key
    ),
    timeout_milliseconds := 55000
  );
  RAISE NOTICE 'selftest redisparado (timeout 55s)';
END;
$$;
