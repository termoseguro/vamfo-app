-- ============================================================
--  068_ensure_pg_net.sql
--  Garante a extensão pg_net (chamadas HTTP do banco).
--  Sem ela, internal_dispatch_push falha silenciosamente e
--  nenhuma notificação sai — mesmo com a chave configurada.
--  SAFE TO RE-RUN.
-- ============================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    RAISE NOTICE 'pg_net JA ATIVO';
  ELSE
    BEGIN
      CREATE EXTENSION pg_net WITH SCHEMA extensions;
      RAISE NOTICE 'pg_net ATIVADO por esta migration';
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'pg_net NAO pode ser ativado (%). Habilite em Database > Extensions.', SQLERRM;
    END;
  END IF;
END;
$$;

-- Status final (aparece no log do db push)
DO $$
DECLARE
  v jsonb;
BEGIN
  SELECT push_config_status() INTO v;
  RAISE NOTICE 'STATUS DO PUSH: %', v::text;
END;
$$;

-- ============================================================
-- FIM — 068_ensure_pg_net.sql
-- ============================================================
