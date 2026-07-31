-- ============================================================
--  067_push_config_via_vault.sql
--  Push notifications: migrar a configuração para o Vault
--
--  PROBLEMA (descoberto em 2026-07-31):
--    A migration 037 lia a config via current_setting('app.*'),
--    que exige `ALTER DATABASE postgres SET ...`. O Supabase
--    restringiu esse comando — o papel do SQL Editor não é mais
--    superusuário e devolve:
--      ERROR: 42501: permission denied to set parameter
--    Resultado: era IMPOSSÍVEL configurar o push nesse projeto.
--
--  SOLUÇÃO: Supabase Vault (`vault.create_secret`), que é o
--  caminho oficial hoje e ainda é mais seguro — o segredo fica
--  criptografado, não em um parâmetro de sessão em texto claro.
--
--  A URL do projeto NÃO é segredo (aparece no bundle do app), então
--  fica embutida como padrão. Só a service_role key vai ao Vault.
--
--  Ordem de leitura da chave (tolerante a qualquer cenário):
--    1. Vault  (secret 'service_role_key')  ← recomendado
--    2. current_setting('app.service_role_key')  ← legado
--
--  SAFE TO RE-RUN.
-- ============================================================

CREATE EXTENSION IF NOT EXISTS supabase_vault WITH SCHEMA vault;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'supabase_vault') THEN
    RAISE NOTICE 'supabase_vault DISPONIVEL';
  ELSE
    RAISE WARNING 'supabase_vault indisponivel — push seguira usando current_setting';
  END IF;
END;
$$;


-- ── Helper: lê a chave (Vault → fallback legado) ─────────────
CREATE OR REPLACE FUNCTION vamfo_service_key()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, vault
AS $$
DECLARE
  v_key text;
BEGIN
  BEGIN
    SELECT decrypted_secret INTO v_key
      FROM vault.decrypted_secrets
     WHERE name = 'service_role_key'
     LIMIT 1;
  EXCEPTION WHEN OTHERS THEN
    v_key := NULL;
  END;

  IF v_key IS NULL OR btrim(v_key) = '' THEN
    v_key := current_setting('app.service_role_key', true);
  END IF;

  RETURN v_key;
END;
$$;

REVOKE ALL ON FUNCTION vamfo_service_key() FROM PUBLIC, anon, authenticated;


-- ── internal_dispatch_push v2 — URL fixa + chave do Vault ────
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
  v_url     text;
  v_key     text;
  v_payload text;
BEGIN
  -- URL do projeto é informação pública (está no bundle do app).
  -- current_setting continua tendo prioridade para permitir apontar
  -- para outro ambiente (staging) sem alterar código.
  v_url := COALESCE(
    NULLIF(current_setting('app.supabase_url', true), ''),
    'https://ymcopfhkxewuiouyonqg.supabase.co'
  );

  v_key := vamfo_service_key();

  IF v_key IS NULL OR btrim(v_key) = '' THEN
    RETURN;  -- sem chave configurada: silencioso, nunca quebra a transação
  END IF;

  v_payload := jsonb_build_object(
    'target_user_id', p_target_user_id,
    'title',          p_title,
    'body',           p_body,
    'data',           p_data
  )::text;

  PERFORM net.http_post(
    url     := v_url || '/functions/v1/send-push',
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || v_key
    ),
    body    := convert_to(v_payload, 'UTF8')
  );
EXCEPTION WHEN OTHERS THEN
  NULL;  -- push é best-effort: jamais bloqueia a transação principal
END;
$$;

REVOKE ALL ON FUNCTION internal_dispatch_push(uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION internal_dispatch_push(uuid, text, text, jsonb) TO service_role;


-- ── Diagnóstico: confere a config SEM revelar a chave ────────
CREATE OR REPLACE FUNCTION push_config_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key text := vamfo_service_key();
  v_has_net boolean;
BEGIN
  SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') INTO v_has_net;

  RETURN jsonb_build_object(
    'chave_configurada', (v_key IS NOT NULL AND btrim(v_key) <> ''),
    'chave_tamanho',     COALESCE(length(v_key), 0),   -- só o tamanho, nunca o valor
    'url', COALESCE(
      NULLIF(current_setting('app.supabase_url', true), ''),
      'https://ymcopfhkxewuiouyonqg.supabase.co'
    ),
    'pg_net_ativo',      v_has_net,
    'pronto_para_push',  (v_key IS NOT NULL AND btrim(v_key) <> '' AND v_has_net)
  );
END;
$$;

REVOKE ALL ON FUNCTION push_config_status() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION push_config_status() TO service_role;


NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 067_push_config_via_vault.sql
--
-- PARA O DONO — rode UMA vez no SQL Editor (troque a chave):
--
--   SELECT vault.create_secret(
--     'COLE_A_SERVICE_ROLE_KEY_AQUI',
--     'service_role_key',
--     'Usada pelos triggers de push (internal_dispatch_push)'
--   );
--
-- Conferir depois (não mostra a chave, só o status):
--   SELECT push_config_status();
-- ============================================================
