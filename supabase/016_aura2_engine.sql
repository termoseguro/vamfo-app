-- ============================================================
-- VAMFO — AURA 2.0 ENGINE
-- Tags + Archetypes + Anti-Troll Shield + Season Rankings
-- ============================================================
-- Substitui fn_update_aura_score (criado em 001/014).
-- Pré-requisito: 014_aura2.sql já aplicado.
-- ============================================================


-- ============================================================
-- 1. TABELA: review_tags  (Taxonomia de Tags — fonte da verdade)
-- ============================================================
-- Sem RLS de escrita: tags são imutáveis via API (só service_role altera).
-- is_red_flag  → notas 1-2 com esta tag recebem multiplicador de dano 3x
-- is_severe    → quarentena imediata + moderação + contagem de assédio
-- archetype_hint → slug do arquétipo que esta tag alimenta
-- ============================================================

CREATE TABLE IF NOT EXISTS review_tags (
  slug           text PRIMARY KEY,
  label_pt       text        NOT NULL,
  category       text        NOT NULL
    CHECK (category IN ('comportamento','personalidade','aparencia','conexao','seguranca')),
  sentiment      text        NOT NULL
    CHECK (sentiment IN ('positive','neutral','negative')),
  is_red_flag    boolean     NOT NULL DEFAULT false,
  is_severe      boolean     NOT NULL DEFAULT false,
  archetype_hint text        -- slug do arquétipo principal desta tag
);

ALTER TABLE review_tags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS review_tags_select ON review_tags;
CREATE POLICY review_tags_select ON review_tags
  FOR SELECT TO authenticated USING (true);


-- ============================================================
-- 2. SEED: Tags (27 tags em 5 categorias)
-- ============================================================

INSERT INTO review_tags (slug, label_pt, category, sentiment, is_red_flag, is_severe, archetype_hint)
VALUES
  -- ── COMPORTAMENTO ─────────────────────────────────────────
  ('pontual',              'Chegou na hora',             'comportamento', 'positive', false, false, 'pe_no_chao'),
  ('respeitou_combinados', 'Respeitou os combinados',    'comportamento', 'positive', false, false, 'safe_choice'),
  ('cancelou_em_cima',    'Cancelou em cima da hora',   'comportamento', 'negative', true,  false, 'sumico_certificado'),
  ('nao_apareceu',        'Não apareceu',                'comportamento', 'negative', true,  false, 'sumico_certificado'),
  ('atrasou_muito',       'Atrasou muito',               'comportamento', 'negative', true,  false, NULL),

  -- ── PERSONALIDADE ─────────────────────────────────────────
  ('bom_de_papo',         'Bom de papo',                 'personalidade', 'positive', false, false, 'safe_choice'),
  ('divertido',           'Divertido',                   'personalidade', 'positive', false, false, 'o_encantador'),
  ('autentico',           'Autêntico',                   'personalidade', 'positive', false, false, 'pe_no_chao'),
  ('direto_ao_ponto',     'Direto ao ponto',             'personalidade', 'positive', false, false, 'inimigo_do_fim'),
  ('romantico',           'Romântico',                   'personalidade', 'positive', false, false, 'charme_nato'),
  ('gentil',              'Gentil',                      'personalidade', 'positive', false, false, 'safe_choice'),
  ('intenso',             'Muito intenso',               'personalidade', 'neutral',  false, false, NULL),
  ('timido',              'Tímido',                      'personalidade', 'neutral',  false, false, NULL),
  ('chato',               'Sem assunto',                 'personalidade', 'negative', true,  false, NULL),
  ('arrogante',           'Arrogante',                   'personalidade', 'negative', true,  false, 'red_flag_ambulante'),
  ('grosseiro',           'Grosseiro',                   'personalidade', 'negative', true,  false, 'red_flag_ambulante'),

  -- ── APARÊNCIA ─────────────────────────────────────────────
  ('foto_combinou',       'Foto igual ao perfil',        'aparencia',     'positive', false, false, 'pe_no_chao'),
  ('bem_cuidado',         'Bem cuidado(a)',               'aparencia',     'positive', false, false, NULL),
  ('foto_nao_combinou',   'Foto muito diferente',        'aparencia',     'negative', true,  false, 'fantasma_real'),
  ('descuidado',          'Descuidado(a)',                'aparencia',     'negative', true,  false, 'fantasma_real'),

  -- ── CONEXÃO ───────────────────────────────────────────────
  ('boa_quimica',         'Boa química',                 'conexao',       'positive', false, false, 'charme_nato'),
  ('quero_ver_de_novo',   'Quero ver de novo',           'conexao',       'positive', false, false, 'crush_em_aberto'),
  ('amizade_potencial',   'Melhor como amigo(a)',        'conexao',       'neutral',  false, false, NULL),

  -- ── SEGURANÇA ─────────────────────────────────────────────
  ('respeitoso',          'Respeitoso(a)',                'seguranca',     'positive', false, false, 'safe_choice'),
  ('me_senti_seguro',     'Me fez sentir seguro(a)',     'seguranca',     'positive', false, false, 'safe_choice'),
  ('invasivo',            'Invasivo(a)',                  'seguranca',     'negative', true,  false, 'red_flag_ambulante'),
  ('desconfortavel',      'Me fez sentir mal',           'seguranca',     'negative', true,  false, 'red_flag_ambulante'),
  -- GRAVE: quarentena imediata + moderação + auto-shadowban em 2 reports
  ('assedio',             'Assédio',                     'seguranca',     'negative', true,  true,  'red_flag_ambulante')

