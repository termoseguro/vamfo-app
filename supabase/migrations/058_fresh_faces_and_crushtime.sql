-- ============================================================
--  058_fresh_faces_and_crushtime.sql
--  Fase 3 — Retenção e cold start (pesquisa Grindr/Happn jul-2026)
--
--  ENTREGAS:
--   1. get_discovery_profiles v4:
--      • Fresh Faces (Grindr): perfis novos (<72h) ganham destaque
--        automático — resolve o cold start do recém-chegado;
--        foto nova (<24h) também pontua.
--      • Desempate por profile_completion — perfil completo aparece
--        mais (fecha o ciclo da gamificação do Funil v2).
--   2. CrushTime (Happn): minigame diário — 4 perfis, 1 te curtiu,
--      adivinhe quem. Acertou = match instantâneo. Errou = volta
--      amanhã (e o paywall lembra que Super vê a lista inteira).
--      ANTI-CHEAT: o client nunca recebe quem é o liker; o palpite
--      é validado 100% no servidor.
--
--  SAFE TO RE-RUN.
-- ============================================================


-- ────────────────────────────────────────────────────────────
-- 1. get_discovery_profiles v4
--    Mesma assinatura/filtros da 043; muda ranking e payload.
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION get_discovery_profiles(
  p_limit        integer DEFAULT 20,
  p_lat          numeric DEFAULT NULL,
  p_lng          numeric DEFAULT NULL,
  p_max_km       numeric DEFAULT 100,
  p_availability text    DEFAULT NULL
)
RETURNS SETOF jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id        uuid := auth.uid();
  v_my_gender      text;
  v_my_preference  text;
  v_eff_lat        numeric;
  v_eff_lng        numeric;
  v_passport_label text;
