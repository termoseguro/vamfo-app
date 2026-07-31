-- ============================================================
--  079_ai_selftest_dispatch.sql
--  Testa a ResenhIA ponta a ponta com o prompt REAL da persona.
--
--  Por que pelo banco: o modo selftest da chat-with-ai exige a
--  service_role key, que só o banco tem (Vault). Assim validamos
--  provedor + chave + qualidade sem precisar de usuário logado.
--
--  Frases: exatamente as que o Rafa reportou como quebradas.
--  Resultado lido na migration seguinte (pg_net envia após COMMIT).
--  Diagnóstico puro — não grava mensagem nem consome cota.
-- ============================================================

DO $$
DECLARE
  v_key text := vamfo_service_key();
BEGIN
  IF v_key IS NULL OR btrim(v_key) = '' THEN
    RAISE EXCEPTION 'service_role_key ausente no Vault';
  END IF;

  PERFORM net.http_post(
    url  := 'https://ymcopfhkxewuiouyonqg.supabase.co/functions/v1/chat-with-ai',
    body := jsonb_build_object(
      'selftest',     true,
      'persona_slug', 'a01',
      'messages', jsonb_build_array(
        jsonb_build_object('role','user','content','e aí bora?'),
        jsonb_build_object('role','user','content','tu é difícil hein'),
        jsonb_build_object('role','user','content','sou o cara certo pra você, vamo?'),
        jsonb_build_object('role','user','content','vi que você viaja, que lugar marcou mais?')
      )
    ),
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || v_key
    )
  );
  RAISE NOTICE 'selftest da ResenhIA disparado';
END;
$$;
