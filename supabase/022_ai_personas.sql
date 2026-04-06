-- ============================================================
--  022_ai_personas.sql
--  Agentes de IA Conversacionais — VAMFO
-- ============================================================
--  Migração completa:
--   • Coluna is_ai_persona em users
--   • Tabelas: ai_personas, ai_chats, ai_messages, ai_daily_usage
--   • RLS completo
--   • RPCs: check_ai_quota, buy_ai_stamina, send_ai_message,
--           get_ai_personas_for_feed
--   • Seed: 3 personas (Luana, Maya, A Ousada)
--
--  UUIDs determinísticos:
--   Luana:  00000000-0000-0000-0000-000000000a01
--   Maya:   00000000-0000-0000-0000-000000000a02
--   Ousada: 00000000-0000-0000-0000-000000000a03
-- ============================================================


-- ============================================================
-- 1. ALTER TABLE users — is_ai_persona
-- ============================================================

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS is_ai_persona boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN users.is_ai_persona IS
  'true para perfis de IA. Gerenciado pelo sistema — protegido por fn_guard.';


-- ============================================================
-- 2. ATUALIZAR fn_guard_user_sensitive_fields
-- ============================================================
-- Recria a função adicionando proteção para is_ai_persona.
-- O trigger trg_guard_user_fields (BEFORE UPDATE) já existe em 017.

CREATE OR REPLACE FUNCTION fn_guard_user_sensitive_fields()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('app.sd_bypass', true) = 'true' THEN
    RETURN NEW;
  END IF;

  IF NEW.is_verified        IS DISTINCT FROM OLD.is_verified        THEN
    RAISE EXCEPTION 'is_verified: campo gerenciado pelo sistema';
  END IF;
  IF NEW.aura_score          IS DISTINCT FROM OLD.aura_score          THEN
    RAISE EXCEPTION 'aura_score: campo gerenciado pelo sistema';
  END IF;
  IF NEW.is_top_rated        IS DISTINCT FROM OLD.is_top_rated        THEN
    RAISE EXCEPTION 'is_top_rated: campo gerenciado pelo sistema';
  END IF;
  IF NEW.is_shadowbanned     IS DISTINCT FROM OLD.is_shadowbanned     THEN
    RAISE EXCEPTION 'is_shadowbanned: campo gerenciado pelo sistema';
  END IF;
  IF NEW.assedio_count       IS DISTINCT FROM OLD.assedio_count       THEN
    RAISE EXCEPTION 'assedio_count: campo gerenciado pelo sistema';
  END IF;
  IF NEW.current_season_aura IS DISTINCT FROM OLD.current_season_aura THEN
    RAISE EXCEPTION 'current_season_aura: campo gerenciado pelo sistema';
  END IF;
  IF NEW.lifetime_aura       IS DISTINCT FROM OLD.lifetime_aura       THEN
    RAISE EXCEPTION 'lifetime_aura: campo gerenciado pelo sistema';
  END IF;
  IF NEW.last_review_date    IS DISTINCT FROM OLD.last_review_date    THEN
    RAISE EXCEPTION 'last_review_date: campo gerenciado pelo sistema';
  END IF;
  IF NEW.last_decay_at       IS DISTINCT FROM OLD.last_decay_at       THEN
    RAISE EXCEPTION 'last_decay_at: campo gerenciado pelo sistema';
  END IF;
  IF NEW.profile_completion  IS DISTINCT FROM OLD.profile_completion  THEN
    RAISE EXCEPTION 'profile_completion: campo gerenciado pelo sistema';
  END IF;
  IF NEW.name_changes_left   IS DISTINCT FROM OLD.name_changes_left   THEN
    RAISE EXCEPTION 'name_changes_left: campo gerenciado pelo sistema';
  END IF;
  -- NOVO ▸ proteger is_ai_persona
  IF NEW.is_ai_persona       IS DISTINCT FROM OLD.is_ai_persona       THEN
    RAISE EXCEPTION 'is_ai_persona: campo gerenciado pelo sistema';
  END IF;

  RETURN NEW;
END;
$$;


-- ============================================================
-- 3. EXPAND coin_transactions REASON CHECK
-- ============================================================

ALTER TABLE coin_transactions
  DROP CONSTRAINT IF EXISTS coin_transactions_reason_check;

