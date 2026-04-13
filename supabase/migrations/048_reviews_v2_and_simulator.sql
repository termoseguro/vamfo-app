-- ============================================================
--  048_reviews_v2_and_simulator.sql
--  Fase 8 — Reviews Lulu 2.0 + Tutorial Simulator
--
--  CONTEXTO:
--   O VAMFO se diferencia por Segurança Jurídica, Consenso e
--   Reputação. O Trato e Reviews não são acessórios — são o produto.
--   Esta migration evolui o sistema de reviews e adiciona o flag
--   de tutorial completado para o simulator interativo.
--
--  O QUE ESTA MIGRATION FAZ:
--   1. users: + has_completed_tutorial (gate pro simulator)
--   2. reviews: + rating_educacao/seguranca/fidelidade_foto/vibe
--   3. reviews: + hashtags_positives[], hashtags_alerts[]
--   4. reviews: + status (published/pending_moderation)
--   5. Trigger auto-moderação: nota < 3 ou alertas → pending
--   6. Reescreve submit_review com novos campos + moderação
--   7. Nova RPC: get_profile_reviews (feed público de reviews)
--   8. Nova RPC: complete_tutorial (marca flag)
--
--  REGRA-MESTRA: EVOLUI, NÃO SUBSTITUI.
--   • Mantém tabela reviews existente (adiciona colunas)
--   • Mantém stars + tags legados (retrocompatível)
--   • Novos campos nullable pra não quebrar rows existentes
-- ============================================================


-- ────────────────────────────────────────────────────────────
-- 1. users: + has_completed_tutorial
--    Default false: todo novo usuário precisa passar pelo
--    simulator antes de ver a Pista.
-- ────────────────────────────────────────────────────────────

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS has_completed_tutorial boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN users.has_completed_tutorial IS
  'Flag setada pelo simulator interativo. Enquanto false, o frontend '
  'redireciona pra /simulator em vez da Pista.';


-- ────────────────────────────────────────────────────────────
-- 2. reviews: novas colunas de categorias + moderação
-- ────────────────────────────────────────────────────────────

