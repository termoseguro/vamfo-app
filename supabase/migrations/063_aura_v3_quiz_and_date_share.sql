-- ============================================================
--  063_aura_v3_quiz_and_date_share.sql
--  Fase 5 — Aura v3 (estilo Lulu) + Share My Date
--
--  A) FIX CRÍTICO — reviews.status
--     Diagnóstico (confirmado lendo 016/048 + ordem de triggers):
--       • 016 criou status CHECK ('active','quarantined','rejected'),
--         default 'active', e TODO o motor de Aura (pesos, anti-troll,
--         índices parciais) filtra status='active'.
--       • 048 assumiu ('published','pending_moderation') via
--         ADD COLUMN IF NOT EXISTS → no-op, CHECK antigo permaneceu.
--       • trg_auto_moderate_review (048) roda ANTES de trg_process_review
--         (ordem alfabética) e tem seu valor sobrescrito pela 016 →
--         o INSERT nunca falhou, MAS:
--           - a auto-moderação da 048 é anulada;
--           - get_profile_reputation/get_profile_reviews e o UPDATE de
--             aura em submit_review filtram 'published' e retornam
--             SEMPRE VAZIO (ReputationCard, anéis e histograma mortos).
--     Correção: unificar no vocabulário da 016 (motor bom, índices
--     parciais dependem dele) e adaptar as funções da 048/052.
--
--  B) AURA v3 — quiz estilo Lulu
--     A pessoa NUNCA dá nota: responde múltipla escolha e o servidor
--     calcula. Opções vão ao client SEM os pesos (anti-gaming).
--     Contexto (1º date / já saímos) calibra as perguntas.
--     Tag positiva obrigatória quando há tag de alerta.
--
--  C) SHARE MY DATE
--     Link de segurança com nome (só primeiro), local e horário do
--     Trato. Snapshot no momento da criação; expira 24h após o date.
--     Privacidade: NÃO expõe foto nem sobrenome do outro (LGPD).
--
--  SAFE TO RE-RUN.
-- ============================================================


-- ════════════════════════════════════════════════════════════
--  A) FIX: normalização de reviews.status
-- ════════════════════════════════════════════════════════════

DO $$
DECLARE
  c record;