BEGIN
  SELECT gender::text, preference::text
    INTO v_my_gender, v_my_preference
    FROM users WHERE id = v_user_id;

  -- Passport ativo? Se sim, sobrescreve a origem.
  SELECT
    CASE WHEN passport_expires_at > now() THEN passport_lat   ELSE NULL END,
    CASE WHEN passport_expires_at > now() THEN passport_lng   ELSE NULL END,
    CASE WHEN passport_expires_at > now() THEN passport_label ELSE NULL END
    INTO v_eff_lat, v_eff_lng, v_passport_label
    FROM users WHERE id = v_user_id;

  IF v_eff_lat IS NULL THEN v_eff_lat := p_lat; END IF;
  IF v_eff_lng IS NULL THEN v_eff_lng := p_lng; END IF;

  RETURN QUERY
  WITH candidates AS (
    SELECT
      u.*,
      au.last_sign_in_at,
      (au.last_sign_in_at > now() - interval '24 hours') AS is_recently_active,
      (u.boost_expires_at IS NOT NULL AND u.boost_expires_at > now()) AS is_boosted,
      -- Fresh Faces (Grindr): novato <72h = destaque automático
      (u.created_at > now() - interval '72 hours') AS is_new_profile,
      EXISTS (
        SELECT 1 FROM profile_photos pp
        WHERE pp.user_id = u.id
          AND pp.created_at > now() - interval '24 hours'
      ) AS has_fresh_photo,
      CASE
        WHEN v_eff_lat IS NULL OR u.default_lat IS NULL THEN NULL
        ELSE ROUND((
          6371 * acos(
            LEAST(1.0,
              cos(radians(v_eff_lat)) * cos(radians(u.default_lat))
              * cos(radians(u.default_lng) - radians(v_eff_lng))
              + sin(radians(v_eff_lat)) * sin(radians(u.default_lat))
            )
          )
        )::numeric, 1)
      END AS distance_km
    FROM users u
    LEFT JOIN auth.users au ON au.id = u.id
    WHERE u.id             <> v_user_id
      AND u.is_verified     = true
      AND u.is_shadowbanned = false
      AND u.is_ai_persona   = false
      AND (v_my_preference = 'other' OR u.gender::text     = v_my_preference)
      AND (u.preference::text = 'other' OR u.preference::text = v_my_gender)
      AND NOT EXISTS (SELECT 1 FROM user_likes  WHERE liker_id  = v_user_id AND liked_id  = u.id)
      AND NOT EXISTS (SELECT 1 FROM user_passes WHERE passer_id = v_user_id AND passed_id = u.id)
      AND (p_availability IS NULL OR u.availability_status = p_availability)
  )
  SELECT jsonb_build_object(
    'id',                  c.id,
    'name',                c.name,
    'bio',                 c.bio,
    'birthday',            c.birthday,
    'city',                c.city,
    'neighborhood',        c.neighborhood,
    'job_title',           c.job_title,
    'height_cm',           c.height_cm,
    'education',           c.education,
    'looking_for',         c.looking_for,
    'aura_score',          c.aura_score,
    'is_top_rated',        c.is_top_rated,
    'is_verified',         true,
    'is_recently_active',  c.is_recently_active,
    'is_boosted',          c.is_boosted,
    'is_new_profile',      c.is_new_profile,
    'interests',           c.interests,
    'prompt1_question',    c.prompt1_question,
    'prompt1_answer',      c.prompt1_answer,
    'prompt2_question',    c.prompt2_question,
    'prompt2_answer',      c.prompt2_answer,
    'availability_status', CASE
        WHEN c.availability_expires_at IS NOT NULL
             AND c.availability_expires_at < now() THEN NULL
        ELSE c.availability_status
      END,
    'distance_km',         c.distance_km,
    'origin_label',        v_passport_label
  )
  FROM candidates c
  WHERE (
    v_eff_lat IS NULL
    OR c.default_lat IS NULL
    OR c.distance_km <= p_max_km
  )
  ORDER BY
    -- 0. BOOST pago: sempre no topo
    c.is_boosted DESC,
    -- 1. FRESH FACES: novato <72h — visibilidade no dia 1 (anti-churn)
    c.is_new_profile DESC,
    -- 2. Online nas ultimas 24h
    c.is_recently_active DESC,
    -- 3. Top rated
    c.is_top_rated DESC,
    -- 4. Disponivel hoje
    (c.availability_status = 'bora_hoje') DESC,
    -- 5. Foto nova <24h — atividade recente pontua
    c.has_fresh_photo DESC,
    -- 6. Aura
    c.aura_score DESC,
    -- 7. Perfil completo desempata (fecha o ciclo da gamificação)
    c.profile_completion DESC,
    -- 8. Shuffle leve
    (c.aura_score * 0.7 + random() * 0.3) DESC
  LIMIT p_limit;
END;
$$;

GRANT EXECUTE ON FUNCTION get_discovery_profiles(integer, numeric, numeric, numeric, text) TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 2. CrushTime — tabela de rodadas (1/dia por usuário)
-- ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS crushtime_rounds (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  liker_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_ids   uuid[] NOT NULL,          -- 4 ids já embaralhados (ordem estável do dia)
  round_date date NOT NULL DEFAULT CURRENT_DATE,
  guessed_id uuid,
  won        boolean,
  created_at timestamptz NOT NULL DEFAULT now(),

  UNIQUE (user_id, round_date)
);

ALTER TABLE crushtime_rounds ENABLE ROW LEVEL SECURITY;

-- Sem policies: acesso só via RPCs SECURITY DEFINER.
-- (Se o client lesse a linha, veria liker_id — anti-cheat.)


