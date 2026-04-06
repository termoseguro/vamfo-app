-- ============================================================
-- VAMFO - Controle de mensagens não lidas
-- ============================================================

-- 1. Tabela de recibos de leitura (uma linha por usuário × match)
CREATE TABLE IF NOT EXISTS chat_read_receipts (
  user_id    uuid NOT NULL REFERENCES users(id)   ON DELETE CASCADE,
  match_id   uuid NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  last_read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, match_id)
);

ALTER TABLE chat_read_receipts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "own_receipts" ON chat_read_receipts
  FOR ALL USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- 2. Total de mensagens não lidas (para o badge do tab)
CREATE OR REPLACE FUNCTION get_total_unread()
RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT COUNT(*)
  FROM messages m
  JOIN matches mt ON mt.id = m.match_id
  WHERE m.sender_id != auth.uid()
    AND (mt.user1_id = auth.uid() OR mt.user2_id = auth.uid())
    AND mt.status = 'vamfo'
    AND m.created_at > COALESCE(
      (SELECT last_read_at FROM chat_read_receipts
       WHERE user_id = auth.uid() AND match_id = m.match_id),
      '1970-01-01'::timestamptz
    );
$$;

-- 3. Não lidos por match (para os pontos vermelhos nos cards)
CREATE OR REPLACE FUNCTION get_unread_per_match()
RETURNS TABLE(match_id uuid, unread_count bigint)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT m.match_id, COUNT(*) AS unread_count
  FROM messages m
  JOIN matches mt ON mt.id = m.match_id
  WHERE m.sender_id != auth.uid()
    AND (mt.user1_id = auth.uid() OR mt.user2_id = auth.uid())
    AND mt.status = 'vamfo'
    AND m.created_at > COALESCE(
      (SELECT last_read_at FROM chat_read_receipts rcpt
       WHERE rcpt.user_id = auth.uid() AND rcpt.match_id = m.match_id),
      '1970-01-01'::timestamptz
    )
  GROUP BY m.match_id;
$$;

GRANT EXECUTE ON FUNCTION get_total_unread()     TO authenticated;
GRANT EXECUTE ON FUNCTION get_unread_per_match() TO authenticated;
NOTIFY pgrst, 'reload schema';
