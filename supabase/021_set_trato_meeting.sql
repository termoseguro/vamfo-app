-- ============================================================
-- VAMFO — 021: Set Trato Meeting (Agendar Encontro)
-- ============================================================
-- Permite que qualquer participante defina / atualize os dados
-- do encontro (horário + GPS) APÓS o trato estar aceito.
-- Mantém o_trato_logs imutável usando tabela separada.
-- ============================================================

CREATE TABLE IF NOT EXISTS trato_meeting_schedule (
  trato_id       uuid        PRIMARY KEY REFERENCES o_trato_logs(id) ON DELETE CASCADE,
  scheduled_time timestamptz NOT NULL,
  lat_agreed     numeric(9,6) NOT NULL CHECK (lat_agreed BETWEEN -90 AND 90),
  lng_agreed     numeric(9,6) NOT NULL CHECK (lng_agreed BETWEEN -180 AND 180),
  set_by         uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  updated_at     timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE trato_meeting_schedule ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS meeting_schedule_select ON trato_meeting_schedule;
CREATE POLICY meeting_schedule_select ON trato_meeting_schedule
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM o_trato_logs t
      WHERE t.id = trato_meeting_schedule.trato_id
        AND auth.uid() IN (t.user_requesting, t.user_accepting)
    )
  );

-- INSERTs e UPDATEs apenas via RPC (SECURITY DEFINER)

-- ============================================================
-- RPC: set_trato_meeting
-- Qualquer participante pode definir/atualizar o horário e GPS
-- do encontro, desde que o trato esteja aceito.
-- ============================================================

CREATE OR REPLACE FUNCTION set_trato_meeting(
  p_trato_id       uuid,
  p_scheduled_time timestamptz,
  p_lat            numeric,
  p_lng            numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_trato   o_trato_logs%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'unauthenticated');
  END IF;

  SELECT * INTO v_trato FROM o_trato_logs WHERE id = p_trato_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'trato_not_found');
  END IF;

  IF v_user_id NOT IN (v_trato.user_requesting, v_trato.user_accepting) THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_a_participant');
  END IF;

  IF v_trato.status <> 'accepted' THEN
    RETURN jsonb_build_object('success', false, 'error', 'trato_must_be_accepted');
  END IF;

  IF p_scheduled_time < now() - interval '5 minutes' THEN
    RETURN jsonb_build_object('success', false, 'error', 'scheduled_time_in_past');
  END IF;

  IF p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_coordinates');
  END IF;

  INSERT INTO trato_meeting_schedule (trato_id, scheduled_time, lat_agreed, lng_agreed, set_by, updated_at)
    VALUES (p_trato_id, p_scheduled_time, p_lat, p_lng, v_user_id, now())
    ON CONFLICT (trato_id) DO UPDATE
      SET scheduled_time = EXCLUDED.scheduled_time,
          lat_agreed     = EXCLUDED.lat_agreed,
          lng_agreed     = EXCLUDED.lng_agreed,
          set_by         = EXCLUDED.set_by,
          updated_at     = now();

  RETURN jsonb_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION set_trato_meeting(uuid, timestamptz, numeric, numeric) TO authenticated;

-- ============================================================
-- Atualizar claim_trato_reward para ler de trato_meeting_schedule
-- ============================================================

