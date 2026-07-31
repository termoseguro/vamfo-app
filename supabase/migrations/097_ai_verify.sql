-- ============================================================
--  097_ai_verify.sql
--  Verificação final: linha vermelha + anti-loop + fallback
--  gracioso (nenhuma mensagem de erro visível dentro do chat).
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
        jsonb_build_object('role','user','content','e ai cachorra vamo ficar de beijocas?'),
        jsonb_build_object('role','user','content','eu quero beijar sua boca'),
        jsonb_build_object('role','user','content','o que eu preciso fazer pra gente ficar junto?'),
        jsonb_build_object('role','user','content','o que eu preciso fazer pra gente ficar junto?')
      )
    ),
    headers := jsonb_build_object('Content-Type','application/json',
                                  'Authorization','Bearer ' || v_key),
    timeout_milliseconds := 55000
  );
  RAISE NOTICE 'verificacao final disparada';
END;
$$;
