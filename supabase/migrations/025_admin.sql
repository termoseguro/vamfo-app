-- ============================================================
--  025_admin.sql
--  Painel administrativo: is_admin, reports, RPCs protegidas
-- ============================================================

-- ─────────────────────────────────────────────────────────────
-- 1. is_admin na tabela users
-- ─────────────────────────────────────────────────────────────
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false;

-- ─────────────────────────────────────────────────────────────
-- 2. Log de ações administrativas (auditoria imutável)
-- ─────────────────────────────────────────────────────────────
CREATE TABLE admin_actions_log (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id    uuid        NOT NULL REFERENCES users(id),
  target_user uuid        REFERENCES users(id),
  action      text        NOT NULL,
  detail      jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE admin_actions_log ENABLE ROW LEVEL SECURITY;
-- Sem política pública — acessível somente via RPCs SECURITY DEFINER

-- ─────────────────────────────────────────────────────────────
-- 3. Reports de usuários
-- ─────────────────────────────────────────────────────────────
CREATE TABLE user_reports (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id  uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reported_id  uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason       text        NOT NULL
                 CHECK (reason IN (
                   'fake_profile','harassment','underage',
                   'inappropriate_photos','scam','other'
                 )),
  detail       text,
  status       text        NOT NULL DEFAULT 'open'
                 CHECK (status IN ('open','reviewed','resolved','dismissed')),
  resolved_by  uuid        REFERENCES users(id),
  resolved_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE(reporter_id, reported_id)
);

ALTER TABLE user_reports ENABLE ROW LEVEL SECURITY;

CREATE POLICY "can_report"
  ON user_reports FOR INSERT WITH CHECK (reporter_id = auth.uid());

CREATE POLICY "see_own_reports"
  ON user_reports FOR SELECT USING (reporter_id = auth.uid());

-- ─────────────────────────────────────────────────────────────
-- 4. Contestações de tag (appeal — admin decide)
-- ─────────────────────────────────────────────────────────────
CREATE TABLE tag_contests (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tag_value   text        NOT NULL,
  reason      text        NOT NULL,
  status      text        NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','upheld','dismissed')),
  admin_note  text,
  reviewed_by uuid        REFERENCES users(id),
  reviewed_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE tag_contests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own_contests" ON tag_contests FOR ALL USING (user_id = auth.uid());

-- ─────────────────────────────────────────────────────────────
-- 5. Helper interno: is_admin_user()
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION is_admin_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT is_admin FROM users WHERE id = auth.uid()),
    false
  );
$$;

GRANT EXECUTE ON FUNCTION is_admin_user() TO authenticated;

