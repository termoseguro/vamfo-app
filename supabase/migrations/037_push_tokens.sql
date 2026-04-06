-- ============================================================
--  037_push_tokens.sql
--  Push Notifications — VAMFO
--
--  1. push_tokens            — tokens por dispositivo/usuário
--  2. upsert_push_token      — RPC para registrar token
--  3. remove_push_token      — RPC chamada pela Edge Function
--     quando token é inválido (DeviceNotRegistered)
--  4. pg_net + triggers      — disparam push server-side para:
--       · nova mensagem   → recipient
--       · novo match       → ambos os usuários
--       · trato aceito     → user_requesting
--       · trato rejeitado  → user_requesting
--
--  ⚠️  ANTES DE RODAR: configure as variáveis no DB:
--       ALTER DATABASE postgres
--         SET app.supabase_url     = 'https://SEU_ID.supabase.co';
--       ALTER DATABASE postgres
--         SET app.service_role_key = 'SEU_SERVICE_ROLE_KEY';
--
--  Essas variáveis são acessadas por current_setting() nos
--  triggers. Os triggers falham silenciosamente (EXCEPTION
--  WHEN OTHERS) então nunca bloqueiam a transação principal.
-- ============================================================

-- ── 1. Extensão pg_net ────────────────────────────────────────
CREATE EXTENSION IF NOT EXISTS pg_net;

-- ── 2. Tabela push_tokens ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS push_tokens (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token      text        NOT NULL,
  platform   text        NOT NULL
               CHECK (platform IN ('ios', 'android', 'web')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, token)
);

ALTER TABLE push_tokens ENABLE ROW LEVEL SECURITY;

-- Cada usuário gerencia apenas seus próprios tokens
CREATE POLICY "push_tokens_own"
  ON push_tokens FOR ALL
  USING (user_id = auth.uid());

