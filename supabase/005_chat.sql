-- ============================================================
-- VAMFO - Sistema de Chat
-- Executar no SQL Editor do Supabase
-- ============================================================

-- 1. Tabela de mensagens
CREATE TABLE messages (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id   uuid NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  sender_id  uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  content    text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Índice para buscar mensagens de um match ordenadas por data
CREATE INDEX idx_messages_match ON messages (match_id, created_at DESC);

-- Replica identity FULL garante que o payload do Realtime traga a linha completa
ALTER TABLE messages REPLICA IDENTITY FULL;

-- 2. Row Level Security
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;

-- Só participantes do match enxergam as mensagens
CREATE POLICY messages_select ON messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM matches
      WHERE id = messages.match_id
        AND auth.uid() IN (user1_id, user2_id)
    )
  );

-- Só participante pode enviar, e deve ser o próprio sender
-- Match deve estar com status 'vamfo' (não expirado/bloqueado)
CREATE POLICY messages_insert ON messages
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = sender_id
    AND EXISTS (
      SELECT 1 FROM matches
      WHERE id = match_id
        AND auth.uid() IN (user1_id, user2_id)
        AND status = 'vamfo'
    )
  );

-- Sem UPDATE/DELETE: mensagens são imutáveis (valor de auditoria)

-- 3. Habilitar Realtime na tabela de mensagens
ALTER PUBLICATION supabase_realtime ADD TABLE messages;

-- ============================================================
-- FIM
-- ============================================================
