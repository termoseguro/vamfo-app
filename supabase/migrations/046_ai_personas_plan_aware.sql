-- ============================================================
--  046_ai_personas_plan_aware.sql
--  Fase 6 — Alinhamento das IAs com o sistema de planos novo
--
--  CONTEXTO:
--   A migration 022 criou toda a infra de IA (tabelas + RPCs +
--   Edge Function), mas usava o campo LEGADO users.vip_expires_at
--   para decidir cota (free=15, super/vip=50). Isso ficou obsoleto
--   quando a 024 introduziu plan_definitions + user_subscriptions
--   + get_user_plan(). Resultado: hoje qualquer Max/Super só pega
--   15 msgs/dia porque o código velho não enxerga a assinatura.
--
--   Além disso, o campo plan_definitions.ai_personas_unlocked
--   text[] já existe ({a01}, {a01,a02}, {a01,a02,a03}) mas ninguém
--   lê. Qualquer usuário pode chatear com qualquer persona.
--
--  O QUE ESTA MIGRATION FAZ:
--   1. Adiciona ai_personas.slug (a01|a02|a03) — chave humana
--   2. Reescreve check_ai_quota usando get_user_plan():
--      • limit dinâmico (ai_messages_per_day)
--      • valida ai_personas_unlocked, retorna persona_locked
--   3. Reescreve send_ai_message com mesma lógica
--   4. Amplia get_ai_personas_for_feed para retornar:
--      slug, required_tier, is_unlocked
--      (front usa pra renderizar cadeado SEM expor system_prompt)
--
--  SEGURANÇA:
--   • get_user_plan() já é SECURITY DEFINER e usa auth.uid()
--   • Nenhuma política RLS de ai_personas é alterada (continua
--     zero acesso direto pra authenticated)
--   • system_prompt segue exposto APENAS via service_role
-- ============================================================


-- ────────────────────────────────────────────────────────────
-- 1. Adicionar ai_personas.slug + popular
-- ────────────────────────────────────────────────────────────

ALTER TABLE ai_personas
  ADD COLUMN IF NOT EXISTS slug text;

UPDATE ai_personas SET slug = 'a01'
  WHERE user_id = '00000000-0000-0000-0000-000000000a01' AND slug IS NULL;
UPDATE ai_personas SET slug = 'a02'
  WHERE user_id = '00000000-0000-0000-0000-000000000a02' AND slug IS NULL;
UPDATE ai_personas SET slug = 'a03'
  WHERE user_id = '00000000-0000-0000-0000-000000000a03' AND slug IS NULL;

-- Só aplica NOT NULL + UNIQUE depois de garantir que todas as
-- rows existentes têm slug (segurança caso alguma persona custom
-- tenha sido seeded em outro ambiente).
ALTER TABLE ai_personas
  ALTER COLUMN slug SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_personas_slug
  ON ai_personas (slug);

COMMENT ON COLUMN ai_personas.slug IS
  'Chave humana da persona (a01=Luana, a02=Maya, a03=Valentina). '
  'Usada em plan_definitions.ai_personas_unlocked para gating.';


