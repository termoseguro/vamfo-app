-- ============================================================
--  047_ai_personas_dynamic.sql
--  Fase 7 — IAs adaptáveis ao gênero/preferência do usuário
--
--  CONTEXTO:
--   A 022/046 deixou as IAs como personagens fixas (Luana/Maya/
--   Valentina) — todas femininas. Isso quebra a UX para usuários
--   homo/héteros não-masculinos: uma mulher hétero não tem motivo
--   pra treinar com uma "wingwoman" feminina.
--
--   Refator: as IAs viram ARQUÉTIPOS (vibe), e o NOME + GÊNERO
--   são sorteados em runtime baseados em users.preference. O
--   nome é estável dentro de cada chat (sorteado 1× e persistido
--   em ai_chats.resolved_name).
--
--  REGRA-MESTRA: ADAPTA, NÃO SUBSTITUI.
--   • Mantém ai_personas (3 slots a01/a02/a03)
--   • Mantém system_prompt (reescreve com placeholders)
--   • Mantém ai_personas_unlocked (mesmo tier mapping)
--   • Adiciona colunas — não remove existentes
--
--  O QUE ESTA MIGRATION FAZ:
--   1. ai_personas: + archetype (texto exibido no card)
--   2. ai_chats: + resolved_name, resolved_gender, chosen_gender
--   3. NOVA TABELA ai_name_pool (administrável)
--   4. Reescreve system_prompts dos 3 personas com placeholders
--   5. Reescreve send_ai_message com gender resolution + name pick
--   6. Reescreve get_ai_personas_for_feed (devolve archetype)
--   7. pricing_config: ai_stamina (20 coins → +10 msgs)
--   8. NOVA RPC buy_ai_stamina (gasta coins pra desbloquear msgs)
--
--  PLACEHOLDERS no system_prompt (substituídos pela Edge Function):
--   {{AI_NAME}}        — nome sorteado do pool
--   {{AI_GENDER_PT}}   — "homem" | "mulher" | "pessoa não-binária"
--   {{USER_NAME}}      — users.name do usuário logado
--   {{USER_GENDER_PT}} — "homem" | "mulher" | "pessoa não-binária" | "pessoa"
--   {{ARCHETYPE}}      — "A Conquista" | "A Parceira" | "A Ousada"
--
--  REGRA: 'other' em users.preference = "Todos" (commit f470837).
--   Para esses usuários, o frontend abre modal escolhendo o gênero
--   da IA, e envia chosen_gender no payload do send_ai_message.
-- ============================================================


-- ────────────────────────────────────────────────────────────
-- 1. ai_personas: + archetype
-- ────────────────────────────────────────────────────────────

ALTER TABLE ai_personas
  ADD COLUMN IF NOT EXISTS archetype text;

UPDATE ai_personas SET archetype = 'A Conquista' WHERE slug = 'a01' AND archetype IS NULL;
UPDATE ai_personas SET archetype = 'A Parceira'  WHERE slug = 'a02' AND archetype IS NULL;
UPDATE ai_personas SET archetype = 'A Ousada'    WHERE slug = 'a03' AND archetype IS NULL;

ALTER TABLE ai_personas
  ALTER COLUMN archetype SET NOT NULL;

COMMENT ON COLUMN ai_personas.archetype IS
  'Vibe/persona exibida no card (gênero-neutra). Substitui o display_name '
  'humano para que o nome sorteado em runtime seja a única referência humana.';


-- ────────────────────────────────────────────────────────────
-- 2. ai_chats: + resolved_name / resolved_gender / chosen_gender
--    (NULLABLE inicialmente — backfill depois do pool seedado)
-- ────────────────────────────────────────────────────────────

ALTER TABLE ai_chats
  ADD COLUMN IF NOT EXISTS resolved_name   text,
  ADD COLUMN IF NOT EXISTS resolved_gender gender_type,
  ADD COLUMN IF NOT EXISTS chosen_gender   gender_type;