ALTER TABLE reviews
  ADD COLUMN IF NOT EXISTS rating_educacao       smallint CHECK (rating_educacao       BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS rating_seguranca      smallint CHECK (rating_seguranca      BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS rating_fidelidade_foto smallint CHECK (rating_fidelidade_foto BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS rating_vibe           smallint CHECK (rating_vibe           BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS hashtags_positives    text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS hashtags_alerts       text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS status                text NOT NULL DEFAULT 'published'
    CHECK (status IN ('published', 'pending_moderation'));

COMMENT ON COLUMN reviews.rating_educacao IS 'Nota 1-5: educação e respeito durante o encontro.';
COMMENT ON COLUMN reviews.rating_seguranca IS 'Nota 1-5: sensação de segurança e conforto.';
COMMENT ON COLUMN reviews.rating_fidelidade_foto IS 'Nota 1-5: pessoa condiz com as fotos do perfil.';
COMMENT ON COLUMN reviews.rating_vibe IS 'Nota 1-5: química e energia geral do encontro.';
COMMENT ON COLUMN reviews.hashtags_positives IS 'Tags positivas selecionadas (#Respeitoso, #BomPapo, etc).';
COMMENT ON COLUMN reviews.hashtags_alerts IS 'Tags de alerta (#Atrasado, #DiferenteDasFotos). Ativam moderação.';
COMMENT ON COLUMN reviews.status IS 'published = visível. pending_moderation = retida para revisão (nota < 3 ou alertas).';


-- Backfill: reviews existentes que tinham is_red_flag = true
-- vão pra pending_moderation (proteção retroativa).
UPDATE reviews
  SET status = 'pending_moderation'
  WHERE is_red_flag = true
    AND status = 'published';


-- ────────────────────────────────────────────────────────────
-- 3. Trigger de auto-moderação
--    Reviews com qualquer rating < 3 OU com hashtags_alerts
--    não-vazio vão automaticamente pra pending_moderation.
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION fn_auto_moderate_review()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF (
    NEW.stars < 3
    OR NEW.rating_educacao < 3
    OR NEW.rating_seguranca < 3
    OR NEW.rating_fidelidade_foto < 3
    OR NEW.rating_vibe < 3
    OR array_length(NEW.hashtags_alerts, 1) > 0
  ) THEN
    NEW.status := 'pending_moderation';
    NEW.is_red_flag := true;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_moderate_review ON reviews;
CREATE TRIGGER trg_auto_moderate_review
  BEFORE INSERT OR UPDATE ON reviews
  FOR EACH ROW
  EXECUTE FUNCTION fn_auto_moderate_review();


-- ────────────────────────────────────────────────────────────
-- 4. Reescreve submit_review com novos campos
--    Mantém assinatura anterior funcionando (novos params optional)
-- ────────────────────────────────────────────────────────────

DROP FUNCTION IF EXISTS submit_review(uuid, smallint, text[]);
DROP FUNCTION IF EXISTS submit_review(uuid, smallint, text[], smallint, smallint, smallint, smallint, text[], text[]);

CREATE OR REPLACE FUNCTION submit_review(
  p_match_id             uuid,
  p_stars                smallint,
  p_tags                 text[]     DEFAULT '{}',
  p_rating_educacao      smallint   DEFAULT NULL,
  p_rating_seguranca     smallint   DEFAULT NULL,
  p_rating_fidelidade    smallint   DEFAULT NULL,
  p_rating_vibe          smallint   DEFAULT NULL,
  p_hashtags_positives   text[]     DEFAULT '{}',
  p_hashtags_alerts      text[]     DEFAULT '{}'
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
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  -- Validação de estrelas
  IF p_stars < 1 OR p_stars > 5 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_stars');
  END IF;

  -- Buscar match e validar participação
  SELECT user1_id, user2_id INTO v_match
  FROM matches
  WHERE id = p_match_id;

  IF v_match IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'match_not_found');
  END IF;

  IF v_user_id NOT IN (v_match.user1_id, v_match.user2_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_participant');
  END IF;

  v_reviewed_id := CASE
    WHEN v_user_id = v_match.user1_id THEN v_match.user2_id
    ELSE v_match.user1_id
  END;

  -- Gatilho: O Trato precisa ter sido aceito ou revogado (encontro aconteceu)
  IF NOT EXISTS (
    SELECT 1 FROM o_trato_logs
    WHERE match_id = p_match_id
      AND status IN ('accepted', 'revoked')
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'no_trato');
  END IF;

  -- Inserir review (constraint no_self_review previne duplicata)
  INSERT INTO reviews (
    reviewer_id, reviewed_id, match_id,
    stars, tags,
    rating_educacao, rating_seguranca, rating_fidelidade_foto, rating_vibe,
    hashtags_positives, hashtags_alerts
  ) VALUES (
    v_user_id, v_reviewed_id, p_match_id,
    p_stars, p_tags,
    p_rating_educacao, p_rating_seguranca, p_rating_fidelidade, p_rating_vibe,
    p_hashtags_positives, p_hashtags_alerts
  );
  -- status é setado automaticamente pelo trigger trg_auto_moderate_review

  -- Atualizar aura_score do reviewed (média ponderada simples)
  UPDATE users SET aura_score = COALESCE((
    SELECT ROUND(AVG(stars)::numeric, 1)
    FROM reviews
    WHERE reviewed_id = v_reviewed_id
      AND status = 'published'
  ), aura_score)
  WHERE id = v_reviewed_id;

  RETURN jsonb_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION submit_review(uuid, smallint, text[], smallint, smallint, smallint, smallint, text[], text[])
  TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 5. get_profile_reviews — feed público de reviews de um perfil
--    Só retorna reviews published (pending ficam ocultas).
-- ────────────────────────────────────────────────────────────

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
        AND r.status = 'published'
      ORDER BY r.created_at DESC
      LIMIT 50
    ) sub
  ), '[]'::jsonb);
END;
$$;

GRANT EXECUTE ON FUNCTION get_profile_reviews(uuid) TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 6. complete_tutorial — marca flag no perfil
--    Chamada pelo simulator ao finalizar o test drive.
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION complete_tutorial()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  UPDATE users
    SET has_completed_tutorial = true
    WHERE id = v_user_id;

  RETURN jsonb_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION complete_tutorial() TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 7. PostgREST: reload schema
-- ────────────────────────────────────────────────────────────

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 048_reviews_v2_and_simulator.sql
-- ============================================================