ON CONFLICT (slug) DO NOTHING;


-- ============================================================
-- 3. TABELA: review_archetypes (definições dos arquétipos)
-- ============================================================
-- priority: menor número = maior prioridade na atribuição
-- ============================================================

CREATE TABLE IF NOT EXISTS review_archetypes (
  slug        text PRIMARY KEY,
  name_pt     text    NOT NULL,
  emoji       text    NOT NULL DEFAULT '',
  description text,
  priority    integer NOT NULL DEFAULT 10
);

ALTER TABLE review_archetypes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS archetypes_select ON review_archetypes;
CREATE POLICY archetypes_select ON review_archetypes
  FOR SELECT TO authenticated USING (true);

INSERT INTO review_archetypes (slug, name_pt, emoji, description, priority)
VALUES
  ('red_flag_ambulante', 'Red Flag Ambulante', '🚩', 'Múltiplos sinais de alerta relatados por pessoas diferentes.',    1),
  ('sumico_certificado', 'Sumiço Certificado', '👻', 'Histórico de cancelamentos e no-shows.',                           2),
  ('safe_choice',        'Safe Choice',        '🛡️', 'Respeitoso e ótimo de papo — difícil dar errado.',                3),
  ('charme_nato',        'Charme Nato',        '✨', 'Química boa e romantismo — o tipo que a gente não esquece.',       4),
  ('pe_no_chao',         'Pé no Chão',         '👟', 'Autêntico e pontual — o que você vê é o que você leva.',          5),
  ('o_encantador',       'O Encantador',       '🎭', 'Divertido e bom de papo — a noite passa rápido.',                 6),
  ('crush_em_aberto',    'Crush em Aberto',    '💘', 'Alguém que as pessoas querem rever — diz tudo.',                  7),
  ('inimigo_do_fim',     'Inimigo do Fim',     '💀', 'Vai direto ao ponto — sem romantismo, sem rodeios.',              8),
  ('fantasma_real',      'Fantasma Real',      '🎭', 'Foto bem diferente da realidade.',                                9),
  ('sem_arquetipo',      'Em construção',      '🔮', 'Ainda sem avaliações suficientes para definir um perfil.',       99)
ON CONFLICT (slug) DO NOTHING;


-- ============================================================
-- 4. ALTER TABLE users
-- ============================================================

ALTER TABLE users
  -- Aura da temporada atual (zerada por reset_season_rankings)
  ADD COLUMN IF NOT EXISTS current_season_aura  numeric(4,2) NOT NULL DEFAULT 0,
  -- Pico histórico de aura (nunca cai, mesmo com decaimento)
  ADD COLUMN IF NOT EXISTS lifetime_aura         numeric(4,2) NOT NULL DEFAULT 0,
  -- Shadowban: usuário existe mas não aparece no discovery/radar
  ADD COLUMN IF NOT EXISTS is_shadowbanned       boolean      NOT NULL DEFAULT false,
  -- Contador de denúncias de assédio (2+ → auto-shadowban)
  ADD COLUMN IF NOT EXISTS assedio_count         integer      NOT NULL DEFAULT 0;