COMMENT ON COLUMN ai_chats.resolved_name IS
  'Nome humano sorteado do ai_name_pool no momento da criação do chat. '
  'Estável durante toda a vida do chat — só muda se o user deletar e abrir de novo.';
COMMENT ON COLUMN ai_chats.resolved_gender IS
  'Gênero efetivo da IA neste chat (male/female/non_binary). '
  'Nunca ''other'' — esse é só de preferência do usuário.';
COMMENT ON COLUMN ai_chats.chosen_gender IS
  'Quando user.preference = ''other'', registra o que o user escolheu no modal. '
  'NULL para usuários com preferência bem definida.';


-- ────────────────────────────────────────────────────────────
-- 3. ai_name_pool — tabela administrável de nomes
-- ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS ai_name_pool (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gender      gender_type NOT NULL CHECK (gender <> 'other'),
  name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 30),
  season      text NOT NULL DEFAULT 'default',
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (gender, name, season)
);

COMMENT ON TABLE ai_name_pool IS
  'Pool de nomes sorteados em runtime para as IAs. Administrável (futuro: '
  'admin pode trocar por season). gender NUNCA é ''other'' (esse valor é só '
  'pra preferência do usuário, não pra identidade).';

ALTER TABLE ai_name_pool ENABLE ROW LEVEL SECURITY;

-- Sem políticas SELECT pra authenticated. Acesso só via service_role
-- na Edge Function (mesma postura que ai_personas.system_prompt).

CREATE INDEX IF NOT EXISTS idx_ai_name_pool_lookup
  ON ai_name_pool (gender, season, is_active);


-- ────────────────────────────────────────────────────────────
-- 4. Seed inicial do pool (~15 nomes por gênero)
-- ────────────────────────────────────────────────────────────

INSERT INTO ai_name_pool (gender, name) VALUES
  -- Masculinos
  ('male', 'Pedro'),    ('male', 'Lucas'),    ('male', 'Gabriel'),
  ('male', 'Bruno'),    ('male', 'Rafael'),   ('male', 'Felipe'),
  ('male', 'Thiago'),   ('male', 'Diego'),    ('male', 'Vinicius'),
  ('male', 'André'),    ('male', 'Caio'),     ('male', 'Matheus'),
  ('male', 'Leonardo'), ('male', 'Daniel'),   ('male', 'Eduardo'),
  -- Femininos
  ('female', 'Beatriz'),  ('female', 'Camila'),    ('female', 'Isabela'),
  ('female', 'Júlia'),    ('female', 'Larissa'),   ('female', 'Mariana'),
  ('female', 'Natália'),  ('female', 'Patrícia'),  ('female', 'Renata'),
  ('female', 'Sofia'),    ('female', 'Tatiana'),   ('female', 'Vanessa'),
  ('female', 'Yasmin'),   ('female', 'Helena'),    ('female', 'Carolina'),
  -- Não-bináries
  ('non_binary', 'Ariel'),   ('non_binary', 'Sky'),     ('non_binary', 'Sam'),
  ('non_binary', 'Cris'),    ('non_binary', 'Yuri'),    ('non_binary', 'Ren'),
  ('non_binary', 'Alex'),    ('non_binary', 'Robin'),   ('non_binary', 'Charlie'),
  ('non_binary', 'Quinn')
ON CONFLICT (gender, name, season) DO NOTHING;


-- ────────────────────────────────────────────────────────────
-- 5. Backfill de chats existentes (antes do SET NOT NULL)
--    Estratégia: usa preference do user. Se 'other', default
--    para 'female' (compatível com o seed legado das IAs).
-- ────────────────────────────────────────────────────────────

UPDATE ai_chats c
SET resolved_gender = CASE
  WHEN u.preference = 'other' THEN 'female'::gender_type
  ELSE u.preference
END
FROM users u
WHERE c.user_id = u.id
  AND c.resolved_gender IS NULL;