-- ────────────────────────────────────────────────────────────
-- 3. get_crushtime_round — cria/retorna a rodada do dia
--    NUNCA expõe liker_id. Ordem dos cards persistida.
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION get_crushtime_round()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid        uuid := auth.uid();
  v_my_gender  text;
  v_my_pref    text;
  v_round      crushtime_rounds%ROWTYPE;
  v_liker      uuid;
  v_decoys     uuid[];
  v_cards      uuid[];
  v_profiles   jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  SELECT gender::text, preference::text INTO v_my_gender, v_my_pref
    FROM users WHERE id = v_uid;

  -- Rodada de hoje já existe?
  SELECT * INTO v_round
    FROM crushtime_rounds
    WHERE user_id = v_uid AND round_date = CURRENT_DATE;

  IF NOT FOUND THEN
    -- Sorteia 1 pessoa que ME curtiu (pendente: sem match, não passei)
    SELECT ul.liker_id INTO v_liker
      FROM user_likes ul
      JOIN users u ON u.id = ul.liker_id
      WHERE ul.liked_id = v_uid
        AND u.is_verified = true
        AND u.is_shadowbanned = false
        AND u.is_ai_persona = false
        AND NOT EXISTS (
          SELECT 1 FROM matches m
          WHERE m.user1_id = LEAST(v_uid, ul.liker_id)
            AND m.user2_id = GREATEST(v_uid, ul.liker_id)
            AND m.status = 'vamfo'
        )
        AND NOT EXISTS (SELECT 1 FROM user_likes  WHERE liker_id  = v_uid AND liked_id  = ul.liker_id)
        AND NOT EXISTS (SELECT 1 FROM user_passes WHERE passer_id = v_uid AND passed_id = ul.liker_id)
      ORDER BY random()
      LIMIT 1;

    IF v_liker IS NULL THEN
      RETURN jsonb_build_object('success', true, 'available', false, 'reason', 'no_pending_likes');
    END IF;

    -- 3 iscas: elegíveis ao discovery que NÃO me curtiram
    SELECT array_agg(id) INTO v_decoys FROM (
      SELECT u.id
        FROM users u
        WHERE u.id <> v_uid
          AND u.id <> v_liker
          AND u.is_verified = true
          AND u.is_shadowbanned = false
          AND u.is_ai_persona = false
          AND (v_my_pref = 'other' OR u.gender::text = v_my_pref)
          AND NOT EXISTS (SELECT 1 FROM user_likes WHERE liker_id = u.id AND liked_id = v_uid)
        ORDER BY random()
        LIMIT 3
    ) d;

    IF v_decoys IS NULL OR array_length(v_decoys, 1) < 3 THEN
      RETURN jsonb_build_object('success', true, 'available', false, 'reason', 'not_enough_profiles');
    END IF;

    -- Embaralha os 4 e persiste a ordem (estável o dia todo)
    SELECT array_agg(x ORDER BY random()) INTO v_cards
      FROM unnest(v_decoys || v_liker) AS x;

    INSERT INTO crushtime_rounds (user_id, liker_id, card_ids)
      VALUES (v_uid, v_liker, v_cards)
      ON CONFLICT (user_id, round_date) DO NOTHING;

    -- Race: se outra chamada inseriu antes, usa a existente
    SELECT * INTO v_round
      FROM crushtime_rounds
      WHERE user_id = v_uid AND round_date = CURRENT_DATE;
  END IF;

  -- Monta os cards na ordem persistida (sem revelar nada)
  SELECT jsonb_agg(p ORDER BY p->>'ord') INTO v_profiles
  FROM (
    SELECT jsonb_build_object(
      'ord',        LPAD(idx::text, 2, '0'),
      'id',         u.id,
      'name',       u.name,
      'birthday',   u.birthday,
      'city',       u.city,
      'photo_path', (
        SELECT pp.photo_path FROM profile_photos pp
        WHERE pp.user_id = u.id ORDER BY pp.position ASC LIMIT 1
      )
    ) AS p
    FROM unnest(v_round.card_ids) WITH ORDINALITY AS c(card_id, idx)
    JOIN users u ON u.id = c.card_id
  ) sub;

  RETURN jsonb_build_object(
    'success',    true,
    'available',  true,
    'played',     v_round.guessed_id IS NOT NULL,
    'won',        v_round.won,
    'profiles',   COALESCE(v_profiles, '[]'::jsonb)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION get_crushtime_round() TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 4. submit_crushtime_guess — valida o palpite no servidor
--    Acertou → like de volta via like_user() → match instantâneo.
--    Errou → nada é revelado.
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION submit_crushtime_guess(p_guess uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid        uuid := auth.uid();
  v_round      crushtime_rounds%ROWTYPE;
  v_won        boolean;
  v_like_res   jsonb;
  v_liker_name text;
  v_liker_photo text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  SELECT * INTO v_round
    FROM crushtime_rounds
    WHERE user_id = v_uid AND round_date = CURRENT_DATE
    FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'no_round_today');
  END IF;

  IF v_round.guessed_id IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'already_played');
  END IF;

  IF NOT (p_guess = ANY(v_round.card_ids)) THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_guess');
  END IF;

  v_won := (p_guess = v_round.liker_id);

  UPDATE crushtime_rounds
    SET guessed_id = p_guess, won = v_won
    WHERE id = v_round.id;

  IF NOT v_won THEN
    -- Errou: não revela quem era. Volta amanhã (ou assina Super).
    RETURN jsonb_build_object('success', true, 'won', false);
  END IF;

  -- Acertou: like de volta → match instantâneo (reusa like_user v3)
  v_like_res := like_user(v_round.liker_id, false, NULL);

  SELECT u.name INTO v_liker_name FROM users u WHERE u.id = v_round.liker_id;
  SELECT pp.photo_path INTO v_liker_photo
    FROM profile_photos pp
    WHERE pp.user_id = v_round.liker_id
    ORDER BY pp.position ASC LIMIT 1;

  RETURN jsonb_build_object(
    'success',     true,
    'won',         true,
    'liker_id',    v_round.liker_id,
    'liker_name',  v_liker_name,
    'liker_photo', v_liker_photo,
    'is_match',    COALESCE(v_like_res->>'is_match', 'false')::boolean,
    'match_id',    v_like_res->>'match_id'
  );