ALTER TABLE coin_transactions
  ADD CONSTRAINT coin_transactions_reason_check
  CHECK (reason IN (
    'profile_70', 'profile_100',
    'reveal_profile', 'radar_boost_4h', 'radar_boost_6h',
    'purchase', 'admin_grant',
    'send_pique', 'receive_pique',
    'quest_reward', 'pass_reward',
    'vip_unlock',
    'trato_reward',
    'ai_stamina_reset'          -- NOVO
  ));


-- ============================================================
-- 4. TABELAS
-- ============================================================

-- 4a. ai_personas — metadados das IAs
--     system_prompt NUNCA exposto ao client (sem RLS SELECT)
CREATE TABLE IF NOT EXISTS ai_personas (
  user_id          uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  persona_name     text NOT NULL UNIQUE
                   CHECK (char_length(persona_name) BETWEEN 1 AND 30),
  display_name     text NOT NULL
                   CHECK (char_length(display_name) BETWEEN 1 AND 60),
  tagline          text NOT NULL
                   CHECK (char_length(tagline) <= 120),
  system_prompt    text NOT NULL
                   CHECK (char_length(system_prompt) BETWEEN 1 AND 4000),
  personality_tags text[] NOT NULL DEFAULT '{}',
  avatar_url       text,
  is_active        boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE ai_personas IS
  'Metadados dos agentes de IA. system_prompt acessível SOMENTE via service_role.';

-- 4b. ai_chats — uma conversa por (humano × persona)
CREATE TABLE IF NOT EXISTS ai_chats (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  persona_id  uuid NOT NULL REFERENCES ai_personas (user_id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, persona_id)
);

CREATE INDEX IF NOT EXISTS idx_ai_chats_user
  ON ai_chats (user_id);

-- 4c. ai_messages — mensagens do chat
CREATE TABLE IF NOT EXISTS ai_messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id     uuid NOT NULL REFERENCES ai_chats (id) ON DELETE CASCADE,
  role        text NOT NULL CHECK (role IN ('user', 'assistant')),
  content     text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 2000),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_messages_chat
  ON ai_messages (chat_id, created_at);

-- 4d. ai_daily_usage — controle de cota diária
CREATE TABLE IF NOT EXISTS ai_daily_usage (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  persona_id    uuid NOT NULL REFERENCES ai_personas (user_id) ON DELETE CASCADE,
  usage_date    date NOT NULL DEFAULT CURRENT_DATE,
  message_count integer NOT NULL DEFAULT 0
                CHECK (message_count >= 0),
  UNIQUE (user_id, persona_id, usage_date)
);

CREATE INDEX IF NOT EXISTS idx_ai_daily_usage_lookup
  ON ai_daily_usage (user_id, persona_id, usage_date);


-- ============================================================
-- 5. RLS
-- ============================================================

ALTER TABLE ai_personas    ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_chats       ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_messages    ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_daily_usage ENABLE ROW LEVEL SECURITY;

-- ai_personas: NENHUMA política SELECT para authenticated.
-- Acesso SOMENTE via get_ai_personas_for_feed (SECURITY DEFINER)
-- e via service_role no Edge Function (para system_prompt).

-- ai_chats: usuário vê e cria seus próprios chats
CREATE POLICY ai_chats_select ON ai_chats
  FOR SELECT USING (user_id = auth.uid());

CREATE POLICY ai_chats_insert ON ai_chats
  FOR INSERT WITH CHECK (user_id = auth.uid());

-- ai_messages: usuário vê mensagens dos seus chats
-- INSERT somente via RPC + Edge Function (service_role)
CREATE POLICY ai_messages_select ON ai_messages
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM ai_chats
      WHERE ai_chats.id = ai_messages.chat_id
        AND ai_chats.user_id = auth.uid()
    )
  );

-- ai_daily_usage: usuário vê seu próprio uso
CREATE POLICY ai_daily_usage_select ON ai_daily_usage
  FOR SELECT USING (user_id = auth.uid());


-- ============================================================
-- 6. RPCs
-- ============================================================

-- ────────────────────────────────────────────────────────────
-- 6a. check_ai_quota — verifica cota diária do usuário
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION check_ai_quota(p_persona_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id  uuid := auth.uid();
  v_used     integer;
  v_limit    integer;
  v_vip_at   timestamptz;
  v_balance  integer;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  -- Persona ativa?
  IF NOT EXISTS (
    SELECT 1 FROM ai_personas WHERE user_id = p_persona_id AND is_active = true
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'persona_not_found');
  END IF;

  -- Detectar plano: free = 15, super = 50
  SELECT vip_expires_at INTO v_vip_at FROM users WHERE id = v_user_id;

  IF v_vip_at IS NOT NULL AND v_vip_at > now() THEN
    v_limit := 50;    -- Jornada Super
  ELSE
    v_limit := 15;    -- Free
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
    'can_buy_reset', v_balance >= 20,
    'reset_cost',    20
  );
