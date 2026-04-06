-- ============================================================
-- VAMFO - Prova de Vida (Verificação de Perfil)
-- Executar no SQL Editor do Supabase
-- ============================================================

-- 1. Tabela de solicitações de verificação
CREATE TABLE verification_requests (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  challenge_text text NOT NULL,
  photo_path     text NOT NULL,
  status         text NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_at    timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),

  -- Um pedido pendente por vez
  CONSTRAINT one_pending_per_user UNIQUE (user_id, status)
);

CREATE INDEX idx_verification_pending
  ON verification_requests (status)
  WHERE status = 'pending';

-- 2. RLS
ALTER TABLE verification_requests ENABLE ROW LEVEL SECURITY;

-- Usuário vê apenas suas próprias solicitações
CREATE POLICY verification_select ON verification_requests
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- Usuário cria sua própria solicitação
CREATE POLICY verification_insert ON verification_requests
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

-- UPDATE apenas pelo service_role (admin aprova/rejeita)
-- Sem policy de update para authenticated = deny implícito

-- 3. Trigger: quando admin aprova, ativa is_verified no perfil
CREATE OR REPLACE FUNCTION fn_on_verification_approved()
RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'approved' AND OLD.status = 'pending' THEN
    NEW.reviewed_at := now();
    UPDATE users SET is_verified = true WHERE id = NEW.user_id;
  END IF;
  IF NEW.status = 'rejected' AND OLD.status = 'pending' THEN
    NEW.reviewed_at := now();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER trg_verification_approved
  BEFORE UPDATE ON verification_requests
  FOR EACH ROW EXECUTE FUNCTION fn_on_verification_approved();

-- 4. Criar bucket de storage para selfies de verificação
INSERT INTO storage.buckets (id, name, public)
VALUES ('verification-selfies', 'verification-selfies', false);

-- 5. Policies de storage: usuário só faz upload da própria selfie
CREATE POLICY storage_verification_insert
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'verification-selfies'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Usuário pode ver sua própria selfie
CREATE POLICY storage_verification_select
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'verification-selfies'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- ============================================================
-- FIM
-- ============================================================
