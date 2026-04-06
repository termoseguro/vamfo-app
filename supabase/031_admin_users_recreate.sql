-- ============================================================
--  031_admin_users_recreate.sql
--  Reescrita definitiva de admin_get_users.
--  LIMIT/OFFSET dentro do subquery (antes da agregação).
-- ============================================================

DROP FUNCTION IF EXISTS admin_get_users(text, text, integer, integer);

CREATE FUNCTION admin_get_users(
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
    SELECT COALESCE(jsonb_agg(t.d), '[]'::jsonb)
    FROM (
      SELECT jsonb_build_object(
        'id',              u.id,
        'name',            u.name,
        'email',           u.email,
        'is_verified',     u.is_verified,
        'is_shadowbanned', u.is_shadowbanned,
        'is_admin',        u.is_admin,
        'created_at',      u.created_at,
        'coins', COALESCE((
          SELECT w.vamfo_coins_balance FROM wallet w
          WHERE w.user_id = u.id LIMIT 1
        ), 0),
        'plan', COALESCE((
          SELECT us.plan_id FROM user_subscriptions us
          WHERE us.user_id = u.id
            AND us.status IN ('active','grace_period')
            AND us.current_period_end > now()
          ORDER BY us.current_period_end DESC LIMIT 1
        ), 'free'),
        'plan_expires_at', (
          SELECT us.current_period_end FROM user_subscriptions us
          WHERE us.user_id = u.id
            AND us.status IN ('active','grace_period')
            AND us.current_period_end > now()
          ORDER BY us.current_period_end DESC LIMIT 1
        ),
        'open_reports', (
          SELECT count(*)::integer FROM user_reports r
          WHERE r.reported_id = u.id AND r.status = 'open'
        )
      ) AS d
      FROM users u
      WHERE
        u.is_ai_persona = false
        AND (p_search IS NULL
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
      LIMIT  p_limit   -- DENTRO do subquery: pagina os usuários
      OFFSET p_offset  -- antes de agregar
    ) t
  );
END;
$$;

GRANT EXECUTE ON FUNCTION admin_get_users(text, text, integer, integer) TO authenticated;

NOTIFY pgrst, 'reload schema';