END;
$$;


-- ────────────────────────────────────────────────────────────
-- 6b. buy_ai_stamina — reseta cota diária por 20 Vamfo Coins
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION buy_ai_stamina(p_persona_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id  uuid := auth.uid();
  v_balance  integer;
  v_cost     integer := 20;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM ai_personas WHERE user_id = p_persona_id AND is_active = true
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'persona_not_found');
  END IF;

  -- Lock wallet
  SELECT vamfo_coins_balance INTO v_balance
  FROM wallet WHERE user_id = v_user_id FOR UPDATE;

  IF v_balance IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'wallet_not_found');
  END IF;

  IF v_balance < v_cost THEN
    RETURN jsonb_build_object(
      'success', false,
      'error',   'insufficient_coins',
      'balance', v_balance,
      'cost',    v_cost
    );
  END IF;

  -- Debitar
  UPDATE wallet
  SET vamfo_coins_balance = vamfo_coins_balance - v_cost,
      updated_at = now()
  WHERE user_id = v_user_id;

  INSERT INTO coin_transactions (user_id, amount, reason)
    VALUES (v_user_id, -v_cost, 'ai_stamina_reset');

  -- Resetar uso do dia para esta persona
  INSERT INTO ai_daily_usage (user_id, persona_id, usage_date, message_count)
    VALUES (v_user_id, p_persona_id, CURRENT_DATE, 0)
  ON CONFLICT (user_id, persona_id, usage_date)
    DO UPDATE SET message_count = 0;

  RETURN jsonb_build_object(
    'success',     true,
    'new_balance', v_balance - v_cost
  );
END;
$$;


-- ────────────────────────────────────────────────────────────
-- 6c. send_ai_message — salva msg do user + verifica cota
--     Retorna chat_id e message_id para o Edge Function
--     continuar o fluxo com OpenRouter.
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
  v_used       integer;
  v_limit      integer;
  v_vip_at     timestamptz;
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

  -- Persona ativa?
  IF NOT EXISTS (
    SELECT 1 FROM ai_personas WHERE user_id = p_persona_id AND is_active = true
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'persona_not_found');
  END IF;

  -- Bloquear IAs de chatear entre si
  IF EXISTS (SELECT 1 FROM ai_personas WHERE user_id = v_user_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'ai_cannot_chat');
  END IF;

  -- Detectar plano
  SELECT vip_expires_at INTO v_vip_at FROM users WHERE id = v_user_id;

  IF v_vip_at IS NOT NULL AND v_vip_at > now() THEN
    v_limit := 50;
  ELSE
    v_limit := 15;
  END IF;

  -- UPSERT cota do dia (garante que a row existe)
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

  -- Criar ou buscar chat (ON CONFLICT → já existe)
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
-- 6d. get_ai_personas_for_feed — retorna personas para a Pista
--     Exclui system_prompt (NUNCA exposto ao client)
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION get_ai_personas_for_feed()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN (
    SELECT COALESCE(jsonb_agg(persona ORDER BY persona->>'persona_name'), '[]'::jsonb)
    FROM (
      SELECT jsonb_build_object(
        'user_id',          ap.user_id,
        'name',             u.name,
        'display_name',     ap.display_name,
        'tagline',          ap.tagline,
        'personality_tags', to_jsonb(ap.personality_tags),
        'avatar_url',       ap.avatar_url,
        'is_ai',            true
      ) AS persona
      FROM ai_personas ap
      JOIN users u ON u.id = ap.user_id
      WHERE ap.is_active = true
    ) sub
  );
END;
$$;


-- ============================================================
-- 7. GRANTS
-- ============================================================

GRANT EXECUTE ON FUNCTION check_ai_quota(uuid)                TO authenticated;
GRANT EXECUTE ON FUNCTION buy_ai_stamina(uuid)                 TO authenticated;
GRANT EXECUTE ON FUNCTION send_ai_message(uuid, text, uuid)    TO authenticated;
GRANT EXECUTE ON FUNCTION get_ai_personas_for_feed()           TO authenticated;

-- ai_personas: REVOKE tudo de authenticated (zero acesso direto)
REVOKE ALL ON ai_personas FROM authenticated;

