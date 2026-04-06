-- ============================================================
--  033_fix_email_from_auth.sql
--
--  CAUSA RAIZ: a tabela public.users nunca teve coluna "email".
--  O email fica em auth.users (schema do Supabase Auth).
--  Todas as versões anteriores de admin_get_users e
--  admin_get_user_detail referenciavam u.email — inexistente.
--
--  CORREÇÃO: subquery em auth.users nos dois lugares.
-- ============================================================

-- ─────────────────────────────────────────────────────────────
-- 1. admin_get_users
-- ─────────────────────────────────────────────────────────────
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
        'email',           (SELECT au.email FROM auth.users au WHERE au.id = u.id),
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
             OR u.name ILIKE '%' || p_search || '%'
             OR (SELECT au.email FROM auth.users au WHERE au.id = u.id) ILIKE '%' || p_search || '%')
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

GRANT EXECUTE ON FUNCTION admin_get_users(text, text, integer, integer) TO authenticated;

-- ─────────────────────────────────────────────────────────────
-- 2. admin_get_user_detail
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_get_user_detail(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  RETURN jsonb_build_object(
    'profile', (
      SELECT jsonb_build_object(
        'id',              u.id,
        'name',            u.name,
        'email',           (SELECT au.email FROM auth.users au WHERE au.id = u.id),
        'bio',             u.bio,
        'city',            u.city,
        'gender',          u.gender,
        'is_verified',     u.is_verified,
        'is_shadowbanned', u.is_shadowbanned,
        'is_admin',        u.is_admin,
        'aura_score',      u.aura_score,
        'created_at',      u.created_at
      ) FROM users u WHERE u.id = p_user_id
    ),

    'wallet', COALESCE(
      (SELECT jsonb_build_object('coins', COALESCE(w.vamfo_coins_balance, 0))
       FROM wallet w WHERE w.user_id = p_user_id),
      jsonb_build_object('coins', 0)
    ),

    'plan', (
      SELECT jsonb_build_object(
        'id',                pd.id,
        'label_pt',          pd.label_pt,
        'current_period_end', us.current_period_end
      )
      FROM plan_definitions pd
      LEFT JOIN user_subscriptions us
        ON  us.user_id            = p_user_id
        AND us.status             IN ('active','grace_period')
        AND us.current_period_end > now()
      WHERE pd.id = COALESCE(us.plan_id, 'free')
      ORDER BY us.current_period_end DESC NULLS LAST
      LIMIT 1
    ),

    'verification', (
      SELECT jsonb_build_object(
        'id',             vr.id,
        'status',         vr.status,
        'challenge_text', vr.challenge_text,
        'photo_path',     vr.photo_path,
        'created_at',     vr.created_at,
        'reviewed_at',    vr.reviewed_at
      )
      FROM verification_requests vr
      WHERE vr.user_id = p_user_id
      ORDER BY vr.created_at DESC LIMIT 1
    ),

    'reports_received', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id',            r.id,
        'reason',        r.reason,
        'detail',        r.detail,
        'status',        r.status,
        'created_at',    r.created_at,
        'reporter_name', u2.name
      ) ORDER BY r.created_at DESC), '[]')
      FROM user_reports r
      JOIN users u2 ON u2.id = r.reporter_id
      WHERE r.reported_id = p_user_id
    ),

    'recent_transactions', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'amount',     ct.amount,
        'reason',     ct.reason,
        'created_at', ct.created_at
      ) ORDER BY ct.created_at DESC), '[]')
      FROM (
        SELECT amount, reason, created_at
        FROM coin_transactions
        WHERE user_id = p_user_id
        ORDER BY created_at DESC
        LIMIT 15
      ) ct
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION admin_get_user_detail(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- FIM — 033_fix_email_from_auth.sql