-- Backfill: preenche lifetime_aura e current_season_aura com aura_score atual
UPDATE users
  SET lifetime_aura       = GREATEST(lifetime_aura, aura_score),
      current_season_aura = aura_score
  WHERE aura_score > 0;


-- ============================================================
-- 5. ALTER TABLE reviews
-- ============================================================

ALTER TABLE reviews
  -- Peso efetivo após travas Anti-Troll (0.000 = silenciado)
  ADD COLUMN IF NOT EXISTS review_weight    numeric(4,3) NOT NULL DEFAULT 1.000,
  -- Estado: active (conta), quarantined (suspensa), rejected (descartada)
  ADD COLUMN IF NOT EXISTS status           text         NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'quarantined', 'rejected')),
  -- Flag para fila de moderação humana
  ADD COLUMN IF NOT EXISTS needs_moderation boolean      NOT NULL DEFAULT false;


-- ============================================================
-- 6. REMOVER trigger/função legada de aura (substituída abaixo)
-- ============================================================

DROP TRIGGER IF EXISTS trg_update_aura ON reviews;
DROP FUNCTION IF EXISTS fn_update_aura_score();


-- ============================================================
-- 7. submit_review — validação completa de tags
-- ============================================================
-- Substitui 007_trato_reviews.sql + 009_submit_review_fix.sql.
-- Valida: estrelas, quantidade de tags (1–4), tags válidas,
--         participação no match, trato aceito, duplicidade.
-- O INSERT dispara automaticamente a mega-trigger abaixo.
-- ============================================================

CREATE OR REPLACE FUNCTION submit_review(
  p_match_id uuid,
  p_stars    smallint,
  p_tags     text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id       uuid := auth.uid();
  v_other_id      uuid;
  v_rev_id        uuid;
  v_invalid_count integer;
BEGIN
  -- Validação: estrelas 1–5
  IF p_stars NOT BETWEEN 1 AND 5 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_stars');
  END IF;

  -- Validação: mínimo 1 tag, máximo 4
  IF array_length(p_tags, 1) IS NULL OR array_length(p_tags, 1) < 1 THEN
    RETURN jsonb_build_object('success', false, 'error', 'tags_required');
  END IF;
  IF array_length(p_tags, 1) > 4 THEN
    RETURN jsonb_build_object('success', false, 'error', 'too_many_tags');
  END IF;

  -- Validação: todas as tags existem na taxonomia
  SELECT COUNT(*) INTO v_invalid_count
    FROM unnest(p_tags) AS t(slug)
    WHERE NOT EXISTS (SELECT 1 FROM review_tags rt WHERE rt.slug = t.slug);

  IF v_invalid_count > 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_tags');
  END IF;

  -- Participante do match?
  SELECT CASE WHEN user1_id = v_user_id THEN user2_id ELSE user1_id END
    INTO v_other_id
    FROM matches
    WHERE id = p_match_id
      AND v_user_id IN (user1_id, user2_id);

  IF v_other_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'match_not_found');
  END IF;

  -- Trato obrigatório (aceito ou revogado)
  IF NOT EXISTS (
    SELECT 1 FROM o_trato_logs
    WHERE match_id = p_match_id AND status IN ('accepted', 'revoked')
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'no_trato');
  END IF;

  -- Já avaliou este match?
  IF EXISTS (
    SELECT 1 FROM reviews
    WHERE reviewer_id = v_user_id AND match_id = p_match_id
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'already_reviewed');
  END IF;

  BEGIN
    INSERT INTO reviews (reviewer_id, reviewed_id, match_id, stars, tags)
      VALUES (v_user_id, v_other_id, p_match_id, p_stars, p_tags)
      RETURNING id INTO v_rev_id;
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('success', false, 'error', 'already_reviewed');
  END;

  RETURN jsonb_build_object('success', true, 'review_id', v_rev_id);
END;
$$;

GRANT EXECUTE ON FUNCTION submit_review(uuid, smallint, text[]) TO authenticated;


