-- ============================================================
--  052_reputation_aggregation.sql
--  Reviews 3.0 — Agregação de Reputação + Reward de Aura
--
--  CONTEXTO:
--   A 048 evoluiu reviews com 4 categorias + hashtags pos/alert.
--   Agora precisamos AGREGAR isso de forma bonita pro perfil:
--     • Apple Activity Rings (4 categorias)
--     • Distribuição de notas (histogram 1-5)
--     • Top hashtags com ≥ 3 reviews concordando
--     • +10 Aura por review submetida (gamificação)
--
--  PRINCÍPIO LULU: nada exposto que tenha < 3 reviews concordando.
--   Evita exposição de outliers e protege contra cancelamento por
--   uma única review desfavorável.
--
--  SAFE TO RE-RUN.
-- ============================================================


-- ────────────────────────────────────────────────────────────
-- 1. get_profile_reputation — agregação pro Card de Reputação
--    Só inclui reviews 'published' (não pending_moderation).
-- ────────────────────────────────────────────────────────────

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
  -- Total e médias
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
    AND status = 'published';

  -- Distribuição de notas (histogram 1-5)
  SELECT COALESCE(jsonb_object_agg(stars::text, cnt), '{}'::jsonb)
  INTO v_distribution
  FROM (
    SELECT stars, COUNT(*) AS cnt
    FROM reviews
    WHERE reviewed_id = p_user_id
      AND status = 'published'
    GROUP BY stars
  ) sub;

  -- Top hashtags positivas com ≥ 3 reviews
  -- (LULU principle: protege contra exposição de outliers)
  SELECT COALESCE(jsonb_agg(jsonb_build_object('tag', tag, 'count', cnt)
                            ORDER BY cnt DESC), '[]'::jsonb)
  INTO v_top_positives
  FROM (
    SELECT unnest(hashtags_positives) AS tag, COUNT(*) AS cnt
    FROM reviews
    WHERE reviewed_id = p_user_id
      AND status = 'published'
    GROUP BY tag
    HAVING COUNT(*) >= 3
    ORDER BY COUNT(*) DESC
    LIMIT 8
  ) sub;

  -- Top hashtags de alerta com ≥ 3 reviews (mesma proteção)
  SELECT COALESCE(jsonb_agg(jsonb_build_object('tag', tag, 'count', cnt)
                            ORDER BY cnt DESC), '[]'::jsonb)
  INTO v_top_alerts
  FROM (
    SELECT unnest(hashtags_alerts) AS tag, COUNT(*) AS cnt
    FROM reviews
    WHERE reviewed_id = p_user_id
      AND status = 'published'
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


-- ────────────────────────────────────────────────────────────
-- 2. Reward de Aura por review submetida
--    Trigger AFTER INSERT em reviews: +10 Aura pro reviewer.
--    Limitado a 1× por match (impedido pela UNIQUE constraint
--    existente) — então o user não pode farmar.
-- ────────────────────────────────────────────────────────────

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS aura_bonus integer NOT NULL DEFAULT 0;

COMMENT ON COLUMN users.aura_bonus IS
  'Bônus de Aura ganho por contribuições à comunidade (reviews submetidas, etc).';

CREATE OR REPLACE FUNCTION fn_reward_review_submission()
RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE users
    SET aura_bonus = aura_bonus + 10
    WHERE id = NEW.reviewer_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reward_review_submission ON reviews;
CREATE TRIGGER trg_reward_review_submission
  AFTER INSERT ON reviews
  FOR EACH ROW
  EXECUTE FUNCTION fn_reward_review_submission();


-- ────────────────────────────────────────────────────────────
-- 3. PostgREST: reload schema
-- ────────────────────────────────────────────────────────────

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 052_reputation_aggregation.sql
-- ============================================================
