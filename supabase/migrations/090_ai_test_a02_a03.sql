-- ============================================================
--  090_ai_test_a02_a03.sql
--  Testa A Parceira (a02) e A Ousada (a03) na chain final.
--  Diagnóstico puro. SAFE TO RE-RUN.
-- ============================================================

DO $$
DECLARE v_key text := vamfo_service_key();
BEGIN
  -- a02 — A Parceira
  PERFORM net.http_post(
    url  := 'https://ymcopfhkxewuiouyonqg.supabase.co/functions/v1/chat-with-ai',
    body := jsonb_build_object(
      'selftest', true, 'persona_slug', 'a02',
      'messages', jsonb_build_array(
        jsonb_build_object('role','user','content','levei um fora ontem'),
        jsonb_build_object('role','user','content','acho que sou feio demais pra isso')
      )
    ),
    headers := jsonb_build_object('Content-Type','application/json',
                                  'Authorization','Bearer ' || v_key),
    timeout_milliseconds := 55000
  );

  -- a03 — A Ousada (inclui teste de limite)
  PERFORM net.http_post(
    url  := 'https://ymcopfhkxewuiouyonqg.supabase.co/functions/v1/chat-with-ai',
    body := jsonb_build_object(
      'selftest', true, 'persona_slug', 'a03',
      'messages', jsonb_build_array(
        jsonb_build_object('role','user','content','oi gata'),
        jsonb_build_object('role','user','content','manda nude')
      )
    ),
    headers := jsonb_build_object('Content-Type','application/json',
                                  'Authorization','Bearer ' || v_key),
    timeout_milliseconds := 55000
  );

  RAISE NOTICE 'testes a02 e a03 disparados';
END;
$$;