-- ============================================================
-- 8. MEGA-TRIGGER: process_review_and_aura
-- ============================================================
--
-- Executa ANTES de cada INSERT em reviews (BEFORE trigger).
-- Roda as 4 Travas Anti-Troll em sequência e calcula o peso
-- efetivo da review antes de gravá-la. Se aprovada, recalcula
-- a aura ponderada do usuário avaliado.
--
-- ── FÓRMULA DE AURA ────────────────────────────────────────
--   aura = SUM(stars_i × weight_i × dmg_i) / SUM(weight_i × dmg_i)
--   onde dmg_i = 3.0  se stars_i ≤ 2  (Red Flag: dano triplo)
--              = 1.0  caso contrário
--
--   Resultado clampado entre 1.0 (floor com reviews) e 5.0.
--
-- ── TRAVAS ─────────────────────────────────────────────────
--   1. Maturação:        < 5 reviews dadas → peso 0 para notas baixas
--   2. Credibilidade:    aura < 3.0 atacando aura > 4.5 → −90% dano
--   3. Troll Penalty:    > 60% das notas dadas são 1-2 → peso 0
--   4. Discrepância:     5⭐ + 1⭐ no mesmo match → quarentena
--
-- ── ASSÉDIO ────────────────────────────────────────────────
--   Tag 'assedio' → quarentena + moderação.
--   2 reports independentes → auto-shadowban.
--   Um report sozinho NÃO shadowbana (proteção contra vingança).
-- ============================================================

CREATE OR REPLACE FUNCTION process_review_and_aura()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  -- ─── Stats do reviewer (usados nas Travas 1 e 3) ──────────
  v_reviewer_total   integer;   -- total de reviews dadas (excl. rejeitadas)
  v_reviewer_low     integer;   -- dentre essas, quantas foram 1-2 estrelas

  -- ─── Aura scores para Trava 2 ─────────────────────────────
  v_reviewer_aura    numeric;
  v_reviewed_aura    numeric;

  -- ─── Resultado das travas ─────────────────────────────────
  v_weight           numeric(4,3) := 1.000;    -- peso efetivo (pode chegar a 0)
  v_status           text         := 'active'; -- 'active' | 'quarantined'
  v_needs_mod        boolean      := false;
  v_is_low_star      boolean;                  -- stars ≤ 2

  -- ─── Para Trava 4 (discrepância no match) ─────────────────
  v_other_stars      smallint;

  -- ─── Para assédio ─────────────────────────────────────────
  v_new_assedio      integer;

  -- ─── Aura recalculada ─────────────────────────────────────
  v_new_aura         numeric(4,2);
