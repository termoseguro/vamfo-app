-- ============================================================
--  030_admin_final_fix.sql
--  Correção definitiva do painel admin:
--
--  1. admin_get_users → RETURNS TABLE (PostgREST-nativo,
--     evita instabilidade de jsonb_agg) + filtro AI + sem
--     multiplicação por JOIN.
--  2. admin_get_dashboard_stats → filtra is_ai_persona = false.
-- ============================================================

-- ─────────────────────────────────────────────────────────────
-- 1. admin_get_dashboard_stats — exclui personas de IA
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_get_dashboard_stats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  RETURN jsonb_build_object(
    'total_users',             (SELECT count(*) FROM users WHERE is_ai_persona = false),
    'verified_users',          (SELECT count(*) FROM users WHERE is_ai_persona = false AND is_verified = true),
    'pending_verification',    (SELECT count(*) FROM verification_requests WHERE status = 'pending'),
    'shadowbanned',            (SELECT count(*) FROM users WHERE is_ai_persona = false AND is_shadowbanned = true),
    'open_reports',            (SELECT count(*) FROM user_reports WHERE status = 'open'),
    'pending_tag_contests',    (SELECT count(*) FROM tag_contests WHERE status = 'pending'),
    'new_users_today',         (SELECT count(*) FROM users WHERE is_ai_persona = false AND created_at >= current_date),
    'new_users_week',          (SELECT count(*) FROM users WHERE is_ai_persona = false AND created_at >= current_date - interval '7 days'),
    'total_coins_circulation', (SELECT COALESCE(sum(vamfo_coins_balance), 0) FROM wallet),
    'active_subscriptions',    (SELECT count(*) FROM user_subscriptions
                                WHERE status IN ('active','grace_period') AND current_period_end > now()),
    'super_plan_count',        (SELECT count(*) FROM user_subscriptions
                                WHERE plan_id = 'super' AND status IN ('active','grace_period') AND current_period_end > now()),
    'max_plan_count',          (SELECT count(*) FROM user_subscriptions
                                WHERE plan_id = 'max'   AND status IN ('active','grace_period') AND current_period_end > now())
  );
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 2. admin_get_users — RETURNS TABLE (PostgREST-nativo)
--    • Sem JOIN com wallet/subscriptions (evita multiplicação)
--    • Filtra is_ai_persona = false
--    • Correlated subqueries garantem 1 linha por usuário
-- ─────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS admin_get_users(text, text, integer, integer);

CREATE OR REPLACE FUNCTION admin_get_users(
  p_search text    DEFAULT NULL,
  p_filter text    DEFAULT 'all',
  p_limit  integer DEFAULT 30,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id              uuid,
  name            text,
  email           text,
  is_verified     boolean,
  is_shadowbanned boolean,
  is_admin        boolean,
  created_at      timestamptz,
  coins           integer,
  plan            text,
  plan_expires_at timestamptz,
  open_reports    integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  RETURN QUERY
    SELECT
      u.id,
      u.name,
      u.email,
      u.is_verified,
      u.is_shadowbanned,
      u.is_admin,
      u.created_at,
      COALESCE((
        SELECT w.vamfo_coins_balance FROM wallet w
        WHERE w.user_id = u.id LIMIT 1
      ), 0)::integer                                         AS coins,
      COALESCE((
        SELECT us.plan_id FROM user_subscriptions us
        WHERE us.user_id = u.id
          AND us.status IN ('active','grace_period')
          AND us.current_period_end > now()
        ORDER BY us.current_period_end DESC LIMIT 1
      ), 'free')::text                                       AS plan,
      (
        SELECT us.current_period_end FROM user_subscriptions us
        WHERE us.user_id = u.id
          AND us.status IN ('active','grace_period')
          AND us.current_period_end > now()
        ORDER BY us.current_period_end DESC LIMIT 1
      )                                                      AS plan_expires_at,
      (
        SELECT count(*)::integer FROM user_reports r
        WHERE r.reported_id = u.id AND r.status = 'open'
      )                                                      AS open_reports
    FROM users u
    WHERE
      u.is_ai_persona = false
      AND (
        p_search IS NULL
        OR u.name  ILIKE '%' || p_search || '%'
        OR u.email ILIKE '%' || p_search || '%'
      )
      AND (
        p_filter = 'all'
        OR (p_filter = 'verified'     AND u.is_verified     = true)
        OR (p_filter = 'unverified'   AND u.is_verified     = false)
        OR (p_filter = 'shadowbanned' AND u.is_shadowbanned = true)
        OR (p_filter = 'reported'     AND EXISTS (
             SELECT 1 FROM user_reports r2
             WHERE r2.reported_id = u.id AND r2.status = 'open'))
      )
    ORDER BY u.created_at DESC
    LIMIT  p_limit
    OFFSET p_offset;
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 3. Grants
-- ─────────────────────────────────────────────────────────────
GRANT EXECUTE ON FUNCTION admin_get_dashboard_stats()                TO authenticated;
GRANT EXECUTE ON FUNCTION admin_get_users(text,text,integer,integer) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- FIM — 030_admin_final_fix.sql
