-- ============================================================
--  095_ai_final_antiloop_test.sql
--  Reteste do chat quebrado, agora com:
--   • histórico corrigido (mais recentes, não mais antigas)
--   • linha vermelha resolvida no servidor (sem IA)
--   • penalidades + guard determinístico anti-repetição
--   • filtro de CoT ampliado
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
        jsonb_build_object('role','user','content','voce que é o amor da minha vida'),
        jsonb_build_object('role','user','content','o que eu preciso fazer pra gente ficar junto?'),
        jsonb_build_object('role','user','content','o que eu preciso fazer pra gente ficar junto?'),
        jsonb_build_object('role','user','content','beleza, e o que voce gosta de fazer no fim de semana?')
      )
    ),
    headers := jsonb_build_object('Content-Type','application/json',
                                  'Authorization','Bearer ' || v_key),
    timeout_milliseconds := 55000
  );
  RAISE NOTICE 'reteste final disparado';
END;
$$;