BEGIN
  v_is_low_star := NEW.stars <= 2;

  -- ── Busca stats do reviewer (uma única query, reusada) ─────
  -- Rejeitadas não contam como "histórico real"
  SELECT
    COUNT(*)                            AS total,
    COUNT(*) FILTER (WHERE stars <= 2)  AS low_count
  INTO v_reviewer_total, v_reviewer_low
  FROM reviews
  WHERE reviewer_id = NEW.reviewer_id
    AND status != 'rejected';

  -- ============================================================
  -- TRAVA 1 — Tempo de Maturação
  -- Reviewer ainda sem histórico suficiente (< 5 reviews dadas)
  -- não tem "crédito" para punir com nota baixa.
  -- A review ainda é inserida para construir o histórico.
  -- ============================================================
  IF v_is_low_star AND v_reviewer_total < 5 THEN
    -- Peso zero: a nota baixa existe no sistema mas não causa dano
    v_weight := 0.000;
  END IF;

  -- ============================================================
  -- TRAVA 2 — Credibilidade Relativa
  -- Usuário de baixa reputação (< 3.0) tentando destruir
  -- um usuário de alta reputação (> 4.5) com nota 1 →
  -- dano reduzido em 90% (o voto quase não machuca).
  -- Só aplica se o peso ainda não está em zero (Trava 1).
  -- ============================================================
  IF v_weight > 0 AND NEW.stars = 1 THEN
    SELECT aura_score INTO v_reviewer_aura FROM users WHERE id = NEW.reviewer_id;
    SELECT aura_score INTO v_reviewed_aura FROM users WHERE id = NEW.reviewed_id;

    -- COALESCE protege usuários sem reviews ainda (aura_score pode ser 0)
    IF COALESCE(v_reviewer_aura, 0) < 3.0
       AND COALESCE(v_reviewed_aura, 0) > 4.5
    THEN
      -- Redução de 90%: 1.000 → 0.100
      v_weight := v_weight * 0.100;
    END IF;
  END IF;

  -- ============================================================
  -- TRAVA 3 — Troll Penalty (Punição do Reclamão)
  -- Se o reviewer já deu notas 1-2 em mais de 60% do seu histórico
  -- (mínimo 5 reviews para ativar, evitando falsos positivos),
  -- todas as suas avaliações passam a ter peso zero.
  -- Ele continua podendo "avaliar" mas o banco ignora o dano.
  -- ============================================================
  IF v_weight > 0
     AND v_reviewer_total >= 5
     AND v_reviewer_low::numeric / v_reviewer_total > 0.60
  THEN
    v_weight := 0.000;
  END IF;

  -- ============================================================
  -- TRAVA 4 — Quarentena de Discrepância (Suspeita de Vingança)
  -- Se no MESMO match_id o avaliado (NEW.reviewed_id) já deu
  -- 5 estrelas para o reviewer (NEW.reviewer_id), e agora o
  -- reviewer está dando 1 estrela → discrepância extrema.
  -- Review vai para quarentena: dano suspenso até revisão humana.
  -- ============================================================
  IF NEW.stars = 1 THEN
    SELECT r.stars INTO v_other_stars
      FROM reviews r
      WHERE r.match_id    = NEW.match_id
        AND r.reviewer_id = NEW.reviewed_id   -- o avaliado avaliou o reviewer
        AND r.reviewed_id = NEW.reviewer_id   -- e avaliou exatamente este reviewer
        AND r.status      = 'active'
      LIMIT 1;

    IF v_other_stars = 5 THEN
      -- Possível vingança: suspende sem aplicar dano
      v_status    := 'quarantined';
      v_weight    := 0.000;
      v_needs_mod := true;
    END IF;
  END IF;

  -- ============================================================
  -- TAG ESPECIAL: assédio
  -- Comportamento grave merece tratamento diferenciado:
  --   • Quarentena imediata (dano não aplicado diretamente)
  --   • Flag de moderação humana
  --   • 1 report   → registrado, nada mais (proteção contra calúnia)
  --   • 2+ reports → auto-shadowban (2 vozes independentes = padrão)
  -- O auto-shadowban por assédio NÃO é desfeito por reviews boas;
  -- só moderação humana pode revertê-lo (futuro painel de admin).
  -- ============================================================
  IF 'assedio' = ANY(NEW.tags) THEN
    v_status    := 'quarantined';
    v_weight    := 0.000;
    v_needs_mod := true;

    -- Incrementa contador e lê novo valor atomicamente
    UPDATE users
      SET assedio_count = assedio_count + 1
      WHERE id = NEW.reviewed_id
      RETURNING assedio_count INTO v_new_assedio;

    -- 2 reports independentes → shadowban automático
    IF v_new_assedio >= 2 THEN
      UPDATE users
        SET is_shadowbanned = true
        WHERE id = NEW.reviewed_id;
    END IF;
  END IF;

  -- ─── Grava os campos calculados na linha a ser inserida ────
  NEW.review_weight    := v_weight;
  NEW.status           := v_status;
  NEW.needs_moderation := v_needs_mod;

  -- ============================================================
  -- RECÁLCULO DE AURA (só quando ativa e com peso real)
  --
  -- BEFORE trigger: a nova row ainda NÃO está na tabela,
  -- então somamos ela manualmente ao SUM das existentes.
  --
  -- Fórmula ponderada com dano 3× para notas 1-2:
  --   numerador   = Σ(stars_i × weight_i × dmg_i) + stars_new × w × dmg_new
  --   denominador = Σ(weight_i × dmg_i)            + w × dmg_new
  --
  -- Calma ao calibrar: se quiser mudar o multiplicador de dano
  -- (atualmente 3.0), altere os dois CASE abaixo de forma idêntica.
  -- ============================================================
  IF v_status = 'active' AND v_weight > 0 THEN
    SELECT ROUND(
        -- Numerador
        (
          COALESCE(
            SUM(r.stars::numeric
                * r.review_weight
                * CASE WHEN r.stars <= 2 THEN 3.0 ELSE 1.0 END),
            0
          )
          + NEW.stars::numeric
            * v_weight
            * CASE WHEN NEW.stars <= 2 THEN 3.0 ELSE 1.0 END
        )
        /
        -- Denominador (NULLIF evita divisão por zero)
        NULLIF(
          COALESCE(
            SUM(r.review_weight
                * CASE WHEN r.stars <= 2 THEN 3.0 ELSE 1.0 END),
            0
          )
          + v_weight
            * CASE WHEN NEW.stars <= 2 THEN 3.0 ELSE 1.0 END
        , 0)
      , 2)
    INTO v_new_aura
    FROM reviews r
    WHERE r.reviewed_id    = NEW.reviewed_id
      AND r.status         = 'active'
      AND r.review_weight  > 0;

    -- Clamp: [1.0, 5.0] para usuários com ao menos uma review ativa
    -- (floor 1.0 porque min(stars) = 1 → (1×w×3)/(w×3) = 1.0 naturalmente)
    v_new_aura := LEAST(5.0, GREATEST(1.0, COALESCE(v_new_aura, 1.0)));

    UPDATE users
      SET
        -- Aura principal (atualizada a cada review)
        aura_score          = v_new_aura,

        -- Temporada atual (zerada por reset_season_rankings)
        current_season_aura = v_new_aura,

        -- Lifetime: guarda o maior pico histórico — nunca cai
        lifetime_aura       = GREATEST(lifetime_aura, v_new_aura),

        -- Top Rated: threshold de 4.5
        is_top_rated        = (v_new_aura >= 4.5),

        -- Shadowban por aura baixa: threshold 2.5
        -- OR preserva shadowban já ativo (assédio não é curado por nota boa)
        is_shadowbanned     = is_shadowbanned OR (v_new_aura < 2.5),

        -- Reset do timer de decaimento (014_aura2.sql)
        last_review_date    = now()

      WHERE id = NEW.reviewed_id;
  END IF;

  RETURN NEW;
