-- ============================================================
--  062_fix_magnet_push_helper.sql
--  Fix da 060: o helper de push chama-se internal_dispatch_push
--  (037), não fn_send_push. Sem este fix, activate_magnet
--  quebraria com undefined_function ao disparar os avisos.
--  Aproveita e tranca internal_dispatch_push para clients
--  (mesma classe do lockdown 061).
--
--  SAFE TO RE-RUN.
-- ============================================================

-- Lockdown do helper real de push
DO $$
BEGIN
  REVOKE ALL ON FUNCTION internal_dispatch_push(uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION internal_dispatch_push(uuid, text, text, jsonb) TO service_role;
EXCEPTION WHEN undefined_function THEN
  RAISE NOTICE 'internal_dispatch_push ausente — pulei lockdown';
END;
$$;

-- activate_magnet v2 — usa o helper certo, com guarda extra
CREATE OR REPLACE FUNCTION activate_magnet()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid       uuid := auth.uid();
  v_verified  boolean;
  v_cost      integer := pricing_value('magnet_activate', 80);
  v_duration  integer := pricing_value('magnet_duration_min', 60);
  v_balance   integer;
  v_until     timestamptz;
  v_crosser   record;
  v_notified  integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  SELECT is_verified INTO v_verified FROM users WHERE id = v_uid;
  IF NOT COALESCE(v_verified, false) THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_verified');
  END IF;

  SELECT vamfo_coins_balance INTO v_balance
    FROM wallet WHERE user_id = v_uid FOR UPDATE;

  IF v_balance IS NULL OR v_balance < v_cost THEN
    RETURN jsonb_build_object(
      'success', false,
      'error',   'insufficient_coins',
      'balance', COALESCE(v_balance, 0),
      'required', v_cost
    );
  END IF;

  UPDATE wallet
    SET vamfo_coins_balance = vamfo_coins_balance - v_cost,
        updated_at = now()
    WHERE user_id = v_uid;

  INSERT INTO coin_transactions (user_id, amount, reason)
    VALUES (v_uid, -v_cost, 'magnet');

  UPDATE users
    SET magnet_until = GREATEST(COALESCE(magnet_until, now()), now())
                       + (v_duration || ' minutes')::interval
    WHERE id = v_uid
    RETURNING magnet_until INTO v_until;

  -- Push em lote (anônimo) p/ quem cruzou nas últimas 48h.
  -- Guarda dupla: internal_dispatch_push já engole erros, e o BEGIN
  -- aqui garante que NENHUMA falha de push desfaz a ativação paga.
  BEGIN
    FOR v_crosser IN
      WITH my_logs AS (
        SELECT lat, lng, logged_at
          FROM location_logs
         WHERE user_id = v_uid
           AND logged_at > now() - interval '48 hours'
      )
      SELECT DISTINCT ol.user_id AS other_id
        FROM my_logs ml
        JOIN location_logs ol
          ON ol.user_id <> v_uid
         AND ol.logged_at > now() - interval '48 hours'
         AND ABS(ol.lat - ml.lat) < 0.003
         AND ABS(ol.lng - ml.lng) < 0.004
         AND ABS(EXTRACT(EPOCH FROM ol.logged_at - ml.logged_at)) < 1800
        JOIN users u ON u.id = ol.user_id
       WHERE u.is_verified = true
         AND u.is_shadowbanned = false
         AND u.is_ai_persona = false
       LIMIT 50
    LOOP
      PERFORM internal_dispatch_push(
        v_crosser.other_id,
        '🧲 Tem Ímã ligado por perto',
        'Alguém que já cruzou seu caminho está no modo Ímã agora. Abre o Radar 👀',
        jsonb_build_object('screen', 'radar')
      );
      v_notified := v_notified + 1;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    NULL; -- pushes são best-effort; a ativação nunca reverte por causa deles
  END;

  RETURN jsonb_build_object(
    'success',      true,
    'magnet_until', v_until,
    'new_balance',  v_balance - v_cost,
    'notified',     v_notified
  );
END;
$$;

GRANT EXECUTE ON FUNCTION activate_magnet() TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 062_fix_magnet_push_helper.sql
-- ============================================================
