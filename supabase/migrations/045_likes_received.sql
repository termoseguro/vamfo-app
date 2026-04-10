-- ============================================================
--  045_likes_received.sql
--  Fase 5 — RPC para a tela "Quem me Curtiu"
--
--  Retorna a lista de pessoas que deram LIKE no usuario logado
--  excluindo:
--    • Likes que ja viraram MATCH (esses ja aparecem em /matches)
--    • Usuarios que o proprio user logado ja passou
--    • Perfis ocultos (shadowbanned)
--
--  Tier gating (defesa em profundidade — front tambem trava com
--  LockedState, mas a verdade fica no backend):
--    • free   → 0 resultados
--    • super  → resultados sem photo_path (UI mostra borrado)
--    • max    → resultados completos com photo_path
-- ============================================================

CREATE OR REPLACE FUNCTION get_likes_received(p_limit integer DEFAULT 50)
RETURNS TABLE (
  user_id        uuid,
  name           text,
  age            integer,
  city           text,
  photo_path     text,    -- NULL = UI deve aplicar blur
  is_verified    boolean,
  is_blurred     boolean, -- true se o tier so libera lista borrada
  liked_at       timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_plan    text;
  v_full    boolean;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN;  -- nao autenticado: nada
  END IF;

  SELECT (get_user_plan()->>'id')::text INTO v_plan;
  v_plan := COALESCE(v_plan, 'free');

  IF v_plan = 'free' THEN
    RETURN;  -- free: sem acesso, paywall lida
  END IF;

  v_full := (v_plan = 'max');

  RETURN QUERY
  SELECT
    u.id            AS user_id,
    u.name,
    EXTRACT(YEAR FROM age(u.birthday))::integer AS age,
    u.city,
    CASE
      WHEN v_full THEN (
        SELECT pp.photo_path FROM profile_photos pp
         WHERE pp.user_id = u.id
         ORDER BY pp.position ASC LIMIT 1
      )
      ELSE NULL
    END AS photo_path,
    u.is_verified,
    (NOT v_full) AS is_blurred,
    ul.created_at AS liked_at
  FROM user_likes ul
  JOIN users u ON u.id = ul.liker_id
  WHERE ul.liked_id = v_user_id
    AND NOT EXISTS (
      SELECT 1 FROM matches m
      WHERE (m.user1_id = v_user_id AND m.user2_id = ul.liker_id)
         OR (m.user1_id = ul.liker_id AND m.user2_id = v_user_id)
    )
    AND NOT EXISTS (
      SELECT 1 FROM user_passes up
      WHERE up.passer_id = v_user_id AND up.passed_id = ul.liker_id
    )
    AND COALESCE(u.is_shadowbanned, false) = false
  ORDER BY ul.created_at DESC
  LIMIT GREATEST(p_limit, 1);
END;
$$;

GRANT EXECUTE ON FUNCTION get_likes_received(integer) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 045_likes_received.sql
-- ============================================================