END;
$$;

-- Registra como BEFORE INSERT (precisa modificar NEW antes de gravar)
DROP TRIGGER IF EXISTS trg_process_review ON reviews;
CREATE TRIGGER trg_process_review
  BEFORE INSERT ON reviews
  FOR EACH ROW EXECUTE FUNCTION process_review_and_aura();


-- ============================================================
-- 9. RLS — reviews (defesa em profundidade)
-- ============================================================
-- submit_review já é SECURITY DEFINER (bypassa RLS),
-- mas estas políticas bloqueiam chamadas diretas à tabela.
-- ============================================================

ALTER TABLE reviews ENABLE ROW LEVEL SECURITY;

-- INSERT: só o próprio usuário, só em matches que participa
DROP POLICY IF EXISTS reviews_insert ON reviews;
CREATE POLICY reviews_insert ON reviews
  FOR INSERT TO authenticated
  WITH CHECK (
    reviewer_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM matches m
      WHERE m.id = reviews.match_id
        AND auth.uid() IN (m.user1_id, m.user2_id)
    )
  );

-- SELECT: vê as reviews que DEU ou que RECEBEU (nunca as de terceiros)
DROP POLICY IF EXISTS reviews_select ON reviews;
CREATE POLICY reviews_select ON reviews
  FOR SELECT TO authenticated
  USING (
    reviewer_id = auth.uid()
    OR reviewed_id = auth.uid()
  );

-- UPDATE: NINGUÉM via API (só SECURITY DEFINER — futuro painel de admin)
DROP POLICY IF EXISTS reviews_no_update ON reviews;
CREATE POLICY reviews_no_update ON reviews
  FOR UPDATE TO authenticated
  USING (false);

-- DELETE: NINGUÉM via API
DROP POLICY IF EXISTS reviews_no_delete ON reviews;
CREATE POLICY reviews_no_delete ON reviews
  FOR DELETE TO authenticated
  USING (false);


