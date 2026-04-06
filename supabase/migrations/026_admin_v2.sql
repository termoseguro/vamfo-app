-- ============================================================
--  026_admin_v2.sql
--  Correções + novas RPCs de admin (Economia, IA, God Mode)
-- ============================================================

-- ─────────────────────────────────────────────────────────────
-- 1. Corrige admin_get_reports
--    • campos planos (reporter_id, reporter_name …)
--    • campo "details" em vez de "detail"
--    • suporte a p_status = 'all'
--    • inclui reported_open_reports
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_get_reports(
  p_status text    DEFAULT 'open',
  p_limit  integer DEFAULT 50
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
      'id',                     r.id,
      'created_at',             r.created_at,
      'reason',                 r.reason,
      'status',                 r.status,
      'details',                r.detail,
      'reporter_id',            u1.id,
      'reporter_name',          u1.name,
      'reported_id',            u2.id,
      'reported_name',          u2.name,
      'reported_is_shadowbanned', u2.is_shadowbanned,
      'reported_open_reports',  (
        SELECT count(*)::integer
        FROM user_reports sub
        WHERE sub.reported_id = u2.id AND sub.status = 'open'
      )
    ) ORDER BY r.created_at DESC), '[]')
    FROM user_reports r
    JOIN users u1 ON u1.id = r.reporter_id
    JOIN users u2 ON u2.id = r.reported_id
    WHERE (p_status = 'all' OR r.status = p_status)
    LIMIT p_limit
  );
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 2. Corrige admin_resolve_report
--    • 'dismissed' → status = 'dismissed'
--    • 'warned'    → status = 'resolved'  (sem shadowban)
--    • 'banned'    → status = 'resolved'  + shadowban
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_resolve_report(
  p_report_id uuid,
  p_action    text,    -- 'dismissed' | 'warned' | 'banned' | 'resolved'
  p_note      text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reported_id uuid;
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  SELECT reported_id INTO v_reported_id FROM user_reports WHERE id = p_report_id;

  UPDATE user_reports
    SET status      = CASE WHEN p_action = 'dismissed' THEN 'dismissed' ELSE 'resolved' END,
        resolved_by = auth.uid(),
        resolved_at = now()
    WHERE id = p_report_id;

  -- Se ação for banir, ativa shadowban no usuário denunciado
  IF p_action = 'banned' THEN
    UPDATE users SET is_shadowbanned = true WHERE id = v_reported_id;
    INSERT INTO admin_actions_log(admin_id, target_user, action, detail)
      VALUES(auth.uid(), v_reported_id, 'shadowban',
             jsonb_build_object('banned', true, 'reason', 'report_action', 'note', p_note));
  END IF;

  INSERT INTO admin_actions_log(admin_id, target_user, action, detail)
    VALUES(auth.uid(), v_reported_id, 'resolve_report',
           jsonb_build_object('report_id', p_report_id, 'action', p_action, 'note', p_note));
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 3. Corrige admin_get_pending_verifications
--    • adiciona user_email, profile_photo_path, selfie_path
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
      'id',                vr.id,
      'created_at',        vr.created_at,
      'status',            vr.status,
      'user_id',           vr.user_id,
      'user_name',         u.name,
      'user_email',        u.email,
      'selfie_path',       vr.photo_path,
      'profile_photo_path', pp.photo_path,
      'challenge_text',    vr.challenge_text,
      'reviewer_note',     NULL
    ) ORDER BY vr.created_at ASC), '[]')
    FROM verification_requests vr
    JOIN  users          u  ON u.id  = vr.user_id
    LEFT JOIN profile_photos pp
      ON pp.user_id  = vr.user_id
      AND pp.position = 1
    WHERE vr.status = 'pending'
    LIMIT p_limit
  );
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 4. admin_get_tag_contests  (RPC que faltava)
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_get_tag_contests(
  p_status text    DEFAULT 'open',
  p_limit  integer DEFAULT 50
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
      'id',         tc.id,
      'created_at', tc.created_at,
      'status',     tc.status,
      'user_id',    tc.user_id,
      'user_name',  u.name,
      'tag_label',  tc.tag_value,
      'reason',     tc.reason
    ) ORDER BY tc.created_at DESC), '[]')
    FROM tag_contests tc
    JOIN users u ON u.id = tc.user_id
    WHERE (
      (p_status = 'open'     AND tc.status = 'pending')
      OR (p_status = 'resolved' AND tc.status IN ('upheld', 'dismissed'))
      OR (p_status = 'all')
    )
    LIMIT p_limit
  );
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 5. admin_resolve_tag_contest  (RPC que faltava)
--    p_action = 'approved' → remove tag (upheld)
--    p_action = 'rejected' → mantém tag  (dismissed)
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_resolve_tag_contest(
  p_contest_id uuid,
  p_action     text   -- 'approved' | 'rejected'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_contest tag_contests%ROWTYPE;
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  SELECT * INTO v_contest FROM tag_contests WHERE id = p_contest_id;

  UPDATE tag_contests
    SET status      = CASE WHEN p_action = 'approved' THEN 'upheld' ELSE 'dismissed' END,
        reviewed_by = auth.uid(),
        reviewed_at = now()
    WHERE id = p_contest_id;

  -- Se aprovado, tenta remover a tag do usuário
  -- Ajuste o nome da tabela se for diferente no seu schema
  IF p_action = 'approved' THEN
    DELETE FROM user_tags
      WHERE user_id  = v_contest.user_id
        AND tag_value = v_contest.tag_value;
  END IF;

  INSERT INTO admin_actions_log(admin_id, target_user, action, detail)
    VALUES(auth.uid(), v_contest.user_id, 'resolve_tag_contest',
           jsonb_build_object(
             'contest_id', p_contest_id,
             'tag_value',  v_contest.tag_value,
             'action',     p_action
           ));
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 6. admin_get_economy_stats  (nova)
--    Faucets vs Sinks de coins por dia/semana
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_get_economy_stats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  RETURN jsonb_build_object(
    -- Hoje
    'coins_created_today',
      COALESCE((SELECT SUM(amount) FROM coin_transactions
                WHERE amount > 0 AND created_at >= current_date), 0),
    'coins_burned_today',
      COALESCE(ABS((SELECT COALESCE(SUM(amount),0) FROM coin_transactions
                    WHERE amount < 0 AND created_at >= current_date)), 0),
    'net_today',
      COALESCE((SELECT SUM(amount) FROM coin_transactions
                WHERE created_at >= current_date), 0),
    -- Semana
    'coins_created_week',
      COALESCE((SELECT SUM(amount) FROM coin_transactions
                WHERE amount > 0 AND created_at >= current_date - interval '7 days'), 0),
    'coins_burned_week',
      COALESCE(ABS((SELECT COALESCE(SUM(amount),0) FROM coin_transactions
                    WHERE amount < 0 AND created_at >= current_date - interval '7 days')), 0),
    -- Breakdown por motivo (hoje)
    'created_by_reason',
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object('reason', reason, 'total', total)
                         ORDER BY total DESC)
        FROM (
          SELECT reason, SUM(amount)::bigint AS total
          FROM coin_transactions
          WHERE amount > 0 AND created_at >= current_date
          GROUP BY reason
        ) t
      ), '[]'),
    'burned_by_reason',
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object('reason', reason, 'total', ABS(total))
                         ORDER BY total ASC)
        FROM (
          SELECT reason, SUM(amount)::bigint AS total
          FROM coin_transactions
          WHERE amount < 0 AND created_at >= current_date
          GROUP BY reason
        ) t
      ), '[]')
  );
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 7. admin_get_ai_stats  (nova)
--    Mensagens de IA + top consumidores
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_get_ai_stats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  RETURN jsonb_build_object(
    'messages_today',
      (SELECT count(*) FROM ai_messages
       WHERE role = 'user' AND created_at >= current_date),
    'ai_responses_today',
      (SELECT count(*) FROM ai_messages
       WHERE role = 'assistant' AND created_at >= current_date),
    'messages_week',
      (SELECT count(*) FROM ai_messages
       WHERE role = 'user' AND created_at >= current_date - interval '7 days'),
    'active_chats_today',
      (SELECT count(DISTINCT chat_id) FROM ai_messages
       WHERE created_at >= current_date),
    'top_consumers_24h',
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'user_id',       u.id,
          'user_name',     u.name,
          'message_count', t.cnt
        ) ORDER BY t.cnt DESC)
        FROM (
          SELECT ac.user_id, count(*)::integer AS cnt
          FROM ai_messages am
          JOIN ai_chats ac ON ac.id = am.chat_id
          WHERE am.role = 'user'
            AND am.created_at >= now() - interval '24 hours'
          GROUP BY ac.user_id
          ORDER BY cnt DESC
          LIMIT 10
        ) t
        JOIN users u ON u.id = t.user_id
      ), '[]')
  );
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 8. admin_reset_aura  (nova — God Mode)
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_reset_aura(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN RAISE EXCEPTION 'unauthorized'; END IF;

  UPDATE users
    SET aura_score   = 0,
        is_top_rated = false
    WHERE id = p_user_id;

  INSERT INTO admin_actions_log(admin_id, target_user, action, detail)
    VALUES(auth.uid(), p_user_id, 'reset_aura', '{}'::jsonb);
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- 9. Grants
-- ─────────────────────────────────────────────────────────────
GRANT EXECUTE ON FUNCTION admin_get_reports(text,integer)               TO authenticated;
GRANT EXECUTE ON FUNCTION admin_resolve_report(uuid,text,text)          TO authenticated;
GRANT EXECUTE ON FUNCTION admin_get_pending_verifications(integer)      TO authenticated;
GRANT EXECUTE ON FUNCTION admin_get_tag_contests(text,integer)          TO authenticated;
GRANT EXECUTE ON FUNCTION admin_resolve_tag_contest(uuid,text)          TO authenticated;
GRANT EXECUTE ON FUNCTION admin_get_economy_stats()                     TO authenticated;
GRANT EXECUTE ON FUNCTION admin_get_ai_stats()                          TO authenticated;
GRANT EXECUTE ON FUNCTION admin_reset_aura(uuid)                        TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 026_admin_v2.sql
-- Corrigidas: admin_get_reports, admin_resolve_report,
--             admin_get_pending_verifications
-- Adicionadas: admin_get_tag_contests, admin_resolve_tag_contest,
--              admin_get_economy_stats, admin_get_ai_stats,
--              admin_reset_aura
-- ============================================================
