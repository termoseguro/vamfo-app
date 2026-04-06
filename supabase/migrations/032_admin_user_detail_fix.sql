-- ============================================================
--  032_admin_user_detail_fix.sql
--  Correções no admin_get_user_detail:
--  1. wallet nunca retorna null (usuário sem carteira não crasha)
--  2. plan inclui current_period_end para exibição de validade
-- ============================================================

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
        'id', u.id, 'name', u.name, 'email', u.email, 'bio', u.bio,
        'city', u.city, 'gender', u.gender,
        'is_verified', u.is_verified, 'is_shadowbanned', u.is_shadowbanned,
        'is_admin', u.is_admin, 'aura_score', u.aura_score,
        'created_at', u.created_at
      ) FROM users u WHERE u.id = p_user_id
    ),

    -- Wallet: nunca null — usuário sem carteira retorna { coins: 0 }
    'wallet', COALESCE(
      (SELECT jsonb_build_object('coins', COALESCE(w.vamfo_coins_balance, 0))
       FROM wallet w WHERE w.user_id = p_user_id),
      jsonb_build_object('coins', 0)
    ),

    -- Plan: combina plan_definitions + current_period_end da assinatura ativa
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
        'id', vr.id, 'status', vr.status,
        'challenge_text', vr.challenge_text,
        'photo_path', vr.photo_path,
        'created_at', vr.created_at,
        'reviewed_at', vr.reviewed_at
      )
      FROM verification_requests vr
      WHERE vr.user_id = p_user_id
      ORDER BY vr.created_at DESC LIMIT 1
    ),

    'reports_received', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', r.id, 'reason', r.reason, 'detail', r.detail,
        'status', r.status, 'created_at', r.created_at,
        'reporter_name', u2.name
      ) ORDER BY r.created_at DESC), '[]')
      FROM user_reports r
      JOIN users u2 ON u2.id = r.reporter_id
      WHERE r.reported_id = p_user_id
    ),

    'recent_transactions', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'amount', ct.amount, 'reason', ct.reason, 'created_at', ct.created_at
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

-- FIM — 032_admin_user_detail_fix.sql