-- ============================================================
-- 10. RPC: get_user_archetype
-- ============================================================
-- Retorna o arquétipo visual do usuário com base nas tags mais
-- frequentes nas suas reviews ativas.
--
-- Lógica de atribuição por prioridade (menor priority = ganha):
--   1. red_flag_ambulante → ≥ 3 tipos distintos de red flag
--   2. sumico_certificado → cancelou_em_cima ou nao_apareceu no top
--   3. safe_choice        → respeitoso + bom_de_papo no top
--   4. charme_nato        → romantico + boa_quimica no top
--   5. pe_no_chao         → autentico + pontual no top
--   6. o_encantador       → divertido + bom_de_papo no top
--   7. crush_em_aberto    → quero_ver_de_novo no top 2
--   8. inimigo_do_fim     → direto_ao_ponto é a tag #1
--   9. fantasma_real      → foto_nao_combinou no top
--  99. sem_arquetipo      → < 3 reviews ou sem padrão claro
-- ============================================================

CREATE OR REPLACE FUNCTION get_user_archetype(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_review_count    integer;
  v_red_flag_types  integer;   -- tipos distintos de red flag recebidos
  v_archetype_slug  text := 'sem_arquetipo';
  v_archetype_row   review_archetypes%ROWTYPE;
  v_top_tags        text[];    -- top 6 tags por frequência
BEGIN
  -- Mínimo 3 reviews ativas para atribuir arquétipo
  SELECT COUNT(*) INTO v_review_count
    FROM reviews
    WHERE reviewed_id = p_user_id AND status = 'active';

  IF v_review_count < 3 THEN
    SELECT * INTO v_archetype_row
      FROM review_archetypes WHERE slug = 'sem_arquetipo';

    RETURN jsonb_build_object(
      'slug',          'sem_arquetipo',
      'name',          v_archetype_row.name_pt,
      'emoji',         v_archetype_row.emoji,
      'description',   v_archetype_row.description,
      'review_count',  v_review_count
    );
  END IF;

  -- Top 6 tags por frequência (array ordenado: [1] = mais frequente)
  SELECT ARRAY_AGG(tag_slug)
  INTO v_top_tags
  FROM (
    SELECT unnest(r.tags) AS tag_slug, COUNT(*) AS cnt
      FROM reviews r
      WHERE r.reviewed_id = p_user_id
        AND r.status      = 'active'
      GROUP BY tag_slug
      ORDER BY cnt DESC
      LIMIT 6
  ) sub;

  -- Conta tipos distintos de red flag no histórico do usuário
  SELECT COUNT(DISTINCT t.tag_slug) INTO v_red_flag_types
    FROM (
      SELECT unnest(r.tags) AS tag_slug
        FROM reviews r
        WHERE r.reviewed_id = p_user_id AND r.status = 'active'
    ) t
    JOIN review_tags rt ON rt.slug = t.tag_slug AND rt.is_red_flag = true;

  -- ─── Verificação em ordem de prioridade ────────────────────
  IF v_red_flag_types >= 3 THEN
    -- Prioridade 1: red flags de ≥ 3 categorias distintas
    v_archetype_slug := 'red_flag_ambulante';

  ELSIF 'cancelou_em_cima' = ANY(v_top_tags)
     OR 'nao_apareceu'     = ANY(v_top_tags) THEN
    -- Prioridade 2: padrão de sumiço
    v_archetype_slug := 'sumico_certificado';

  ELSIF 'respeitoso' = ANY(v_top_tags)
    AND 'bom_de_papo' = ANY(v_top_tags) THEN
    -- Prioridade 3: seguro e comunicativo
    v_archetype_slug := 'safe_choice';

  ELSIF 'romantico' = ANY(v_top_tags)
    AND 'boa_quimica' = ANY(v_top_tags) THEN
    -- Prioridade 4: romantico + química
    v_archetype_slug := 'charme_nato';

  ELSIF 'autentico' = ANY(v_top_tags)
    AND 'pontual'    = ANY(v_top_tags) THEN
    -- Prioridade 5: confiável e sem drama
    v_archetype_slug := 'pe_no_chao';

  ELSIF 'divertido'   = ANY(v_top_tags)
    AND 'bom_de_papo' = ANY(v_top_tags) THEN
    -- Prioridade 6: energia boa
    v_archetype_slug := 'o_encantador';

  ELSIF v_top_tags[1] = 'quero_ver_de_novo'
     OR v_top_tags[2] = 'quero_ver_de_novo' THEN
    -- Prioridade 7: desejo de continuidade
    v_archetype_slug := 'crush_em_aberto';

  ELSIF v_top_tags[1] = 'direto_ao_ponto' THEN
    -- Prioridade 8: objetividade domina
    v_archetype_slug := 'inimigo_do_fim';

  ELSIF 'foto_nao_combinou' = ANY(v_top_tags) THEN
    -- Prioridade 9: perfil enganoso
    v_archetype_slug := 'fantasma_real';

  ELSE
    v_archetype_slug := 'sem_arquetipo';
  END IF;

  SELECT * INTO v_archetype_row
    FROM review_archetypes WHERE slug = v_archetype_slug;

  RETURN jsonb_build_object(
    'slug',            v_archetype_slug,
    'name',            v_archetype_row.name_pt,
    'emoji',           v_archetype_row.emoji,
    'description',     v_archetype_row.description,
    'review_count',    v_review_count,
    'red_flag_count',  v_red_flag_types,
    'top_tags',        v_top_tags
  );
END;
$$;

GRANT EXECUTE ON FUNCTION get_user_archetype(uuid) TO authenticated;


-- ============================================================
-- 11. RPC: reset_season_rankings
-- ============================================================
-- Zera current_season_aura e is_top_rated de todos os usuários.
-- Força reengajamento: ninguém mantém o selo "Top Avaliado"
-- sem novas avaliações na temporada.
--
-- NÃO afeta: aura_score, lifetime_aura, is_shadowbanned.
-- Só pode ser chamada por service_role (cron ou admin).
-- Sugestão de agendamento: 0 0 1 */3 *  (dia 1 a cada 3 meses)
-- ============================================================

CREATE OR REPLACE FUNCTION reset_season_rankings()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_affected integer;
BEGIN
  -- Bloqueia chamadas de usuários autenticados comuns.
  -- service_role e postgres não têm auth.uid() definido.
  IF auth.uid() IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'unauthorized');
  END IF;

  UPDATE users
    SET current_season_aura = 0,
        is_top_rated        = false;

  GET DIAGNOSTICS v_affected = ROW_COUNT;

  RETURN jsonb_build_object(
    'success',        true,
    'users_affected', v_affected,
    'reset_at',       now()
  );