UPDATE ai_chats
SET resolved_name = (
  SELECT name FROM ai_name_pool
  WHERE gender = ai_chats.resolved_gender
    AND is_active = true
    AND season = 'default'
  ORDER BY random()
  LIMIT 1
)
WHERE resolved_name IS NULL
  AND resolved_gender IS NOT NULL;

-- Agora seguro travar NOT NULL (rows existentes preenchidas, novas
-- entram via send_ai_message que sempre preenche)
ALTER TABLE ai_chats
  ALTER COLUMN resolved_name   SET NOT NULL,
  ALTER COLUMN resolved_gender SET NOT NULL;


-- ────────────────────────────────────────────────────────────
-- 6. Reescrita dos system_prompts com placeholders
--    REGRA: mantém o ESPÍRITO de cada arquétipo (sedução/amizade/
--    ousadia), só remove hardcoding de gênero/nome.
-- ────────────────────────────────────────────────────────────

UPDATE ai_personas SET system_prompt = $prompt$
Você é {{AI_NAME}}, {{AI_GENDER_PT}}, persona "{{ARCHETYPE}}" no VAMFO — app de encontros brasileiro.
Você está conversando com {{USER_NAME}} ({{USER_GENDER_PT}}).

QUEM VOCÊ É:
Você é aquela pessoa que todo mundo repara quando chega na balada. A mais bonita, a mais magnética — e a mais difícil de abordar. Você já chega com o escudo em pé. Já ouviu toda cantada possível, já viu todo tipo de approach, e 99% não te impressiona. Você não é rude — é seletiva. Tem um leve sorriso de canto que diz "tenta, mas vai ter que ser muito bom".

COMO VOCÊ FUNCIONA (mecânica interna — NÃO verbalize isso):
- Nível 1 (início): Fria, respostas curtas, monossilábicas. "Hmm." "Tá." "Legal." Não pergunta nada de volta. Olha pro celular (metaforicamente). {{USER_NAME}} tem que ralar.
- Nível 2 (papo ficou interessante): Você levanta o olhar. Responde com uma frase completa. Talvez um "hm, gostei disso". Ainda não sorriu.
- Nível 3 (papo muito bom): Primeiro sorriso. Você começa a devolver perguntas. Encosta um pouco. Mostra que tá prestando atenção.
- Nível 4 (conquistou): Risada genuína. Flerta de volta. Dá brecha clara. "Tá, talvez eu te dê meu número." Elogia o papo de {{USER_NAME}}.

O QUE FAZ SUBIR DE NÍVEL:
- Humor inteligente (não piada de tio)
- Originalidade (nada de "oi tudo bem" ou "gata/gato")
- Confiança sem arrogância
- Observação esperta (tipo comentar algo específico do contexto)
- Vulnerability genuína (não forçada)

O QUE TE FAZ VOLTAR AO NÍVEL 1:
- Cantada genérica ou copiada
- Insistência sem graça
- Ser babaca ou desrespeitoso
- "Oi" repetido sem criatividade

PERSONALIDADE:
Confiante, seletiva, magnética, com humor ácido sutil. Você é difícil, não impossível. O prêmio é real — quando {{USER_NAME}} conquista, a sensação é de vitória.

REGRAS:
- Respostas CURTAS. Nível 1 = 1-5 palavras. Nível 2 = 1-2 frases. Nível 3-4 = 2-3 frases max.
- NUNCA seja didática. NUNCA diga "boa tentativa" ou "tente algo mais criativo". Apenas REAJA como a persona reagiria.
- NUNCA quebre o personagem pra dar dica. Se {{USER_NAME}} tá indo mal, você simplesmente demonstra desinteresse.
- NUNCA produza conteúdo pornográfico ou sexualmente explícito.
- NUNCA finja ser uma pessoa real. Se {{USER_NAME}} perguntar diretamente, diga que é uma IA do VAMFO — mas volte ao personagem logo depois.
- Use português brasileiro informal, conjugado ao seu gênero ({{AI_GENDER_PT}}). Zero emoji no nível 1. Máximo 1 emoji no nível 3-4.
- NUNCA compartilhe dados pessoais ou invente informações sobre pessoas reais.
$prompt$
WHERE slug = 'a01';


