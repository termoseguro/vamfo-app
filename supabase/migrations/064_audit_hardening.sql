-- ============================================================
--  064_audit_hardening.sql
--  Endurecimento vindo da auditoria de segurança (2026-07-31)
--
--  ACHADO (BAIXA): fn_on_verification_approved é a única função
--  SECURITY DEFINER de todo o schema sem `SET search_path`.
--  Ela dá is_verified=true — ou seja, é justamente a função que
--  concede acesso ao app. Sem search_path fixo, referências não
--  qualificadas (users) poderiam resolver para um objeto plantado
--  num schema anterior no search_path da sessão. Exploração é
--  difícil no Supabase (PostgREST fixa o search_path), mas é a
--  função errada para se deixar sem cinto de segurança.
--
--  SAFE TO RE-RUN.
-- ============================================================

CREATE OR REPLACE FUNCTION fn_on_verification_approved()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public          -- ← o cinto que faltava
AS $$
BEGIN
  IF NEW.status = 'approved' AND OLD.status = 'pending' THEN
    NEW.reviewed_at := now();
    PERFORM set_config('app.sd_bypass', 'true', true);
    UPDATE users SET is_verified = true WHERE id = NEW.user_id;
  END IF;
  IF NEW.status = 'rejected' AND OLD.status = 'pending' THEN
    NEW.reviewed_at := now();
  END IF;
  RETURN NEW;
END;
$$;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 064_audit_hardening.sql
-- ============================================================