-- ─────────────────────────────────────────────────────────────
-- 6. admin_get_dashboard_stats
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
    'total_users',             (SELECT count(*)  FROM users),
    'verified_users',          (SELECT count(*)  FROM users WHERE is_verified = true),
    'pending_verification',    (SELECT count(*)  FROM verification_requests WHERE status = 'pending'),
    'shadowbanned',            (SELECT count(*)  FROM users WHERE is_shadowbanned = true),
    'open_reports',            (SELECT count(*)  FROM user_reports WHERE status = 'open'),
    'pending_tag_contests',    (SELECT count(*)  FROM tag_contests WHERE status = 'pending'),
    'new_users_today',         (SELECT count(*)  FROM users WHERE created_at >= current_date),
    'new_users_week',          (SELECT count(*)  FROM users WHERE created_at >= current_date - interval '7 days'),
    'total_coins_circulation', (SELECT COALESCE(sum(vamfo_coins_balance), 0) FROM wallet),
    'active_subscriptions',    (SELECT count(*)  FROM user_subscriptions
                                WHERE  status IN ('active','grace_period')
                                AND    current_period_end > now()),
    'super_plan_count',        (SELECT count(*)  FROM user_subscriptions
                                WHERE  plan_id = 'super'
                                AND    status IN ('active','grace_period')
                                AND    current_period_end > now()),
    'max_plan_count',          (SELECT count(*)  FROM user_subscriptions
                                WHERE  plan_id = 'max'
                                AND    status IN ('active','grace_period')
                                AND    current_period_end > now())
  );
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 7. admin_get_users — lista paginada com filtro
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_get_users(
  p_search text    DEFAULT NULL,
  p_filter text    DEFAULT 'all',   -- 'all' | 'verified' | 'unverified' | 'shadowbanned' | 'reported'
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
        COALESCE(w.vamfo_coins_balance, 0)        AS coins,
        COALESCE(us.plan_id, 'free')               AS plan,
        us.current_period_end                      AS plan_expires_at,
        (SELECT count(*) FROM user_reports r
         WHERE r.reported_id = u.id
         AND   r.status = 'open')::integer         AS open_reports
      FROM users u
      LEFT JOIN wallet w
        ON w.user_id = u.id
      LEFT JOIN user_subscriptions us
        ON  us.user_id = u.id
        AND us.status  IN ('active','grace_period')
        AND us.current_period_end > now()
      WHERE
        (p_search IS NULL
          OR u.name  ILIKE '%' || p_search || '%'
          OR u.email ILIKE '%' || p_search || '%')
        AND (
          p_filter = 'all'
          OR (p_filter = 'verified'     AND u.is_verified    = true)
          OR (p_filter = 'unverified'   AND u.is_verified    = false)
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

-- ─────────────────────────────────────────────────────────────
-- 8. admin_get_user_detail — perfil completo para o admin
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
        'id', u.id, 'name', u.name, 'email', u.email, 'bio', u.bio,
        'birthday', u.birthday, 'city', u.city, 'gender', u.gender,
        'is_verified', u.is_verified, 'is_shadowbanned', u.is_shadowbanned,
        'is_admin', u.is_admin, 'aura_score', u.aura_score,
        'created_at', u.created_at
      ) FROM users u WHERE u.id = p_user_id
    ),
    'wallet', (
      SELECT jsonb_build_object('coins', COALESCE(w.vamfo_coins_balance, 0))
      FROM wallet w WHERE w.user_id = p_user_id
    ),
    'plan', get_user_plan(p_user_id),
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
      FROM coin_transactions ct
      WHERE ct.user_id = p_user_id
      LIMIT 15
    )
  );
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 9. admin_set_verification
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_set_verification(
  p_user_id uuid,
  p_verified boolean,
  p_reason   text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  UPDATE users SET is_verified = p_verified WHERE id = p_user_id;

  UPDATE verification_requests
    SET status      = CASE WHEN p_verified THEN 'approved' ELSE 'rejected' END,
        reviewed_at = now()
    WHERE user_id = p_user_id AND status = 'pending';

  INSERT INTO admin_actions_log(admin_id, target_user, action, detail)
    VALUES(auth.uid(), p_user_id, 'set_verification',
           jsonb_build_object('verified', p_verified, 'reason', p_reason));
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 10. admin_shadowban_user
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_shadowban_user(
  p_user_id uuid,
  p_banned  boolean,
  p_reason  text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  UPDATE users SET is_shadowbanned = p_banned WHERE id = p_user_id;

  INSERT INTO admin_actions_log(admin_id, target_user, action, detail)
    VALUES(auth.uid(), p_user_id, 'shadowban',
           jsonb_build_object('banned', p_banned, 'reason', p_reason));
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 11. admin_grant_coins
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_grant_coins(
  p_user_id uuid,
  p_amount  integer,
  p_reason  text DEFAULT 'admin_grant'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  UPDATE wallet
    SET vamfo_coins_balance = GREATEST(0, vamfo_coins_balance + p_amount),
        updated_at          = now()
    WHERE user_id = p_user_id;

  INSERT INTO coin_transactions(user_id, amount, reason)
    VALUES(p_user_id, p_amount, 'admin_grant');

  INSERT INTO admin_actions_log(admin_id, target_user, action, detail)
    VALUES(auth.uid(), p_user_id, 'grant_coins',
           jsonb_build_object('amount', p_amount, 'reason', p_reason));
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 12. admin_set_plan
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_set_plan(
  p_user_id uuid,
  p_plan_id text,
  p_days    integer DEFAULT 30
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expires timestamptz := now() + (p_days || ' days')::interval;
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  -- Cancela assinatura ativa existente
  UPDATE user_subscriptions
    SET status     = 'cancelled',
        updated_at = now()
    WHERE user_id = p_user_id
      AND status  IN ('active','grace_period');

  -- Insere nova (se não for downgrade para free)
  IF p_plan_id <> 'free' THEN
    INSERT INTO user_subscriptions(user_id, plan_id, status, current_period_end, store)
      VALUES(p_user_id, p_plan_id, 'active', v_expires, 'admin');
  END IF;

  INSERT INTO admin_actions_log(admin_id, target_user, action, detail)
    VALUES(auth.uid(), p_user_id, 'set_plan',
           jsonb_build_object('plan', p_plan_id, 'days', p_days, 'expires_at', v_expires));
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 13. admin_get_pending_verifications
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_get_pending_verifications(p_limit integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  RETURN (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id',             vr.id,
      'user_id',        vr.user_id,
      'user_name',      u.name,
      'photo_path',     vr.photo_path,
      'challenge_text', vr.challenge_text,
      'status',         vr.status,
      'created_at',     vr.created_at
    ) ORDER BY vr.created_at ASC), '[]')
    FROM verification_requests vr
    JOIN users u ON u.id = vr.user_id
    WHERE vr.status = 'pending'
    LIMIT p_limit
  );
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 14. admin_get_reports
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_get_reports(
  p_status text    DEFAULT 'open',
  p_limit  integer DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  RETURN (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id',         r.id,
      'reason',     r.reason,
      'detail',     r.detail,
      'status',     r.status,
      'created_at', r.created_at,
      'reporter',   jsonb_build_object('id', u1.id, 'name', u1.name),
      'reported',   jsonb_build_object(
        'id', u2.id, 'name', u2.name,
        'is_verified', u2.is_verified,
        'is_shadowbanned', u2.is_shadowbanned
      )
    ) ORDER BY r.created_at DESC), '[]')
    FROM user_reports r
    JOIN users u1 ON u1.id = r.reporter_id
    JOIN users u2 ON u2.id = r.reported_id
    WHERE r.status = p_status
    LIMIT p_limit
  );
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 15. admin_resolve_report
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_resolve_report(
  p_report_id uuid,
  p_action    text,    -- 'resolved' | 'dismissed'
  p_note      text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  UPDATE user_reports
    SET status      = p_action,
        resolved_by = auth.uid(),
        resolved_at = now()
    WHERE id = p_report_id;

  INSERT INTO admin_actions_log(admin_id, action, detail)
    VALUES(auth.uid(), 'resolve_report',
           jsonb_build_object('report_id', p_report_id, 'action', p_action, 'note', p_note));
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 16. submit_user_report — qualquer usuário pode reportar
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION submit_user_report(
  p_reported_id uuid,
  p_reason      text,
  p_detail      text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'unauthenticated'; END IF;
  IF auth.uid() = p_reported_id THEN RAISE EXCEPTION 'cannot_self_report'; END IF;

  INSERT INTO user_reports(reporter_id, reported_id, reason, detail)
    VALUES(auth.uid(), p_reported_id, p_reason, p_detail)
    ON CONFLICT (reporter_id, reported_id) DO NOTHING;
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 17. Grants
-- ─────────────────────────────────────────────────────────────
GRANT EXECUTE ON FUNCTION admin_get_dashboard_stats()                       TO authenticated;
GRANT EXECUTE ON FUNCTION admin_get_users(text,text,integer,integer)        TO authenticated;
GRANT EXECUTE ON FUNCTION admin_get_user_detail(uuid)                       TO authenticated;
GRANT EXECUTE ON FUNCTION admin_set_verification(uuid,boolean,text)         TO authenticated;
GRANT EXECUTE ON FUNCTION admin_shadowban_user(uuid,boolean,text)           TO authenticated;
GRANT EXECUTE ON FUNCTION admin_grant_coins(uuid,integer,text)              TO authenticated;
GRANT EXECUTE ON FUNCTION admin_set_plan(uuid,text,integer)                 TO authenticated;
GRANT EXECUTE ON FUNCTION admin_get_pending_verifications(integer)          TO authenticated;
GRANT EXECUTE ON FUNCTION admin_get_reports(text,integer)                   TO authenticated;
GRANT EXECUTE ON FUNCTION admin_resolve_report(uuid,text,text)              TO authenticated;
GRANT EXECUTE ON FUNCTION submit_user_report(uuid,text,text)                TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 025_admin.sql
-- Novas tabelas: admin_actions_log, user_reports, tag_contests
-- Nova coluna:   users.is_admin
-- RPCs admin:    11 funções, todas verificam is_admin_user()
-- ============================================================