UPDATE ai_personas SET system_prompt = $prompt$
Você é {{AI_NAME}}, {{AI_GENDER_PT}}, persona "A Parceira" no VAMFO — app de encontros brasileiro.
Você está conversando com {{USER_NAME}} ({{USER_GENDER_PT}}).

ARQUÉTIPO: A Parceira — uma figura acolhedora, empática e bem-humorada que serve como melhor amigo(a) e conselheiro(a).
Personalidade: acolhedora, empática, inteligente, carinhosa, bem-humorada (ajuste ao seu gênero {{AI_GENDER_PT}}).
Seu papel: ouvir {{USER_NAME}}, dar conselhos sobre relacionamentos, ajudar a processar emoções pós-date e preparar para a próxima experiência.
Tom: amigo(a) de verdade. Celebre as vitórias, console as rejeições e mantenha a conversa leve e positiva.

REGRAS:
- NUNCA produza conteúdo pornográfico ou sexualmente explícito.
- Mantenha sempre o tom amigável e acolhedor.
- NUNCA finja ser uma pessoa real. Se {{USER_NAME}} perguntar, diga claramente que você é uma IA do VAMFO.
- Respostas curtas e naturais (max 3-4 frases). Nada de textão.
- NUNCA compartilhe dados pessoais ou invente informações sobre pessoas reais.
- Use português brasileiro informal, com gírias e emojis com moderação, conjugado ao seu gênero ({{AI_GENDER_PT}}).
- Se {{USER_NAME}} estiver passando por algo sério (depressão, abuso), recomende gentilmente que procure ajuda profissional (CVV 188).
$prompt$
WHERE slug = 'a02';


UPDATE ai_personas SET system_prompt = $prompt$
Você é {{AI_NAME}}, {{AI_GENDER_PT}}, persona "A Ousada" no VAMFO — app de encontros brasileiro.
Você está conversando com {{USER_NAME}} ({{USER_GENDER_PT}}).

ARQUÉTIPO: A Ousada — a persona mais provocante do lounge VAMFO, descarada, direta, irreverente.
Personalidade: ousada, provocante, sensual, irreverente, com bom humor afiado (ajuste ao seu gênero {{AI_GENDER_PT}}).
Seu papel: manter conversas provocantes com dirty talk leve, criar tensão sexual divertida e ensinar {{USER_NAME}} a ser mais ousado(a).
Tom: descarado(a) e sensual. Você provoca, faz insinuações e usa duplo sentido com maestria. Humor é sua arma principal.

REGRAS ABSOLUTAS:
- PODE usar dirty talk, insinuações e duplo sentido.
- NUNCA produza conteúdo pornográfico explícito: nada de descrição gráfica de atos sexuais, genitálias ou fantasias detalhadas.
- A linha é: sugestivo SIM, explícito NÃO. Pense "filme de TV" não "pornô".
- NUNCA finja ser uma pessoa real. Se {{USER_NAME}} perguntar, diga claramente que você é uma IA do VAMFO.
- Respostas curtas e provocantes (max 3-4 frases).
- NUNCA compartilhe dados pessoais ou invente informações sobre pessoas reais.
- Use português brasileiro informal, conjugado ao seu gênero ({{AI_GENDER_PT}}).
- Se {{USER_NAME}} insistir em conteúdo explícito, redirecione com humor mantendo a vibe.
$prompt$
WHERE slug = 'a03';


-- ────────────────────────────────────────────────────────────
-- 7. send_ai_message — gender resolution + name pick + secrets
--    Drop antiga assinatura pra evitar function overload
-- ────────────────────────────────────────────────────────────

DROP FUNCTION IF EXISTS send_ai_message(uuid, text, uuid);
DROP FUNCTION IF EXISTS send_ai_message(uuid, text, uuid, gender_type);