BEGIN
  -- 1. Remove TODOS os CHECKs que mencionam status (de 016 e/ou 048)
  FOR c IN
    SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
     WHERE rel.relname = 'reviews'
       AND con.contype = 'c'
       AND pg_get_constraintdef(con.oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE reviews DROP CONSTRAINT %I', c.conname);
    RAISE NOTICE 'check removido: %', c.conname;
  END LOOP;

  -- 2. Converge valores para o vocabulário da 016
  UPDATE reviews SET status = 'active'      WHERE status = 'published';
  UPDATE reviews SET status = 'quarantined' WHERE status = 'pending_moderation';

  -- 3. Default + CHECK canônico
  ALTER TABLE reviews ALTER COLUMN status SET DEFAULT 'active';
  ALTER TABLE reviews
    ADD CONSTRAINT reviews_status_check
    CHECK (status IN ('active', 'quarantined', 'rejected'));
END;
$$;

COMMENT ON COLUMN reviews.status IS
  'active = conta para a Aura e aparece no perfil. quarantined = retida '
  '(nota baixa, tag de alerta ou suspeita de troll). rejected = descartada '
  'pela moderação. Vocabulário canônico desde a migration 063.';


-- ── A2. Auto-moderação por nota de categoria (048 corrigida) ──
--  Roda DEPOIS de trg_process_review (nome com prefixo zz → ordem
--  alfabética) e só ESCALA: nunca rebaixa decisão da engine 016.

CREATE OR REPLACE FUNCTION fn_auto_moderate_review()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status = 'rejected' THEN
    RETURN NEW; -- decisão final da moderação, não mexe
  END IF;

  IF (
    NEW.stars < 3
    OR COALESCE(NEW.rating_educacao, 5)        < 3
    OR COALESCE(NEW.rating_seguranca, 5)       < 3
    OR COALESCE(NEW.rating_fidelidade_foto, 5) < 3
    OR COALESCE(NEW.rating_vibe, 5)            < 3
    OR COALESCE(array_length(NEW.hashtags_alerts, 1), 0) > 0
  ) THEN
    NEW.status      := 'quarantined';
    NEW.is_red_flag := true;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_moderate_review ON reviews;
DROP TRIGGER IF EXISTS trg_zz_auto_moderate_review ON reviews;
CREATE TRIGGER trg_zz_auto_moderate_review
  BEFORE INSERT OR UPDATE ON reviews
  FOR EACH ROW
  EXECUTE FUNCTION fn_auto_moderate_review();


-- ── A3. Funções da 048/052 com o filtro correto ──────────────

CREATE OR REPLACE FUNCTION get_profile_reviews(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN COALESCE((
    SELECT jsonb_agg(review ORDER BY review->>'created_at' DESC)
    FROM (
      SELECT jsonb_build_object(
        'id',                    r.id,
        'stars',                 r.stars,
        'rating_educacao',       r.rating_educacao,
        'rating_seguranca',      r.rating_seguranca,
        'rating_fidelidade_foto', r.rating_fidelidade_foto,
        'rating_vibe',           r.rating_vibe,
        'hashtags_positives',    to_jsonb(r.hashtags_positives),
        'hashtags_alerts',       to_jsonb(r.hashtags_alerts),
        'tags',                  to_jsonb(r.tags),
        'created_at',            r.created_at
      ) AS review
      FROM reviews r
      WHERE r.reviewed_id = p_user_id
        AND r.status = 'active'
      ORDER BY r.created_at DESC
      LIMIT 50
    ) sub
  ), '[]'::jsonb);
END;
$$;

GRANT EXECUTE ON FUNCTION get_profile_reviews(uuid) TO authenticated;


CREATE OR REPLACE FUNCTION get_profile_reputation(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total          integer;
  v_avg_overall    numeric;
  v_avg_educacao   numeric;
  v_avg_seguranca  numeric;
  v_avg_fidelidade numeric;
  v_avg_vibe       numeric;
  v_distribution   jsonb;
  v_top_positives  jsonb;
  v_top_alerts     jsonb;
BEGIN
  SELECT
    COUNT(*),
    ROUND(AVG(stars)::numeric, 1),
    ROUND(AVG(rating_educacao)::numeric, 1),
    ROUND(AVG(rating_seguranca)::numeric, 1),
    ROUND(AVG(rating_fidelidade_foto)::numeric, 1),
    ROUND(AVG(rating_vibe)::numeric, 1)
  INTO
    v_total, v_avg_overall, v_avg_educacao, v_avg_seguranca,
    v_avg_fidelidade, v_avg_vibe
  FROM reviews
  WHERE reviewed_id = p_user_id
    AND status = 'active';

  SELECT COALESCE(jsonb_object_agg(stars::text, cnt), '{}'::jsonb)
  INTO v_distribution
  FROM (
    SELECT stars, COUNT(*) AS cnt
    FROM reviews
    WHERE reviewed_id = p_user_id
      AND status = 'active'
    GROUP BY stars
  ) sub;

  -- Princípio LULU: nada exposto com menos de 3 reviews concordando
  SELECT COALESCE(jsonb_agg(jsonb_build_object('tag', tag, 'count', cnt)
                            ORDER BY cnt DESC), '[]'::jsonb)
  INTO v_top_positives
  FROM (
    SELECT unnest(hashtags_positives) AS tag, COUNT(*) AS cnt
    FROM reviews
    WHERE reviewed_id = p_user_id
      AND status = 'active'
    GROUP BY tag
    HAVING COUNT(*) >= 3
    ORDER BY COUNT(*) DESC
    LIMIT 8
  ) sub;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('tag', tag, 'count', cnt)
                            ORDER BY cnt DESC), '[]'::jsonb)
  INTO v_top_alerts
  FROM (
    SELECT unnest(hashtags_alerts) AS tag, COUNT(*) AS cnt
    FROM reviews
    WHERE reviewed_id = p_user_id
      AND status = 'active'
    GROUP BY tag
    HAVING COUNT(*) >= 3
    ORDER BY COUNT(*) DESC
    LIMIT 5
  ) sub;

  RETURN jsonb_build_object(
    'total_reviews',    COALESCE(v_total, 0),
    'avg_overall',      v_avg_overall,
    'rings', jsonb_build_object(
      'educacao',    v_avg_educacao,
      'seguranca',   v_avg_seguranca,
      'fidelidade',  v_avg_fidelidade,
      'vibe',        v_avg_vibe
    ),
    'distribution',     v_distribution,
    'top_positives',    v_top_positives,
    'top_alerts',       v_top_alerts,
    'has_min_reviews',  (COALESCE(v_total, 0) >= 3)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION get_profile_reputation(uuid) TO authenticated;


-- ════════════════════════════════════════════════════════════
--  B) AURA v3 — quiz estilo Lulu
-- ════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS review_quiz_questions (
  id          text PRIMARY KEY,
  category    text NOT NULL,          -- educacao|seguranca|fidelidade|vibe|extra
  question_pt text NOT NULL,
  options     jsonb NOT NULL,         -- [{"id","label","score"}] — score NUNCA vai ao client
  weight      numeric NOT NULL DEFAULT 1.0,
  contexts    text[] NOT NULL DEFAULT ARRAY['first_date','recurring'],
  sort_order  integer NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true
);

ALTER TABLE review_quiz_questions ENABLE ROW LEVEL SECURITY;
-- Sem policies: leitura só via get_review_quiz (que remove os scores)

INSERT INTO review_quiz_questions (id, category, question_pt, options, weight, contexts, sort_order) VALUES
  ('seguranca', 'seguranca',
   'Como você se sentiu perto dessa pessoa?',
   '[{"id":"sg5","label":"Super à vontade, do começo ao fim","score":5},
     {"id":"sg4","label":"Tranquilo, sem estranheza","score":4},
     {"id":"sg3","label":"Normal, nada demais","score":3},
     {"id":"sg2","label":"Fiquei um pouco desconfortável","score":2},
     {"id":"sg1","label":"Me senti inseguro(a)","score":1}]'::jsonb,
   1.3, ARRAY['first_date','recurring'], 1),

  ('educacao', 'educacao',
   'E o tratamento — com você e com quem estava em volta?',
   '[{"id":"ed5","label":"Impecável, dá gosto","score":5},
     {"id":"ed4","label":"Educado, gente boa","score":4},
     {"id":"ed3","label":"Na média","score":3},
     {"id":"ed2","label":"Deixou a desejar","score":2},
     {"id":"ed1","label":"Foi grosso","score":1}]'::jsonb,
   1.1, ARRAY['first_date','recurring'], 2),

  ('fidelidade', 'fidelidade',
   'A pessoa era a mesma das fotos?',
   '[{"id":"fd5","label":"Idêntica — ou melhor ao vivo","score":5},
     {"id":"fd4","label":"Bem parecida","score":4},
     {"id":"fd3","label":"Mudou um pouco","score":3},
     {"id":"fd2","label":"Bem diferente","score":2},
     {"id":"fd1","label":"Parecia outra pessoa","score":1}]'::jsonb,
   1.0, ARRAY['first_date'], 3),

  ('vibe', 'vibe',
   'E a química, como ficou?',
   '[{"id":"vb5","label":"Rolou de verdade","score":5},
     {"id":"vb4","label":"Papo bom, fluiu","score":4},
     {"id":"vb3","label":"Ok, sem faísca","score":3},
     {"id":"vb2","label":"Travado","score":2},
     {"id":"vb1","label":"Zero conexão","score":1}]'::jsonb,
   1.0, ARRAY['first_date','recurring'], 4),

  ('pontualidade', 'extra',
   'Chegou no horário combinado?',
   '[{"id":"pt5","label":"Chegou antes ou na hora","score":5},
     {"id":"pt4","label":"Atrasou pouco e avisou","score":4},
     {"id":"pt3","label":"Atrasou, mas tudo bem","score":3},
     {"id":"pt2","label":"Atrasou muito, sem avisar","score":2},
     {"id":"pt1","label":"Furou o combinado","score":1}]'::jsonb,
   0.6, ARRAY['first_date'], 5),

  ('evolucao', 'extra',
   'Comparando com as outras vezes, como foi?',
   '[{"id":"ev5","label":"Melhor ainda","score":5},
     {"id":"ev4","label":"Igualmente bom","score":4},
     {"id":"ev3","label":"Na mesma","score":3},
     {"id":"ev2","label":"Um pouco pior","score":2},
     {"id":"ev1","label":"Bem pior","score":1}]'::jsonb,
   0.6, ARRAY['recurring'], 5)