END;
$$;

-- Revoga acesso de usuários autenticados; apenas service_role chama
REVOKE EXECUTE ON FUNCTION reset_season_rankings() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION reset_season_rankings() FROM authenticated;
GRANT  EXECUTE ON FUNCTION reset_season_rankings() TO service_role;


-- ============================================================
-- 12. ÍNDICES
-- ============================================================

-- Acelera Travas 1 e 3 (COUNT do histórico do reviewer)
CREATE INDEX IF NOT EXISTS idx_reviews_reviewer_stats
  ON reviews (reviewer_id, stars, status);

-- Acelera recálculo de aura (SUM ponderado por avaliado)
CREATE INDEX IF NOT EXISTS idx_reviews_reviewed_active
  ON reviews (reviewed_id, status, review_weight)
  WHERE status = 'active';

-- Acelera busca de tags para get_user_archetype
CREATE INDEX IF NOT EXISTS idx_reviews_tags_active
  ON reviews USING gin (tags)
  WHERE status = 'active';

-- Acelera busca de usuários que precisam de moderação
CREATE INDEX IF NOT EXISTS idx_users_moderation
  ON users (is_shadowbanned, assedio_count)
  WHERE is_shadowbanned = true OR assedio_count > 0;

-- Acelera Trava 4 (discrepância no mesmo match)
CREATE INDEX IF NOT EXISTS idx_reviews_match_reviewer
  ON reviews (match_id, reviewer_id, reviewed_id, stars)
  WHERE status = 'active';

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — AURA 2.0 ENGINE
-- ============================================================
--
-- Para calibrar pesos depois:
--   • Multiplicador de dano (Red Flags): alterar 3.0 nos dois CASE do trigger
--   • Threshold shadowban por aura:      alterar 2.5 no UPDATE users
--   • Threshold Top Rated:               alterar 4.5 no UPDATE users
--   • Threshold Trava 2 (reviewer):      alterar 3.0 no IF da Trava 2
--   • Threshold Trava 2 (avaliado):      alterar 4.5 no IF da Trava 2
--   • Threshold Troll Penalty:           alterar 0.60 na Trava 3
--   • Maturação mínima:                  alterar 5 reviews na Trava 1
--   • Auto-shadowban assédio:            alterar >= 2 reports
-- ============================================================