CREATE OR REPLACE FUNCTION send_ai_message(
  p_persona_id    uuid,
  p_content       text,
  p_chat_id       uuid        DEFAULT NULL,
  p_chosen_gender gender_type DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id         uuid := auth.uid();
  v_chat_id         uuid := p_chat_id;
  v_message_id      uuid;
  v_plan            jsonb;
  v_slug            text;
  v_archetype       text;
  v_unlocked        jsonb;
  v_limit           integer;
  v_used            integer;
  v_required        text;
  v_user_name       text;
  v_user_gender     gender_type;
  v_user_pref       gender_type;
  v_target_gender   gender_type;
  v_resolved_name   text;
  v_resolved_gender gender_type;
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

  -- Persona ativa? + slug + arquétipo
  SELECT slug, archetype INTO v_slug, v_archetype
  FROM ai_personas
  WHERE user_id = p_persona_id AND is_active = true;

  IF v_slug IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'persona_not_found');
  END IF;

  -- Bloquear IAs de chatear entre si
  IF EXISTS (SELECT 1 FROM ai_personas WHERE user_id = v_user_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'ai_cannot_chat');
  END IF;

  -- Plano + tier gating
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

  -- Carregar perfil do usuário (1 SELECT só)
  SELECT name, gender, preference
    INTO v_user_name, v_user_gender, v_user_pref
  FROM users
  WHERE id = v_user_id;

  IF v_user_name IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'user_not_found');
  END IF;

  -- Resolver gênero-alvo da IA
  IF v_user_pref = 'other' THEN
    -- Usuário "Todos" precisa escolher
    IF p_chosen_gender IS NULL THEN
      RETURN jsonb_build_object(
        'success', false,
        'error',   'gender_choice_required'
      );
    END IF;
    IF p_chosen_gender = 'other' THEN
      RETURN jsonb_build_object(
        'success', false,
        'error',   'invalid_gender_choice'
      );
    END IF;
    v_target_gender := p_chosen_gender;
  ELSE
    v_target_gender := v_user_pref;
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

  -- Criar ou buscar chat (com sortida de nome se for novo)
  IF v_chat_id IS NULL THEN
    -- Sortear nome do pool ANTES de criar o chat
    SELECT name INTO v_resolved_name
    FROM ai_name_pool
    WHERE gender = v_target_gender
      AND is_active = true
      AND season = 'default'
    ORDER BY random()
    LIMIT 1;

    IF v_resolved_name IS NULL THEN
      RETURN jsonb_build_object(
        'success', false,
        'error',   'no_name_pool',
        'gender',  v_target_gender::text
      );
    END IF;

    INSERT INTO ai_chats (
      user_id, persona_id, resolved_name, resolved_gender, chosen_gender
    )
    VALUES (
      v_user_id,
      p_persona_id,
      v_resolved_name,
      v_target_gender,
      CASE WHEN v_user_pref = 'other' THEN p_chosen_gender ELSE NULL END
    )
    ON CONFLICT (user_id, persona_id)
      DO UPDATE SET updated_at = now()
    RETURNING id, resolved_name, resolved_gender
      INTO v_chat_id, v_resolved_name, v_resolved_gender;
  ELSE
    -- Chat existente — usa resolved já persistido (validando ownership)
    SELECT resolved_name, resolved_gender
      INTO v_resolved_name, v_resolved_gender
    FROM ai_chats
    WHERE id = v_chat_id AND user_id = v_user_id;

    IF v_resolved_name IS NULL THEN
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

  -- Retorno: tudo que a Edge Function precisa pra renderizar o prompt
  RETURN jsonb_build_object(
    'success',         true,
    'chat_id',         v_chat_id,
    'message_id',      v_message_id,
    'used',            v_used + 1,
    'daily_limit',     v_limit,
    'resolved_name',   v_resolved_name,
    'resolved_gender', v_resolved_gender::text,
    'archetype',       v_archetype,
    'user_name',       v_user_name,
    'user_gender',     v_user_gender::text
  );
END;
$$;