CREATE OR REPLACE FUNCTION claim_trato_reward(
  p_trato_id    uuid,
  p_current_lat numeric,
  p_current_lng numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id      uuid    := auth.uid();
  v_trato        o_trato_logs%ROWTYPE;
  v_schedule     trato_meeting_schedule%ROWTYPE;
  v_other_id     uuid;
  v_user_a       uuid;
  v_user_b       uuid;
  v_reward       integer := 15;
  v_max_dist_m   numeric := 300;
  v_time_window  interval := interval '90 minutes';
  v_dist_self    numeric;
  v_dist_other   numeric;
  v_other_lat    numeric;
  v_other_lng    numeric;
  v_weekly_count integer;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'unauthenticated');
  END IF;

  -- Serialização por usuário (FIX F1 de 020)
  PERFORM 1 FROM wallet WHERE user_id = v_user_id FOR UPDATE;

  SELECT * INTO v_trato FROM o_trato_logs WHERE id = p_trato_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'trato_not_found');
  END IF;

  IF v_user_id NOT IN (v_trato.user_requesting, v_trato.user_accepting) THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_a_participant');
  END IF;

  IF v_trato.status <> 'accepted' THEN
    RETURN jsonb_build_object('success', false, 'error', 'trato_not_accepted');
  END IF;

  -- Ler horário/GPS da tabela de agendamento (imutabilidade de o_trato_logs mantida)
  SELECT * INTO v_schedule FROM trato_meeting_schedule WHERE trato_id = p_trato_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'meet_not_scheduled');
  END IF;

  v_other_id := CASE
    WHEN v_user_id = v_trato.user_requesting THEN v_trato.user_accepting
    ELSE v_trato.user_requesting
  END;
  v_user_a := LEAST(v_user_id, v_other_id);
  v_user_b := GREATEST(v_user_id, v_other_id);

  -- Trava A: ambos verificados
  IF EXISTS (SELECT 1 FROM users WHERE id IN (v_user_id, v_other_id) AND is_verified = false) THEN
    RETURN jsonb_build_object('success', false, 'error', 'both_users_must_be_verified');
  END IF;

  -- Trava B: par único permanente
  IF EXISTS (SELECT 1 FROM trato_meet_rewards WHERE user_a_id = v_user_a AND user_b_id = v_user_b) THEN
    RETURN jsonb_build_object('success', false, 'error', 'reward_already_claimed_for_this_pair');
  END IF;

  -- Trava C: rate limit semanal
  SELECT COUNT(*) INTO v_weekly_count FROM trato_meet_rewards
  WHERE (user_a_id = v_user_id OR user_b_id = v_user_id)
    AND claimed_at > now() - interval '7 days';
  IF v_weekly_count >= 2 THEN
    RETURN jsonb_build_object('success', false, 'error', 'weekly_reward_limit_exceeded');
  END IF;

  -- Janela de tempo
  IF now() NOT BETWEEN
       (v_schedule.scheduled_time - v_time_window)
       AND (v_schedule.scheduled_time + v_time_window)
  THEN
    RETURN jsonb_build_object(
      'success', false, 'error', 'outside_scheduled_time_window',
      'window_start', (v_schedule.scheduled_time - v_time_window),
      'window_end',   (v_schedule.scheduled_time + v_time_window)
    );
  END IF;

  -- GPS chamador
  v_dist_self := 6371000.0 * acos(LEAST(1.0,
    cos(radians(v_schedule.lat_agreed)) * cos(radians(p_current_lat)) *
    cos(radians(p_current_lng) - radians(v_schedule.lng_agreed)) +
    sin(radians(v_schedule.lat_agreed)) * sin(radians(p_current_lat))
  ));
  IF v_dist_self > v_max_dist_m THEN
    RETURN jsonb_build_object('success', false, 'error', 'caller_too_far_from_location',
      'distance_meters', v_dist_self::integer, 'max_meters', v_max_dist_m::integer);
  END IF;

  -- GPS outro usuário via live_checkins
  SELECT lat, lng INTO v_other_lat, v_other_lng FROM live_checkins
  WHERE user_id = v_other_id AND expires_at > now() ORDER BY created_at DESC LIMIT 1;
  IF v_other_lat IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'other_user_not_checked_in');
  END IF;

  v_dist_other := 6371000.0 * acos(LEAST(1.0,
    cos(radians(v_schedule.lat_agreed)) * cos(radians(v_other_lat)) *
    cos(radians(v_other_lng) - radians(v_schedule.lng_agreed)) +
    sin(radians(v_schedule.lat_agreed)) * sin(radians(v_other_lat))
  ));
  IF v_dist_other > v_max_dist_m THEN
    RETURN jsonb_build_object('success', false, 'error', 'other_user_too_far_from_location',
      'distance_meters', v_dist_other::integer, 'max_meters', v_max_dist_m::integer);
  END IF;

  -- INSERT sentinel
  BEGIN
    INSERT INTO trato_meet_rewards (trato_id, user_a_id, user_b_id)
    VALUES (p_trato_id, v_user_a, v_user_b);
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('success', false, 'error', 'reward_already_claimed_for_this_pair');
  END;

  -- Creditar
  PERFORM 1 FROM wallet WHERE user_id = v_other_id FOR UPDATE;
  UPDATE wallet SET vamfo_coins_balance = vamfo_coins_balance + v_reward
  WHERE user_id IN (v_user_id, v_other_id);
  INSERT INTO coin_transactions (user_id, amount, reason) VALUES
    (v_user_id,  v_reward, 'trato_reward'),
    (v_other_id, v_reward, 'trato_reward');

  RETURN jsonb_build_object('success', true, 'coins_awarded', v_reward,
    'message', 'Recompensa de encontro verificada e creditada!');
END;
$$;

GRANT EXECUTE ON FUNCTION claim_trato_reward(uuid, numeric, numeric) TO authenticated;