END;
$$;

GRANT EXECUTE ON FUNCTION submit_crushtime_guess(uuid) TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 5. crushtime_status — check barato para o pill da Pista
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION crushtime_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v_played boolean;
  v_has    boolean;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('available', false);
  END IF;

  SELECT (guessed_id IS NOT NULL) INTO v_played
    FROM crushtime_rounds
    WHERE user_id = v_uid AND round_date = CURRENT_DATE;

  IF v_played IS TRUE THEN
    RETURN jsonb_build_object('available', false, 'played_today', true);
  END IF;

  -- Rodada aberta hoje OU existe liker pendente para criar uma
  IF v_played IS FALSE THEN
    RETURN jsonb_build_object('available', true, 'played_today', false);
  END IF;

  SELECT EXISTS (
    SELECT 1
      FROM user_likes ul
      JOIN users u ON u.id = ul.liker_id
      WHERE ul.liked_id = v_uid
        AND u.is_verified = true
        AND u.is_shadowbanned = false
        AND u.is_ai_persona = false
        AND NOT EXISTS (
          SELECT 1 FROM matches m
          WHERE m.user1_id = LEAST(v_uid, ul.liker_id)
            AND m.user2_id = GREATEST(v_uid, ul.liker_id)
            AND m.status = 'vamfo'
        )
        AND NOT EXISTS (SELECT 1 FROM user_likes  WHERE liker_id  = v_uid AND liked_id  = ul.liker_id)
        AND NOT EXISTS (SELECT 1 FROM user_passes WHERE passer_id = v_uid AND passed_id = ul.liker_id)
  ) INTO v_has;

  RETURN jsonb_build_object('available', COALESCE(v_has, false), 'played_today', false);
END;
$$;

GRANT EXECUTE ON FUNCTION crushtime_status() TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 6. PostgREST: reload schema
-- ────────────────────────────────────────────────────────────

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 058_fresh_faces_and_crushtime.sql
-- ============================================================
