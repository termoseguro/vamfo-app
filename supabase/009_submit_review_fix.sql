-- ============================================================
-- VAMFO - Fix submit_review: captura unique_violation (409)
-- e verifica se já existe review antes de inserir
-- ============================================================

CREATE OR REPLACE FUNCTION submit_review(
  p_match_id uuid,
  p_stars    smallint,
  p_tags     text[]
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user_id  uuid := auth.uid();
  v_other_id uuid;
  v_rev_id   uuid;
BEGIN
  IF p_stars NOT BETWEEN 1 AND 5 THEN
    RETURN jsonb_build_object('success', false, 'error', 'invalid_stars');
  END IF;

  SELECT CASE WHEN user1_id = v_user_id THEN user2_id ELSE user1_id END
    INTO v_other_id
    FROM matches WHERE id = p_match_id AND v_user_id IN (user1_id, user2_id);

  IF v_other_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'match_not_found');
  END IF;

  -- Já avaliado?
  IF EXISTS (
    SELECT 1 FROM reviews WHERE reviewer_id = v_user_id AND match_id = p_match_id
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'already_reviewed');
  END IF;

  -- Trato obrigatório
  IF NOT EXISTS (
    SELECT 1 FROM o_trato_logs
    WHERE match_id = p_match_id AND status IN ('accepted', 'revoked')
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'no_trato');
  END IF;

  BEGIN
    INSERT INTO reviews (reviewer_id, reviewed_id, match_id, stars, tags)
      VALUES (v_user_id, v_other_id, p_match_id, p_stars, p_tags)
      RETURNING id INTO v_rev_id;
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('success', false, 'error', 'already_reviewed');
  END;

  RETURN jsonb_build_object('success', true, 'review_id', v_rev_id);
END;
$$;

GRANT EXECUTE ON FUNCTION submit_review(uuid, smallint, text[]) TO authenticated;
NOTIFY pgrst, 'reload schema';
