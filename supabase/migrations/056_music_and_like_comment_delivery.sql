-- ============================================================
--  056_music_and_like_comment_delivery.sql
--  Fase 2 — Perfil rico (pesquisa Tinder/Hinge jul-2026)
--
--  ENTREGAS:
--   1. Música do perfil (Tinder Anthem — ~10% mais matches)
--      4 colunas em users; busca via iTunes Search API no client.
--   2. Entrega do like_comment (Hinge): o comentário anexado ao
--      like vira a PRIMEIRA MENSAGEM do chat quando o match fecha.
--      Até aqui a coluna user_likes.like_comment (053) era gravada
--      mas nunca exibida a ninguém.
--
--  like_user: substitui a versão (uuid, boolean) por
--  (uuid, boolean, text DEFAULT NULL). DROP explícito antes do
--  CREATE — lição da migration 041: overloads coexistindo geram
--  ambiguidade no PostgREST (erro 300).
--
--  SAFE TO RE-RUN.
-- ============================================================


-- ────────────────────────────────────────────────────────────
-- 1. users: música do perfil (Anthem)
-- ────────────────────────────────────────────────────────────

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS music_track       text,
  ADD COLUMN IF NOT EXISTS music_artist      text,
  ADD COLUMN IF NOT EXISTS music_artwork_url text,
  ADD COLUMN IF NOT EXISTS music_preview_url text;

COMMENT ON COLUMN users.music_track IS
  'Música do perfil (estilo Tinder Anthem). Origem: iTunes Search API '
  '(sem chave, client-side). Os 4 campos andam juntos: track, artist, '
  'artwork (100x100) e preview (30s AAC).';


-- ────────────────────────────────────────────────────────────
-- 2. user_likes: flag de idempotência da entrega do comentário
--    Evita mensagem duplicada se like_user rodar de novo para o
--    mesmo par (re-like após unmatch, retry do client etc).
-- ────────────────────────────────────────────────────────────

ALTER TABLE user_likes
  ADD COLUMN IF NOT EXISTS comment_delivered boolean NOT NULL DEFAULT false;


-- ────────────────────────────────────────────────────────────
-- 3. like_user v3 — aceita p_comment e entrega no chat
--    Corpo baseado na 017 (INSERT atômico de match, correção C4).
-- ────────────────────────────────────────────────────────────

DROP FUNCTION IF EXISTS like_user(uuid, boolean);

CREATE OR REPLACE FUNCTION like_user(
  p_liked_id uuid,
  p_blind    boolean DEFAULT false,
  p_comment  text    DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id         uuid := auth.uid();
  v_is_mutual       boolean;
  v_match_id        uuid;
  v_other_was_blind boolean := false;
  v_blind_mode      boolean;
  v_comment         text;
  v_row             record;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  IF v_user_id = p_liked_id THEN
    RETURN jsonb_build_object('success', false, 'error', 'cannot_like_self');
  END IF;

  -- Sanitiza o comentário: trim, vazio→NULL, máx 140 chars
  v_comment := left(nullif(btrim(coalesce(p_comment, '')), ''), 140);

  -- Registra o like. Se já existia sem comentário e agora veio um,
  -- aproveita para preencher (não sobrescreve comentário existente).
  INSERT INTO user_likes (liker_id, liked_id, is_blind, like_comment)
    VALUES (v_user_id, p_liked_id, p_blind, v_comment)
    ON CONFLICT (liker_id, liked_id) DO UPDATE
      SET like_comment = COALESCE(user_likes.like_comment, EXCLUDED.like_comment);

  SELECT EXISTS(
    SELECT 1 FROM user_likes
    WHERE liker_id = p_liked_id AND liked_id = v_user_id
  ) INTO v_is_mutual;

  IF NOT v_is_mutual THEN
    RETURN jsonb_build_object('success', true, 'is_match', false);
  END IF;

  SELECT COALESCE(is_blind, false) INTO v_other_was_blind
    FROM user_likes WHERE liker_id = p_liked_id AND liked_id = v_user_id;

  v_blind_mode := p_blind OR v_other_was_blind;

  -- INSERT atômico com ON CONFLICT (correção C4 da migration 017)
  INSERT INTO matches (user1_id, user2_id, status, blind_mode)
    VALUES (
      LEAST(v_user_id, p_liked_id),
      GREATEST(v_user_id, p_liked_id),
      'vamfo',
      v_blind_mode
    )
    ON CONFLICT (user1_id, user2_id) DO UPDATE
      SET status     = 'vamfo',
          blind_mode = EXCLUDED.blind_mode
    RETURNING id INTO v_match_id;

  -- ── Entrega dos comentários como primeiras mensagens do chat ──
  -- Ordem: quem curtiu PRIMEIRO fala primeiro (created_at do like).
  -- comment_delivered garante idempotência (re-like não duplica).
  FOR v_row IN
    SELECT ul.liker_id, ul.like_comment, ul.created_at
      FROM user_likes ul
      WHERE ((ul.liker_id = v_user_id   AND ul.liked_id = p_liked_id)
          OR (ul.liker_id = p_liked_id AND ul.liked_id = v_user_id))
        AND ul.like_comment IS NOT NULL
        AND ul.comment_delivered = false
      ORDER BY ul.created_at ASC
  LOOP
    INSERT INTO messages (match_id, sender_id, content)
      VALUES (v_match_id, v_row.liker_id, left(v_row.like_comment, 1000));

    UPDATE user_likes
      SET comment_delivered = true
      WHERE liker_id = v_row.liker_id
        AND liked_id = CASE WHEN v_row.liker_id = v_user_id THEN p_liked_id ELSE v_user_id END;
  END LOOP;

  RETURN jsonb_build_object(
    'success',    true,
    'is_match',   true,
    'match_id',   v_match_id,
    'blind_mode', v_blind_mode
  );
END;
$$;

GRANT EXECUTE ON FUNCTION like_user(uuid, boolean, text) TO authenticated;


-- ────────────────────────────────────────────────────────────
-- 4. PostgREST: reload schema
-- ────────────────────────────────────────────────────────────

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 056_music_and_like_comment_delivery.sql
-- ============================================================