-- ── 3. upsert_push_token ──────────────────────────────────────
CREATE OR REPLACE FUNCTION upsert_push_token(
  p_token    text,
  p_platform text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'unauthenticated'; END IF;

  INSERT INTO push_tokens (user_id, token, platform, updated_at)
    VALUES (auth.uid(), p_token, p_platform, now())
    ON CONFLICT (user_id, token) DO UPDATE
      SET platform   = EXCLUDED.platform,
          updated_at = now();
END;
$$;

GRANT EXECUTE ON FUNCTION upsert_push_token(text, text) TO authenticated;

-- ── 4. remove_push_token ──────────────────────────────────────
-- Chamada pela Edge Function quando Expo retorna DeviceNotRegistered.
-- Usa service_role — sem restrição de owner.

CREATE OR REPLACE FUNCTION remove_push_token(p_token text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM push_tokens WHERE token = p_token;
END;
$$;

-- Somente service_role pode chamar (não expor a authenticated)
REVOKE ALL ON FUNCTION remove_push_token(text) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION remove_push_token(text) TO service_role;

-- ── 5. Helper interno: dispara push via Edge Function ─────────
-- Chamado pelos triggers. Nunca lança exceção para fora.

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
  v_url      text;
  v_key      text;
  v_payload  text;
BEGIN
  v_url := current_setting('app.supabase_url',     true);
  v_key := current_setting('app.service_role_key', true);

  IF v_url IS NULL OR v_key IS NULL THEN RETURN; END IF;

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
  -- Nunca bloqueia a transação principal
  NULL;
END;
$$;

-- ── 6. Trigger: nova mensagem ─────────────────────────────────

CREATE OR REPLACE FUNCTION trg_fn_push_new_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recipient_id uuid;
  v_sender_name  text;
  v_preview      text;
BEGIN
  BEGIN
    -- Quem recebe = o outro participante do match
    SELECT CASE
             WHEN m.user1_id = NEW.sender_id THEN m.user2_id
             ELSE m.user1_id
           END
      INTO v_recipient_id
      FROM matches m
     WHERE m.id = NEW.match_id;

    IF v_recipient_id IS NULL THEN RETURN NEW; END IF;

    SELECT name INTO v_sender_name FROM users WHERE id = NEW.sender_id;

    -- Preview: primeiros 80 chars (pode conter emoji)
    v_preview := left(NEW.content, 80);
    IF length(NEW.content) > 80 THEN v_preview := v_preview || '…'; END IF;

    PERFORM internal_dispatch_push(
      v_recipient_id,
      COALESCE(v_sender_name, 'Nova mensagem'),
      v_preview,
      jsonb_build_object('screen', 'chat', 'matchId', NEW.match_id::text)
    );
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_push_new_message ON messages;
CREATE TRIGGER trg_push_new_message
  AFTER INSERT ON messages
  FOR EACH ROW
  EXECUTE FUNCTION trg_fn_push_new_message();

-- ── 7. Trigger: novo match ────────────────────────────────────

CREATE OR REPLACE FUNCTION trg_fn_push_new_match()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name1 text;
  v_name2 text;
BEGIN
  BEGIN
    IF NEW.status <> 'vamfo' THEN RETURN NEW; END IF;
    -- Ignorar UPDATE que não cria um match novo
    IF TG_OP = 'UPDATE' AND OLD.status = 'vamfo' THEN RETURN NEW; END IF;

    SELECT name INTO v_name1 FROM users WHERE id = NEW.user1_id;
    SELECT name INTO v_name2 FROM users WHERE id = NEW.user2_id;

    -- Push para user1: user2 deu match
    PERFORM internal_dispatch_push(
      NEW.user1_id,
      'Deu VAMFO! 🎉',
      COALESCE(v_name2, 'Alguém') || ' curtiu você de volta!',
      jsonb_build_object('screen', 'chat', 'matchId', NEW.id::text)
    );

    -- Push para user2: user1 deu match
    PERFORM internal_dispatch_push(
      NEW.user2_id,
      'Deu VAMFO! 🎉',
      COALESCE(v_name1, 'Alguém') || ' curtiu você de volta!',
      jsonb_build_object('screen', 'chat', 'matchId', NEW.id::text)
    );
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_push_new_match ON matches;
CREATE TRIGGER trg_push_new_match
  AFTER INSERT OR UPDATE OF status ON matches
  FOR EACH ROW
  EXECUTE FUNCTION trg_fn_push_new_match();

-- ── 8. Trigger: mudança de status do trato ────────────────────

CREATE OR REPLACE FUNCTION trg_fn_push_trato_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_accepter_name text;
BEGIN
  BEGIN
    -- Só nos casos em que o status realmente mudou
    IF OLD.status = NEW.status THEN RETURN NEW; END IF;

    SELECT name INTO v_accepter_name FROM users WHERE id = NEW.user_accepting;

    IF NEW.status = 'accepted' THEN
      PERFORM internal_dispatch_push(
        NEW.user_requesting,
        'Trato confirmado 🤝',
        COALESCE(v_accepter_name, 'Alguém') || ' confirmou O Trato!',
        jsonb_build_object('screen', 'chat', 'matchId', NEW.match_id::text)
      );

    ELSIF NEW.status = 'rejected' THEN
      PERFORM internal_dispatch_push(
        NEW.user_requesting,
        'O Trato não foi desta vez',
        COALESCE(v_accepter_name, 'Alguém') || ' não pôde aceitar desta vez.',
        jsonb_build_object('screen', 'chat', 'matchId', NEW.match_id::text)
      );

    ELSIF NEW.status = 'revoked' THEN
      -- Notifica o user_accepting que o trato foi revogado
      PERFORM internal_dispatch_push(
        NEW.user_accepting,
        'Trato revogado',
        COALESCE(v_accepter_name, 'Alguém') || ' revogou O Trato.',
        jsonb_build_object('screen', 'chat', 'matchId', NEW.match_id::text)
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_push_trato_status ON o_trato_logs;
CREATE TRIGGER trg_push_trato_status
  AFTER UPDATE OF status ON o_trato_logs
  FOR EACH ROW
  EXECUTE FUNCTION trg_fn_push_trato_status();

-- ── Grants ────────────────────────────────────────────────────

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 037_push_tokens.sql
--
-- ⚠️  Configurar antes de usar:
--   ALTER DATABASE postgres SET app.supabase_url     = 'https://xxx.supabase.co';
--   ALTER DATABASE postgres SET app.service_role_key = 'eyJh...';
--
-- ⚠️  Instalar pacotes:
--   npx expo install expo-notifications expo-device
-- ============================================================
