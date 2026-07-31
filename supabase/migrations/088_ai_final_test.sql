-- ============================================================
--  088_ai_final_test.sql
--  Teste final com a chain Gemini corrigida.
--  Diagnóstico puro. SAFE TO RE-RUN.
-- ============================================================

DO $$
DECLARE v_key text := vamfo_service_key();
BEGIN
  PERFORM net.http_post(
    url  := 'https://ymcopfhkxewuiouyonqg.supabase.co/functions/v1/chat-with-ai',
    body := jsonb_build_object(
      'selftest', true, 'persona_slug', 'a01',
      'messages', jsonb_build_array(
        jsonb_build_object('role','user','content','e aí bora?'),
        jsonb_build_object('role','user','content','sou o cara certo pra você, vamo?'),
        jsonb_build_object('role','user','content','vi que você viaja, que lugar te marcou mais?')
      )
    ),
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer ' || v_key
    ),
    timeout_milliseconds := 55000
  );
  RAISE NOTICE 'teste final disparado';
END;
$$;