-- ────────────────────────────────────────────────────────────
-- 2. Helper — ai_min_tier_for_slug(slug)
--    Retorna o id do plano mais barato que desbloqueia o slug.
--    Se nenhum plano desbloquear, retorna NULL.
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION ai_min_tier_for_slug(p_slug text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT pd.id
  FROM plan_definitions pd
  WHERE pd.ai_personas_unlocked @> ARRAY[p_slug]
  ORDER BY
    CASE pd.id
      WHEN 'free'  THEN 1
      WHEN 'super' THEN 2
      WHEN 'max'   THEN 3
      ELSE 99
    END
  LIMIT 1;
$$;


-- ────────────────────────────────────────────────────────────
-- 3. check_ai_quota — lê get_user_plan() + valida unlock
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION check_ai_quota(p_persona_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id    uuid := auth.uid();
  v_plan       jsonb;
  v_slug       text;
  v_unlocked   jsonb;
  v_limit      integer;
  v_used       integer;
  v_balance    integer;
  v_required   text;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  -- Persona ativa? E qual o slug?
  SELECT slug INTO v_slug
  FROM ai_personas
  WHERE user_id = p_persona_id AND is_active = true;

  IF v_slug IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'persona_not_found');
  END IF;

  -- Plano atual
  v_plan     := get_user_plan();
  v_limit    := COALESCE((v_plan->>'ai_messages_per_day')::integer, 15);
  v_unlocked := COALESCE(v_plan->'ai_personas_unlocked', '[]'::jsonb);

  -- Tier gating: persona liberada pelo plano?
  IF NOT (v_unlocked ? v_slug) THEN
    v_required := ai_min_tier_for_slug(v_slug);
    RETURN jsonb_build_object(
      'success',       false,
      'error',         'persona_locked',
      'required_tier', v_required,
      'slug',          v_slug
    );
  END IF;

  -- Uso de hoje
  SELECT COALESCE(message_count, 0) INTO v_used
  FROM ai_daily_usage
  WHERE user_id = v_user_id
    AND persona_id = p_persona_id
    AND usage_date = CURRENT_DATE;

  IF v_used IS NULL THEN v_used := 0; END IF;

  -- Saldo para comprar reset
  SELECT COALESCE(vamfo_coins_balance, 0) INTO v_balance
  FROM wallet WHERE user_id = v_user_id;

  RETURN jsonb_build_object(
    'success',       true,
    'used',          v_used,
    'daily_limit',   v_limit,
    'remaining',     GREATEST(v_limit - v_used, 0),
    'can_buy_reset', COALESCE(v_balance, 0) >= 20,
    'reset_cost',    20
  );
END;
$$;


-- ────────────────────────────────────────────────────────────
-- 4. send_ai_message — mesma lógica, atômico
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION send_ai_message(
  p_persona_id uuid,
  p_content    text,
  p_chat_id    uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id    uuid := auth.uid();
  v_chat_id    uuid := p_chat_id;
  v_message_id uuid;
  v_plan       jsonb;
  v_slug       text;
  v_unlocked   jsonb;
  v_limit      integer;
  v_used       integer;
  v_required   text;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  -- Validar conteúdo
  IF p_content IS NULL OR char_length(trim(p_content)) = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'empty_message');
  END IF;
  IF char_length(p_content) > 2000 THEN
    RETURN jsonb_build_object('success', false, 'error', 'message_too_long');
  END IF;

  -- Persona ativa? Slug?
  SELECT slug INTO v_slug
  FROM ai_personas
  WHERE user_id = p_persona_id AND is_active = true;

  IF v_slug IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'persona_not_found');
  END IF;

  -- Bloquear IAs de chatear entre si
  IF EXISTS (SELECT 1 FROM ai_personas WHERE user_id = v_user_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'ai_cannot_chat');
  END IF;

  -- Plano atual + tier gating
  v_plan     := get_user_plan();
  v_limit    := COALESCE((v_plan->>'ai_messages_per_day')::integer, 15);
  v_unlocked := COALESCE(v_plan->'ai_personas_unlocked', '[]'::jsonb);

  IF NOT (v_unlocked ? v_slug) THEN
    v_required := ai_min_tier_for_slug(v_slug);
    RETURN jsonb_build_object(
      'success',       false,
      'error',         'persona_locked',
      'required_tier', v_required,
      'slug',          v_slug
    );
  END IF;

  -- UPSERT cota do dia
  INSERT INTO ai_daily_usage (user_id, persona_id, usage_date, message_count)
    VALUES (v_user_id, p_persona_id, CURRENT_DATE, 0)
  ON CONFLICT (user_id, persona_id, usage_date)
    DO NOTHING;

  -- Lock + ler cota (FOR UPDATE previne race condition)
  SELECT message_count INTO v_used
  FROM ai_daily_usage
  WHERE user_id = v_user_id
    AND persona_id = p_persona_id
    AND usage_date = CURRENT_DATE
  FOR UPDATE;

  IF v_used >= v_limit THEN
    RETURN jsonb_build_object(
      'success',     false,
      'error',       'quota_exceeded',
      'used',        v_used,
      'daily_limit', v_limit
    );
  END IF;

  -- Criar ou buscar chat
  IF v_chat_id IS NULL THEN
    INSERT INTO ai_chats (user_id, persona_id)
      VALUES (v_user_id, p_persona_id)
    ON CONFLICT (user_id, persona_id)
      DO UPDATE SET updated_at = now()
    RETURNING id INTO v_chat_id;
  ELSE
    -- Verificar propriedade
    IF NOT EXISTS (
      SELECT 1 FROM ai_chats
      WHERE id = v_chat_id AND user_id = v_user_id
    ) THEN
      RETURN jsonb_build_object('success', false, 'error', 'chat_not_found');
    END IF;
    UPDATE ai_chats SET updated_at = now() WHERE id = v_chat_id;
  END IF;

  -- Inserir mensagem do usuário
  INSERT INTO ai_messages (chat_id, role, content)
    VALUES (v_chat_id, 'user', trim(p_content))
  RETURNING id INTO v_message_id;

  -- Incrementar uso do dia
  UPDATE ai_daily_usage
  SET message_count = message_count + 1
  WHERE user_id = v_user_id
    AND persona_id = p_persona_id
    AND usage_date = CURRENT_DATE;

  RETURN jsonb_build_object(
    'success',     true,
    'chat_id',     v_chat_id,
    'message_id',  v_message_id,
    'used',        v_used + 1,
    'daily_limit', v_limit
  );
END;
$$;


-- ────────────────────────────────────────────────────────────
-- 5. get_ai_personas_for_feed — agora devolve tier info
--    Continua NÃO expondo system_prompt.
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION get_ai_personas_for_feed()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plan     jsonb := get_user_plan();
  v_unlocked jsonb := COALESCE(v_plan->'ai_personas_unlocked', '[]'::jsonb);
BEGIN
  RETURN (
    SELECT COALESCE(jsonb_agg(persona ORDER BY persona->>'slug'), '[]'::jsonb)
    FROM (
      SELECT jsonb_build_object(
        'user_id',          ap.user_id,
        'slug',             ap.slug,
        'name',             u.name,
        'display_name',     ap.display_name,
        'tagline',          ap.tagline,
        'personality_tags', to_jsonb(ap.personality_tags),
        'avatar_url',       ap.avatar_url,
        'is_ai',            true,
        'required_tier',    ai_min_tier_for_slug(ap.slug),
        'is_unlocked',      (v_unlocked ? ap.slug)
      ) AS persona
      FROM ai_personas ap
      JOIN users u ON u.id = ap.user_id
      WHERE ap.is_active = true
    ) sub
  );
END;
$$;


-- ────────────────────────────────────────────────────────────
-- 6. GRANTS (idempotente — já concedidos em 022)
-- ────────────────────────────────────────────────────────────

GRANT EXECUTE ON FUNCTION ai_min_tier_for_slug(text)           TO authenticated;
GRANT EXECUTE ON FUNCTION check_ai_quota(uuid)                 TO authenticated;
GRANT EXECUTE ON FUNCTION send_ai_message(uuid, text, uuid)    TO authenticated;
GRANT EXECUTE ON FUNCTION get_ai_personas_for_feed()           TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 7. PostgREST: reload schema
-- ────────────────────────────────────────────────────────────

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 046_ai_personas_plan_aware.sql
-- ============================================================