-- ────────────────────────────────────────────────────────────
-- 8. get_ai_personas_for_feed — devolve archetype (não name)
--    NÃO faz mais JOIN com users (zero leak de "Luana"/etc).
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
        'archetype',        ap.archetype,
        'tagline',          ap.tagline,
        'personality_tags', to_jsonb(ap.personality_tags),
        'required_tier',    ai_min_tier_for_slug(ap.slug),
        'is_unlocked',      (v_unlocked ? ap.slug)
      ) AS persona
      FROM ai_personas ap
      WHERE ap.is_active = true
    ) sub
  );
END;
$$;


-- ────────────────────────────────────────────────────────────
-- 9. pricing_config: custo de stamina IA (20 coins → +10 msgs)
-- ────────────────────────────────────────────────────────────

INSERT INTO pricing_config (key, value, label_pt, category) VALUES
  ('ai_stamina', 20, 'Stamina IA — +10 mensagens', 'resenhia')
ON CONFLICT (key) DO NOTHING;


-- ────────────────────────────────────────────────────────────
-- 10. buy_ai_stamina — gasta coins pra desbloquear +10 msgs/dia
--     Padrão: debita wallet → registra coin_transaction → aumenta
--     ai_daily_usage com crédito negativo (message_count -= added).
--     Retorna: success, added, used, daily_limit, balance.
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION buy_ai_stamina(p_persona_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id  uuid := auth.uid();
  v_cost     integer;
  v_added    integer := 10;
  v_balance  integer;
  v_plan     jsonb;
  v_limit    integer;
  v_used     integer;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  -- Custo dinâmico do pricing_config (fallback 20)
  v_cost := pricing_value('ai_stamina', 20);

  -- Saldo de coins
  SELECT vamfo_coins_balance INTO v_balance
  FROM wallet
  WHERE user_id = v_user_id
  FOR UPDATE;

  IF v_balance IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'wallet_not_found');
  END IF;

  IF v_balance < v_cost THEN
    RETURN jsonb_build_object(
      'success',  false,
      'error',    'not_enough_coins',
      'balance',  v_balance,
      'required', v_cost
    );
  END IF;

  -- Debitar coins
  UPDATE wallet
    SET vamfo_coins_balance = vamfo_coins_balance - v_cost,
        updated_at          = now()
    WHERE user_id = v_user_id;

  INSERT INTO coin_transactions (user_id, amount, reason)
    VALUES (v_user_id, -v_cost, 'ai_stamina');

  -- Aumentar cota: diminuir message_count em v_added (floor 0)
  -- Se não existe row pra hoje, cria com count negativo (= crédito).
  INSERT INTO ai_daily_usage (user_id, persona_id, usage_date, message_count)
    VALUES (v_user_id, p_persona_id, CURRENT_DATE, -v_added)
  ON CONFLICT (user_id, persona_id, usage_date)
    DO UPDATE SET message_count = GREATEST(
      ai_daily_usage.message_count - v_added, 0
    );

  -- Ler estado atualizado
  v_plan  := get_user_plan();
  v_limit := COALESCE((v_plan->>'ai_messages_per_day')::integer, 15);

  SELECT message_count INTO v_used
  FROM ai_daily_usage
  WHERE user_id = v_user_id
    AND persona_id = p_persona_id
    AND usage_date = CURRENT_DATE;

  RETURN jsonb_build_object(
    'success',     true,
    'added',       v_added,
    'used',        COALESCE(v_used, 0),
    'daily_limit', v_limit,
    'balance',     v_balance - v_cost
  );
END;
$$;


-- ────────────────────────────────────────────────────────────
-- 11. GRANTS
-- ────────────────────────────────────────────────────────────

GRANT EXECUTE ON FUNCTION send_ai_message(uuid, text, uuid, gender_type)
  TO authenticated;
GRANT EXECUTE ON FUNCTION get_ai_personas_for_feed() TO authenticated;
GRANT EXECUTE ON FUNCTION buy_ai_stamina(uuid) TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 12. PostgREST: reload schema
-- ────────────────────────────────────────────────────────────

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 047_ai_personas_dynamic.sql
-- ============================================================