ON CONFLICT (id) DO UPDATE SET
  question_pt = EXCLUDED.question_pt,
  options     = EXCLUDED.options,
  weight      = EXCLUDED.weight,
  contexts    = EXCLUDED.contexts,
  sort_order  = EXCLUDED.sort_order;


-- ── B2. get_review_quiz — perguntas SEM os pesos ─────────────

CREATE OR REPLACE FUNCTION get_review_quiz(p_context text DEFAULT 'first_date')
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ctx text := CASE WHEN p_context = 'recurring' THEN 'recurring' ELSE 'first_date' END;
BEGIN
  RETURN COALESCE((
    SELECT jsonb_agg(q ORDER BY q->>'sort')
    FROM (
      SELECT jsonb_build_object(
        'id',       rq.id,
        'sort',     LPAD(rq.sort_order::text, 2, '0'),
        'question', rq.question_pt,
        -- Remove o score: a pessoa não pode "mirar" a nota (regra Lulu)
        'options', (
          SELECT jsonb_agg(jsonb_build_object('id', o->>'id', 'label', o->>'label')
                           ORDER BY ord)
          FROM jsonb_array_elements(rq.options) WITH ORDINALITY AS t(o, ord)
        )
      ) AS q
      FROM review_quiz_questions rq
      WHERE rq.is_active = true
        AND v_ctx = ANY(rq.contexts)
      ORDER BY rq.sort_order
    ) sub
  ), '[]'::jsonb);