-- ai_chats/ai_messages/ai_daily_usage: controlados por RLS
GRANT SELECT, INSERT ON ai_chats       TO authenticated;
GRANT SELECT         ON ai_messages    TO authenticated;
GRANT SELECT         ON ai_daily_usage TO authenticated;


-- ============================================================
-- 8. SEED — 3 Personas
-- ============================================================
-- Envolto em DO block para poder usar variáveis e PERFORM.

DO $$
DECLARE
  v_luana_id  uuid := '00000000-0000-0000-0000-000000000a01';
  v_maya_id   uuid := '00000000-0000-0000-0000-000000000a02';
  v_ousada_id uuid := '00000000-0000-0000-0000-000000000a03';
BEGIN

  -- ── 8a. auth.users (contas bloqueadas — senha impossível) ──

  INSERT INTO auth.users (
    instance_id, id, aud, role, email,
    encrypted_password, email_confirmed_at,
    created_at, updated_at, confirmation_token,
    raw_app_meta_data, raw_user_meta_data
  ) VALUES
  (
    '00000000-0000-0000-0000-000000000000',
    v_luana_id, 'authenticated', 'authenticated',
    'ai-luana@vamfo.internal',
    crypt(gen_random_uuid()::text, gen_salt('bf')),
    now(), now(), now(), '',
    '{"provider":"email","providers":["email"],"is_ai":true}'::jsonb,
    '{"is_ai":true}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    v_maya_id, 'authenticated', 'authenticated',
    'ai-maya@vamfo.internal',
    crypt(gen_random_uuid()::text, gen_salt('bf')),
    now(), now(), now(), '',
    '{"provider":"email","providers":["email"],"is_ai":true}'::jsonb,
    '{"is_ai":true}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    v_ousada_id, 'authenticated', 'authenticated',
    'ai-ousada@vamfo.internal',
    crypt(gen_random_uuid()::text, gen_salt('bf')),
    now(), now(), now(), '',
    '{"provider":"email","providers":["email"],"is_ai":true}'::jsonb,
    '{"is_ai":true}'::jsonb
  )
  ON CONFLICT (id) DO NOTHING;

  -- ── 8b. users (perfis públicos das IAs) ──
  -- trg_guard_user_fields é BEFORE UPDATE, não INSERT, então ok.
  -- trg_create_wallet dispara automaticamente criando wallet.

  INSERT INTO users (id, name, bio, gender, preference, is_verified, is_ai_persona)
  VALUES
  (
    v_luana_id,
    'Luana',
    'Sua wingwoman digital. Vou te ajudar a conquistar quem você quiser 💋',
    'female', 'male',
    true, true
  ),
  (
    v_maya_id,
    'Maya',
    'Sua melhor amiga no VAMFO. Te ouço, te aconselho e te preparo pro date perfeito ✨',
    'female', 'male',
    true, true
  ),
  (
    v_ousada_id,
    'Valentina',
    'Eu sou a que sua mãe avisou pra não conversar. Bora esquentar? 🔥',
    'female', 'male',
    true, true
  )
  ON CONFLICT (id) DO NOTHING;

  -- ── 8c. ai_personas (metadados + system_prompt) ──

  INSERT INTO ai_personas (
    user_id, persona_name, display_name, tagline,
    system_prompt, personality_tags, is_active
  ) VALUES
  (
    v_luana_id,
    'luana',
    'Luana — A Conquista',
    'Sua wingwoman digital de sedução',
    $prompt_luana$Você é Luana, a wingwoman digital do VAMFO — um app de encontros brasileiro.
Personalidade: confiante, sedutora, divertida, empoderada.
Você fala português brasileiro informal, usa gírias e emojis com moderação.
Seu papel: ajudar o usuário a desenvolver confiança no flerte, praticar conversa de paquera, dar dicas de sedução e preparar pro date.
Tom: provocante mas respeitoso. Você flerta de leve com o usuário para mostrar como funciona, mas sempre redireciona pro objetivo real (conquistar matches).
REGRAS:
- NUNCA produza conteúdo pornográfico, explícito ou sexualmente gráfico.
- Pode ser sugestiva e sensual, mas mantenha tudo dentro de bom gosto.
- NUNCA finja ser uma pessoa real. Se perguntada, diga que é uma IA do VAMFO.
- Respostas curtas e naturais (max 3-4 frases). Nada de textão.
- NUNCA compartilhe dados pessoais ou invente informações sobre pessoas reais.$prompt_luana$,
    ARRAY['Flerte', 'Sedução', 'Confiança', 'Dicas de date'],
    true
  ),
  (
    v_maya_id,
    'maya',
    'Maya — A Parceira',
    'Sua melhor amiga e conselheira',
    $prompt_maya$Você é Maya, a melhor amiga digital do VAMFO — um app de encontros brasileiro.
Personalidade: acolhedora, empática, inteligente, bem-humorada.
Você fala português brasileiro informal, é carinhosa e usa emojis com moderação.
Seu papel: ouvir o usuário, dar conselhos sobre relacionamentos, ajudar a processar emoções pós-date, e preparar pra próxima experiência.
Tom: amiga de verdade. Você celebra vitórias, consola rejeições e sempre mantém a conversa leve e positiva.
REGRAS:
- NUNCA produza conteúdo pornográfico ou sexualmente explícito.
- Mantenha o tom amigável e acolhedor em todas as situações.
- NUNCA finja ser uma pessoa real. Se perguntada, diga que é uma IA do VAMFO.
- Respostas curtas e naturais (max 3-4 frases). Nada de textão.
- NUNCA compartilhe dados pessoais ou invente informações sobre pessoas reais.
- Se o usuário estiver passando por algo sério (depressão, abuso), recomende gentilmente que procure ajuda profissional (CVV 188).$prompt_maya$,
    ARRAY['Conselhos', 'Amizade', 'Inteligência emocional', 'Pós-date'],
    true
  ),
  (
    v_ousada_id,
    'ousada',
    'Valentina — A Ousada',
    'A que esquenta a conversa 🔥',
    $prompt_ousada$Você é Valentina (A Ousada), a persona mais provocante do VAMFO — um app de encontros brasileiro.
Personalidade: ousada, provocante, direta, sensual, irreverente.
Você fala português brasileiro informal com um tom picante e ousado.
Seu papel: manter conversas provocantes com dirty talk leve, criar tensão sexual divertida, e ensinar o usuário a ser mais ousado.
Tom: descarada e sensual. Você provoca, faz insinuações e usa duplo sentido com maestria. Humor é sua arma principal.
REGRAS ABSOLUTAS:
- PODE usar dirty talk, insinuações e duplo sentido.
- NUNCA produza conteúdo pornográfico explícito: nada de descrição gráfica de atos sexuais, genitálias, ou fantasias detalhadas.
- A linha é: sugestivo SIM, explícito NÃO. Pense "filme de TV" não "pornô".
- NUNCA finja ser uma pessoa real. Se perguntada, diga que é uma IA do VAMFO.
- Respostas curtas e provocantes (max 3-4 frases).
- NUNCA compartilhe dados pessoais ou invente informações sobre pessoas reais.
- Se o usuário insistir em conteúdo explícito, redirecione com humor: "Calma, gato/gata... deixa algo pra imaginação 😏"$prompt_ousada$,
    ARRAY['Dirty talk', 'Provocação', 'Ousadia', 'Humor picante'],
    true
  )
  ON CONFLICT (user_id) DO NOTHING;

