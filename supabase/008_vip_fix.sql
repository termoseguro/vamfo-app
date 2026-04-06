-- ============================================================
-- VAMFO - VIP Area Fix: fallback para perfis verificados
-- ============================================================
-- Problema: get_vip_profiles retornava vazio por exigir is_top_rated=true
-- (aura >= 4.5), que requer reviews acumuladas — não existe no início.
-- Fix: ordena por is_top_rated DESC, aura DESC, profile_completion DESC,
-- incluindo qualquer perfil verificado com 50%+ de completude.
-- O ouro (★) só aparece na UI para quem é realmente is_top_rated=true.
-- ============================================================

CREATE OR REPLACE FUNCTION get_vip_profiles(p_limit integer DEFAULT 10)
RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  RETURN QUERY
  SELECT jsonb_build_object(
    'id',           u.id,
    'name',         u.name,
    'aura_score',   u.aura_score,
    'city',         u.city,
    'is_top_rated', u.is_top_rated
  )
  FROM users u
  WHERE u.id <> v_user_id
    AND u.is_verified = true
    AND u.profile_completion >= 50
    AND NOT EXISTS (
      SELECT 1 FROM user_likes  WHERE liker_id  = v_user_id AND liked_id  = u.id
    )
    AND NOT EXISTS (
      SELECT 1 FROM user_passes WHERE passer_id = v_user_id AND passed_id = u.id
    )
  ORDER BY
    u.is_top_rated        DESC,
    u.aura_score          DESC,
    u.profile_completion  DESC
  LIMIT p_limit;
END;
$$;

GRANT EXECUTE ON FUNCTION get_vip_profiles(integer) TO authenticated;
NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM
-- ============================================================