END;
$$;

GRANT EXECUTE ON FUNCTION get_review_quiz(text) TO authenticated;


-- ── B3. submit_review_quiz — nota calculada no SERVIDOR ──────

CREATE OR REPLACE FUNCTION submit_review_quiz(
  p_match_id  uuid,
  p_context   text,
  p_answers   jsonb,              -- {"seguranca":"sg5","educacao":"ed4",...}
  p_positives text[] DEFAULT '{}',
  p_alerts    text[] DEFAULT '{}'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id     uuid := auth.uid();
  v_match       record;
  v_reviewed_id uuid;
  v_ctx         text := CASE WHEN p_context = 'recurring' THEN 'recurring' ELSE 'first_date' END;
  v_q           record;
  v_answer      text;
  v_score       numeric;
  v_sum         numeric := 0;
  v_weight_sum  numeric := 0;
  v_stars       smallint;
  v_cat         jsonb := '{}'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  -- Participação no match
  SELECT user1_id, user2_id INTO v_match FROM matches WHERE id = p_match_id;
  IF v_match IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'match_not_found');
  END IF;
  IF v_user_id NOT IN (v_match.user1_id, v_match.user2_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_participant');
  END IF;

  v_reviewed_id := CASE WHEN v_user_id = v_match.user1_id
                        THEN v_match.user2_id ELSE v_match.user1_id END;

  -- Gate: só quem selou O Trato avalia (consentimento — lição Lulu)
  IF NOT EXISTS (
    SELECT 1 FROM o_trato_logs
    WHERE match_id = p_match_id AND status IN ('accepted', 'revoked')
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'no_trato');
  END IF;

  -- Regra Lulu: crítica só acompanhada de reconhecimento
  IF COALESCE(array_length(p_alerts, 1), 0) > 0
     AND COALESCE(array_length(p_positives, 1), 0) = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'positive_tag_required');
  END IF;

  -- Calcula a nota a partir das respostas (client nunca envia estrelas)
  FOR v_q IN
    SELECT * FROM review_quiz_questions
     WHERE is_active = true AND v_ctx = ANY(contexts)
  LOOP
    v_answer := p_answers->>v_q.id;
    IF v_answer IS NULL THEN
      RETURN jsonb_build_object('success', false, 'error', 'incomplete_quiz', 'missing', v_q.id);
    END IF;

    SELECT (o->>'score')::numeric INTO v_score
      FROM jsonb_array_elements(v_q.options) AS o
     WHERE o->>'id' = v_answer;

    IF v_score IS NULL THEN
      RETURN jsonb_build_object('success', false, 'error', 'invalid_answer', 'question', v_q.id);
    END IF;

    v_sum        := v_sum + (v_score * v_q.weight);
    v_weight_sum := v_weight_sum + v_q.weight;

    IF v_q.category <> 'extra' THEN
      v_cat := v_cat || jsonb_build_object(v_q.category, v_score);
    END IF;
  END LOOP;

  IF v_weight_sum = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'no_questions');
  END IF;

  v_stars := GREATEST(1, LEAST(5, ROUND(v_sum / v_weight_sum)))::smallint;

  INSERT INTO reviews (
    reviewer_id, reviewed_id, match_id,
    stars, tags,
    rating_educacao, rating_seguranca, rating_fidelidade_foto, rating_vibe,
    hashtags_positives, hashtags_alerts
  ) VALUES (
    v_user_id, v_reviewed_id, p_match_id,
    v_stars,
    ARRAY(SELECT unnest(p_positives) UNION SELECT unnest(p_alerts)),
    COALESCE((v_cat->>'educacao')::smallint,   v_stars),
    COALESCE((v_cat->>'seguranca')::smallint,  v_stars),
    COALESCE((v_cat->>'fidelidade')::smallint, v_stars),
    COALESCE((v_cat->>'vibe')::smallint,       v_stars),
    p_positives, p_alerts
  );

  -- Aura: média das reviews que contam (a engine 016 refina por peso)
  UPDATE users SET aura_score = COALESCE((
    SELECT ROUND(AVG(stars)::numeric, 1)
      FROM reviews
     WHERE reviewed_id = v_reviewed_id
       AND status = 'active'
  ), aura_score)
  WHERE id = v_reviewed_id;

  RETURN jsonb_build_object('success', true, 'stars', v_stars);
