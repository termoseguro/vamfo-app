-- ============================================================
--  035_trato_scheduling_v2.sql
--  Agendamento no momento da proposta + local por texto
--
--  Tabela real: o_trato_logs (não "tratos")
--  Campos user_requesting / user_accepting (não proposer_id / accepter_id)
--
--  Alterações:
--    1. o_trato_logs: proposed_time, proposed_location
--    2. trato_meeting_schedule: location_name, lat/lng nullable
--    3. propose_trato   — nova assinatura com campos opcionais
--    4. get_trato_status — retorna proposed_time, proposed_location
--    5. set_trato_meeting — aceita location_name, lat/lng opcionais
-- ============================================================

-- ── 1. Novos campos em o_trato_logs ──────────────────────────

ALTER TABLE o_trato_logs
  ADD COLUMN IF NOT EXISTS proposed_time     timestamptz,
  ADD COLUMN IF NOT EXISTS proposed_location text;

-- ── 2. trato_meeting_schedule: location_name + lat/lng nullable

ALTER TABLE trato_meeting_schedule
  ADD COLUMN IF NOT EXISTS location_name text;

-- lat/lng tornam-se opcionais (local por nome já basta para exibir)
ALTER TABLE trato_meeting_schedule
  ALTER COLUMN lat_agreed DROP NOT NULL,
  ALTER COLUMN lng_agreed DROP NOT NULL;

-- Remover CHECK constraints que bloqueiam NULL
-- (recriar como CHECK que permite NULL)
ALTER TABLE trato_meeting_schedule
  DROP CONSTRAINT IF EXISTS trato_meeting_schedule_lat_agreed_check,
  DROP CONSTRAINT IF EXISTS trato_meeting_schedule_lng_agreed_check;

ALTER TABLE trato_meeting_schedule
  ADD CONSTRAINT trato_meeting_schedule_lat_agreed_check
    CHECK (lat_agreed IS NULL OR lat_agreed BETWEEN -90  AND 90),
  ADD CONSTRAINT trato_meeting_schedule_lng_agreed_check
    CHECK (lng_agreed IS NULL OR lng_agreed BETWEEN -180 AND 180);

-- ── 3. propose_trato — nova assinatura com proposed_time/location

DROP FUNCTION IF EXISTS propose_trato(uuid);

CREATE OR REPLACE FUNCTION propose_trato(
  p_match_id          uuid,
  p_proposed_time     timestamptz DEFAULT NULL,
  p_proposed_location text        DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid  uuid := auth.uid();
  v_m    matches%ROWTYPE;
  v_other uuid;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'unauthenticated');
  END IF;

  SELECT * INTO v_m FROM matches
  WHERE id = p_match_id AND (user1_id = v_uid OR user2_id = v_uid);

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'match_not_found');
  END IF;

  v_other := CASE WHEN v_m.user1_id = v_uid THEN v_m.user2_id ELSE v_m.user1_id END;

  -- Trato ativo já existe
  IF EXISTS (
    SELECT 1 FROM o_trato_logs
    WHERE match_id = p_match_id AND status IN ('pending', 'accepted')
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'already_exists');
  END IF;

  INSERT INTO o_trato_logs (
    match_id, user_requesting, user_accepting,
    status, proposed_time, proposed_location
  )
  VALUES (
    p_match_id, v_uid, v_other,
    'pending', p_proposed_time, p_proposed_location
  );

  RETURN jsonb_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION propose_trato(uuid, timestamptz, text) TO authenticated;

-- ── 4. get_trato_status — inclui proposed_time e proposed_location

CREATE OR REPLACE FUNCTION get_trato_status(p_match_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  r     o_trato_logs%ROWTYPE;
BEGIN
  -- Garante que caller é participante
  IF NOT EXISTS (
    SELECT 1 FROM matches
    WHERE id = p_match_id AND v_uid IN (user1_id, user2_id)
  ) THEN
    RETURN jsonb_build_object('status', 'none');
  END IF;

  SELECT * INTO r FROM o_trato_logs
  WHERE match_id = p_match_id
  ORDER BY created_at DESC LIMIT 1;

  IF r.id IS NULL THEN
    RETURN jsonb_build_object('status', 'none');
  END IF;

  RETURN jsonb_build_object(
    'id',                r.id,
    'status',            r.status,
    'i_am_requesting',   (r.user_requesting = v_uid),
    'accepted_at',       r.accepted_at,
    'expires_at',        r.expires_at,
    'revoked_at',        r.revoked_at,
    'trato_version',     r.trato_version,
    'proposed_time',     r.proposed_time,
    'proposed_location', r.proposed_location
  );
END;
$$;

GRANT EXECUTE ON FUNCTION get_trato_status(uuid) TO authenticated;

-- ── 5. set_trato_meeting — location_name opcional, lat/lng opcionais

CREATE OR REPLACE FUNCTION set_trato_meeting(
  p_trato_id       uuid,
  p_scheduled_time timestamptz,
  p_lat            numeric DEFAULT NULL,
  p_lng            numeric DEFAULT NULL,
  p_location_name  text    DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_trato o_trato_logs%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'unauthenticated');
  END IF;

  SELECT * INTO v_trato FROM o_trato_logs WHERE id = p_trato_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'trato_not_found');
  END IF;

  IF v_uid NOT IN (v_trato.user_requesting, v_trato.user_accepting) THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_a_participant');
  END IF;

  IF v_trato.status <> 'accepted' THEN
    RETURN jsonb_build_object('success', false, 'error', 'trato_must_be_accepted');
  END IF;

  IF p_scheduled_time < now() - interval '5 minutes' THEN
    RETURN jsonb_build_object('success', false, 'error', 'scheduled_time_in_past');
  END IF;

  -- Coordenadas opcionais — validar apenas se fornecidas
  IF p_lat IS NOT NULL AND (p_lat < -90  OR p_lat > 90)  THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_coordinates');
  END IF;
  IF p_lng IS NOT NULL AND (p_lng < -180 OR p_lng > 180) THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_coordinates');
  END IF;

  -- Exige pelo menos nome do local ou GPS
  IF p_location_name IS NULL AND p_lat IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'location_required');
  END IF;

  INSERT INTO trato_meeting_schedule
    (trato_id, scheduled_time, lat_agreed, lng_agreed, location_name, set_by, updated_at)
  VALUES
    (p_trato_id, p_scheduled_time, p_lat, p_lng, p_location_name, v_uid, now())
  ON CONFLICT (trato_id) DO UPDATE SET
    scheduled_time = EXCLUDED.scheduled_time,
    lat_agreed     = EXCLUDED.lat_agreed,
    lng_agreed     = EXCLUDED.lng_agreed,
    location_name  = EXCLUDED.location_name,
    set_by         = EXCLUDED.set_by,
    updated_at     = now();

  RETURN jsonb_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION set_trato_meeting(uuid, timestamptz, numeric, numeric, text) TO authenticated;