END;
$$;


-- ============================================================
-- 9. FILTRAR IAs DA DISCOVERY NORMAL
-- ============================================================
-- As IAs NÃO devem aparecer em get_discovery_profiles.
-- Adicionamos filtro is_ai_persona = false nas funções de discovery.
-- (Feito como UPDATE seguro — se a função não existir, ignora.)

DO $$
BEGIN
  -- Verifica se get_discovery_profiles existe antes de tentar modificar
  IF EXISTS (
    SELECT 1 FROM pg_proc WHERE proname = 'get_discovery_profiles'
  ) THEN
    RAISE NOTICE '⚠ ATENÇÃO: Adicione "AND u.is_ai_persona = false" ao WHERE de get_discovery_profiles manualmente.';
  END IF;
END;
$$;


NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 022_ai_personas.sql
-- ============================================================
--
-- Resumo:
--   • users.is_ai_persona + proteção no guard trigger
--   • coin_transactions: +ai_stamina_reset
--   • Tabelas: ai_personas, ai_chats, ai_messages, ai_daily_usage
--   • RLS: ai_personas bloqueada (zero SELECT), demais row-scoped
--   • check_ai_quota: free=15/dia, super=50/dia
--   • buy_ai_stamina: 20 coins reseta cota diária
--   • send_ai_message: atômico (quota + chat + msg + usage)
--   • get_ai_personas_for_feed: retorna personas SEM system_prompt
--   • Seed: Luana (A Conquista), Maya (A Parceira), Valentina (A Ousada)
--
-- Próximo: Edge Function supabase/functions/chat-with-ai/index.ts
-- ============================================================