END;
$$;

GRANT EXECUTE ON FUNCTION submit_review_quiz(uuid, text, jsonb, text[], text[]) TO authenticated;


-- ════════════════════════════════════════════════════════════
--  C) SHARE MY DATE — link de segurança
-- ════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS date_shares (
  token        text PRIMARY KEY,
  owner_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id     uuid NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  payload      jsonb NOT NULL,        -- snapshot (sem foto, sem sobrenome)
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_date_shares_owner ON date_shares (owner_id, created_at DESC);

ALTER TABLE date_shares ENABLE ROW LEVEL SECURITY;
-- Sem policies: leitura só pelas RPCs abaixo (token é a credencial)


CREATE OR REPLACE FUNCTION create_date_share(p_match_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_match   record;
  v_other   uuid;
  v_trato   record;
  v_token   text;
  v_when    timestamptz;
  v_payload jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  SELECT user1_id, user2_id INTO v_match FROM matches WHERE id = p_match_id;
  IF v_match IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'match_not_found');
  END IF;
  IF v_uid NOT IN (v_match.user1_id, v_match.user2_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_participant');
  END IF;

  v_other := CASE WHEN v_uid = v_match.user1_id
                  THEN v_match.user2_id ELSE v_match.user1_id END;

  SELECT scheduled_time, location_name, lat_agreed, lng_agreed
    INTO v_trato
    FROM o_trato_logs
   WHERE match_id = p_match_id AND status = 'accepted'
   ORDER BY created_at DESC
   LIMIT 1;

  IF v_trato IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'no_accepted_trato');
  END IF;

  v_when  := COALESCE(v_trato.scheduled_time, now());
  v_token := encode(gen_random_bytes(16), 'hex');

  -- Snapshot mínimo: primeiro nome apenas, sem foto (LGPD)
  SELECT jsonb_build_object(
    'shared_by',     split_part(su.name, ' ', 1),
    'meeting_with',  split_part(ou.name, ' ', 1),
    'scheduled_time', v_trato.scheduled_time,
    'location_name', v_trato.location_name,
    'lat',           v_trato.lat_agreed,
    'lng',           v_trato.lng_agreed
  ) INTO v_payload
  FROM users su, users ou
  WHERE su.id = v_uid AND ou.id = v_other;

  INSERT INTO date_shares (token, owner_id, match_id, payload, expires_at)
  VALUES (v_token, v_uid, p_match_id, v_payload, v_when + interval '24 hours');

  RETURN jsonb_build_object('success', true, 'token', v_token, 'payload', v_payload);
END;
$$;

GRANT EXECUTE ON FUNCTION create_date_share(uuid) TO authenticated;


-- Leitura pública pelo token (o amigo não precisa ter conta).
-- Token de 128 bits = não enumerável.
CREATE OR REPLACE FUNCTION get_date_share(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row date_shares%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM date_shares WHERE token = p_token;

  IF NOT FOUND OR v_row.revoked_at IS NOT NULL OR v_row.expires_at < now() THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_found_or_expired');
  END IF;

  RETURN jsonb_build_object(
    'success',    true,
    'payload',    v_row.payload,
    'expires_at', v_row.expires_at
  );
END;
$$;

GRANT EXECUTE ON FUNCTION get_date_share(text) TO authenticated, anon;


CREATE OR REPLACE FUNCTION revoke_date_share(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE date_shares
     SET revoked_at = now()
   WHERE token = p_token
     AND owner_id = auth.uid()
     AND revoked_at IS NULL;
  RETURN jsonb_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION revoke_date_share(text) TO authenticated;


NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 063_aura_v3_quiz_and_date_share.sql
-- ============================================================
