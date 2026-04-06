-- ============================================================
-- VAMFO — AURA 2.0: Decaimento Térmico + Zona VIP
-- ============================================================
-- Pré-requisito: extensão pg_cron ativa no Dashboard Supabase
--   Dashboard → Database → Extensions → pg_cron → Enable
-- ============================================================

-- ============================================================
-- 1. NOVOS CAMPOS EM USERS
-- ============================================================

ALTER TABLE users
  -- Data da última avaliação recebida (alimenta o decaimento)
  ADD COLUMN IF NOT EXISTS last_review_date  timestamptz,
  -- Quando o decaimento foi aplicado pela última vez (evita dupla-subtração)
  ADD COLUMN IF NOT EXISTS last_decay_at     timestamptz;

-- Backfill: preencher last_review_date com a data da review mais recente de cada user
UPDATE users u
SET last_review_date = (
  SELECT MAX(created_at)
  FROM reviews r
  WHERE r.reviewed_id = u.id
)
WHERE EXISTS (SELECT 1 FROM reviews r WHERE r.reviewed_id = u.id);

-- ============================================================
-- 2. TRIGGER: manter last_review_date atualizado
-- ============================================================
-- A função fn_update_aura_score já existe e recalcula aura_score após INSERT
-- em reviews. Substituímos para também atualizar last_review_date.

CREATE OR REPLACE FUNCTION fn_update_aura_score()
RETURNS trigger AS $$
DECLARE
  new_avg numeric(3,2);
BEGIN
  SELECT COALESCE(ROUND(AVG(stars)::numeric, 2), 0)
    INTO new_avg
    FROM reviews
    WHERE reviewed_id = NEW.reviewed_id;

  UPDATE users
    SET aura_score       = new_avg,
        is_top_rated     = (new_avg >= 4.5),
        last_review_date = now()   -- ← novo: reseta o timer de decaimento
    WHERE id = NEW.reviewed_id;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- O trigger trg_update_aura já existe (criado em 001_schema.sql), não precisa recriar.

-- ============================================================
-- 3. RPC: calculate_dynamic_aura (decaimento térmico)
-- ============================================================
-- Regras:
--   • Período de graça: 60 dias sem novas reviews → sem penalidade
--   • Decaimento: −0.05 por mês de inatividade além dos 60 dias
--   • Floor: 1.00 (usuários com reviews nunca ficam abaixo de 1.0)
--   • Idempotência: aplica no máximo 1× a cada 30 dias via last_decay_at
--   • Quando o usuário recebe nova review, o trigger reseta aura_score
--     para a média real e last_review_date para now() — o decaimento
--     é automaticamente "curado" na próxima revisão.
-- ============================================================

CREATE OR REPLACE FUNCTION calculate_dynamic_aura()
RETURNS TABLE (
  affected_user_id  uuid,
  old_score         numeric,
  new_score         numeric,
  days_inactive     integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row           RECORD;
  v_days_inactive integer;
  v_new_score     numeric(3,2);
  v_floor         CONSTANT numeric(3,2) := 1.00;
BEGIN
  FOR v_row IN
    SELECT
      u.id,
      u.aura_score,
      u.last_review_date,
      u.last_decay_at,
      u.created_at
    FROM users u
    WHERE
      -- Só usuários que têm aura > floor (sem pena em quem já está no chão)
      u.aura_score > 1.00
      -- Passou o período de graça (60 dias sem review)
      AND COALESCE(u.last_review_date, u.created_at) < now() - INTERVAL '60 days'
      -- Idempotência: só aplica se nunca decaiu OU se já passaram 30 dias desde o último
      AND (
        u.last_decay_at IS NULL
        OR u.last_decay_at < now() - INTERVAL '30 days'
      )
  LOOP
    -- Dias desde a última review (ou desde o cadastro, se nunca teve)
    v_days_inactive := EXTRACT(
      DAY FROM (now() - COALESCE(v_row.last_review_date, v_row.created_at))
    )::integer;

    -- Decaimento: 0.05 por mês de inatividade além da graça de 60 dias
    -- Subtração única por chamada (cron mensal); bounded pelo floor
    v_new_score := GREATEST(
      v_floor,
      ROUND(v_row.aura_score - 0.05, 2)
    );

    UPDATE users
      SET aura_score   = v_new_score,
          is_top_rated = (v_new_score >= 4.5),
          last_decay_at = now()
      WHERE id = v_row.id;

    -- Retorna linha para log / auditoria
    affected_user_id := v_row.id;
    old_score        := v_row.aura_score;
    new_score        := v_new_score;
    days_inactive    := v_days_inactive;
    RETURN NEXT;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION calculate_dynamic_aura() TO authenticated;

-- ============================================================
-- 4. CRON: agendar decaimento mensal (dia 1, 03:00 UTC)
-- ============================================================
-- OPÇÃO A (recomendada): ativar pg_cron e rodar o bloco abaixo
--   Dashboard → Database → Extensions → pg_cron → Enable
--   Depois execute manualmente:
--     SELECT cron.schedule('vamfo-aura-decay', '0 3 1 * *',
--       $cmd$ SELECT calculate_dynamic_aura(); $cmd$);
--
-- OPÇÃO B (sem pg_cron): criar uma Supabase Edge Function
--   com `schedule: "0 3 1 * *"` que chame:
--     supabase.rpc('calculate_dynamic_aura')
--
-- O bloco abaixo agenda automaticamente SE pg_cron já estiver ativo,
-- e é ignorado silenciosamente se não estiver.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_extension WHERE extname = 'pg_cron'
  ) THEN
    PERFORM cron.schedule(
      'vamfo-aura-decay',
      '0 3 1 * *',
      'SELECT calculate_dynamic_aura()'
    );
  END IF;
EXCEPTION WHEN OTHERS THEN
  -- pg_cron não disponível — agende via Edge Function (ver OPÇÃO B acima)
  NULL;
END;
$$;

-- ============================================================
-- 5. RPC: check_vip_access — gatekeeping da Zona VIP
-- ============================================================
-- Retorna se o usuário atual tem acesso (aura >= 4.5)
-- e quantos pontos faltam, para a UI mostrar progresso.

CREATE OR REPLACE FUNCTION check_vip_access()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id   uuid    := auth.uid();
  v_score     numeric(3,2);
  v_reviews   integer;
  v_threshold CONSTANT numeric(3,2) := 4.50;
BEGIN
  SELECT aura_score,
         (SELECT COUNT(*) FROM reviews WHERE reviewed_id = v_user_id)
    INTO v_score, v_reviews
    FROM users
    WHERE id = v_user_id;

  IF v_score IS NULL THEN
    RETURN jsonb_build_object('access', false, 'error', 'user_not_found');
  END IF;

  RETURN jsonb_build_object(
    'access',          v_score >= v_threshold,
    'aura_score',      v_score,
    'threshold',       v_threshold,
    'points_missing',  GREATEST(0, v_threshold - v_score),
    'reviews_received', v_reviews
  );
END;
$$;

GRANT EXECUTE ON FUNCTION check_vip_access() TO authenticated;

-- ============================================================
-- 6. ÍNDICE: acelera a query de decaimento
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_users_decay_candidates
  ON users (last_review_date, last_decay_at, aura_score)
  WHERE aura_score > 1.00;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — AURA 2.0
-- ============================================================
