-- ============================================================
--  072_fix_push_http_signature.sql
--  🔴 CORREÇÃO REAL DO PUSH (2026-07-31)
--
--  CAUSA RAIZ (achada com diagnóstico sem try/catch):
--    net.http_post(url => text, headers => jsonb, body => bytea)
--    does not exist                              (SQLSTATE 42883)
--
--    A migration 037 mandava o corpo como BYTEA (convert_to(...)),
--    mas a assinatura do pg_net espera JSONB:
--      net.http_post(url text, body jsonb, params jsonb,
--                    headers jsonb, timeout_milliseconds int)
--
--    Como internal_dispatch_push engolia toda exceção, a chamada
--    falhava em silêncio. Ou seja: o push NUNCA funcionou e não
--    funcionaria nem com a chave certa. A configuração do Vault
--    era necessária, mas não suficiente.
--
--  Além do fix: o catch passa a emitir WARNING (vai para os logs
--  do Postgres) em vez de sumir. Continua não bloqueando nada.
--
--  SAFE TO RE-RUN.
-- ============================================================

CREATE OR REPLACE FUNCTION internal_dispatch_push(
  p_target_user_id uuid,
  p_title          text,
  p_body           text,
  p_data           jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text;
  v_key text;
BEGIN
  v_url := COALESCE(
    NULLIF(current_setting('app.supabase_url', true), ''),
    'https://ymcopfhkxewuiouyonqg.supabase.co'
  );

  v_key := vamfo_service_key();

  IF v_key IS NULL OR btrim(v_key) = '' THEN
    RAISE WARNING '[push] service_role_key ausente no Vault — notificacao descartada';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url     := v_url || '/functions/v1/send-push',
    body    := jsonb_build_object(          -- ← JSONB (era bytea: o bug)
      'target_user_id', p_target_user_id,
      'title',          p_title,
      'body',           p_body,
      'data',           p_data
    ),
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || v_key
    )
  );
EXCEPTION WHEN OTHERS THEN
  -- Push é best-effort: nunca bloqueia a transação de negócio.
  -- Mas agora deixa rastro nos logs em vez de sumir.
  RAISE WARNING '[push] falha ao despachar: % (%)', SQLERRM, SQLSTATE;
END;
$$;

REVOKE ALL ON FUNCTION internal_dispatch_push(uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION internal_dispatch_push(uuid, text, text, jsonb) TO service_role;


-- Dispara um teste (a leitura do resultado vai na próxima migration,
-- porque o pg_net só envia depois do COMMIT)
DO $$
BEGIN
  PERFORM internal_dispatch_push(
    '00000000-0000-0000-0000-000000000000'::uuid,
    'VAMFO selftest',
    'Verificacao do pipeline apos correcao',
    jsonb_build_object('selftest', true)
  );
  RAISE NOTICE 'selftest disparado — resultado na proxima migration';
END;
$$;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 072_fix_push_http_signature.sql
-- ============================================================
