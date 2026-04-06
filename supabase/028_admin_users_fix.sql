-- ============================================================
--  028_admin_users_fix.sql
--  Corrige admin_get_users: LEFT JOINs com wallet e
--  user_subscriptions duplicavam linhas quando o usuário
--  tinha mais de uma entrada nessas tabelas.
--  Fix: substituir JOINs por subqueries correlacionadas.
-- ============================================================

CREATE OR REPLACE FUNCTION admin_get_users(
  p_search text    DEFAULT NULL,
  p_filter text    DEFAULT 'all',
  p_limit  integer DEFAULT 30,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  RETURN (
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]')
    FROM (
      SELECT
        u.id,
        u.name,
        u.email,
        u.is_verified,
        u.is_shadowbanned,
        u.is_admin,
        u.created_at,
        -- Subquery evita duplicação por múltiplas linhas em wallet
        COALESCE((
          SELECT vamfo_coins_balance FROM wallet
          WHERE user_id = u.id
          LIMIT 1
        ), 0)                                                  AS coins,
        -- Subquery pega apenas a assinatura ativa mais recente
        COALESCE((
          SELECT plan_id FROM user_subscriptions
          WHERE user_id = u.id
            AND status IN ('active', 'grace_period')
            AND current_period_end > now()
          ORDER BY current_period_end DESC
          LIMIT 1
        ), 'free')                                             AS plan,
        (
          SELECT current_period_end FROM user_subscriptions
          WHERE user_id = u.id
            AND status IN ('active', 'grace_period')
            AND current_period_end > now()
          ORDER BY current_period_end DESC
          LIMIT 1
        )                                                      AS plan_expires_at,
        (
          SELECT count(*)::integer FROM user_reports r
          WHERE r.reported_id = u.id AND r.status = 'open'
        )                                                      AS open_reports
      FROM users u
      WHERE
        (p_search IS NULL
          OR u.name  ILIKE '%' || p_search || '%'
          OR u.email ILIKE '%' || p_search || '%')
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
      OFFSET p_offset
    ) t
  );
END;
$$;

GRANT EXECUTE ON FUNCTION admin_get_users(text,text,integer,integer) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- FIM — 028_admin_users_fix.sql
