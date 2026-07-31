-- ============================================================
--  059_resenhia_quests.sql
--  ResenhIA v2 — missões de IA (pedido Rafa 2026-07-30)
--
--  Conecta o chat com IA ao sistema de quests da Jornada:
--  trigger em ai_messages (role='user') → update_quest_progress
--  com action_type 'ai_message'. Mesmo padrão anti-forge da 018:
--  o client não tem GRANT em update_quest_progress — só o trigger
--  concede progresso.
--
--  SAFE TO RE-RUN.
-- ============================================================


-- ────────────────────────────────────────────────────────────
-- 1. Trigger: mensagem do usuário na ResenhIA → progresso
--    EXCEPTION engolida: quest quebrada JAMAIS pode impedir o
--    chat de funcionar (padrão dos triggers de push da 037).
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION fn_ai_message_quest_progress()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner uuid;
BEGIN
  IF NEW.role <> 'user' THEN
    RETURN NEW;
  END IF;

  SELECT user_id INTO v_owner FROM ai_chats WHERE id = NEW.chat_id;

  IF v_owner IS NOT NULL THEN
    BEGIN
      PERFORM update_quest_progress(v_owner, 'ai_message');
    EXCEPTION WHEN OTHERS THEN
      NULL; -- nunca bloquear a mensagem por causa de quest
    END;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ai_message_quest ON ai_messages;
CREATE TRIGGER trg_ai_message_quest
  AFTER INSERT ON ai_messages
  FOR EACH ROW
  EXECUTE FUNCTION fn_ai_message_quest_progress();


-- ────────────────────────────────────────────────────────────
-- 2. Seed: missões da ResenhIA
-- ────────────────────────────────────────────────────────────

INSERT INTO quests (slug, title_pt, description_pt, action_type, target_count, xp_reward, coin_reward, is_repeatable, repeat_type)
VALUES
  -- Únicas
  ('primeira_resenha', 'Quebrando o Gelo',  'Mande sua primeira mensagem na ResenhIA',      'ai_message',  1,  50,  0, false, null),
  ('resenha_25',       'Papo Afiado',       'Troque 25 mensagens com as IAs da ResenhIA',   'ai_message', 25, 150, 15, false, null),
  -- Diária
  ('diaria_resenha',   'Esquenta do Dia',   'Mande 5 mensagens na ResenhIA hoje',           'ai_message',  5,  20,  5, true,  'daily')
ON CONFLICT (slug) DO NOTHING;


-- ────────────────────────────────────────────────────────────
-- 3. PostgREST: reload schema
-- ────────────────────────────────────────────────────────────

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 059_resenhia_quests.sql
-- ============================================================
