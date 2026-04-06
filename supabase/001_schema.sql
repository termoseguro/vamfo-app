-- ============================================================
-- VAMFO - Schema Completo para Supabase
-- Versão: 1.0
-- Executar no SQL Editor do Supabase (em uma única execução)
-- ============================================================

-- ============================================================
-- 1. TIPOS ENUMERADOS (ENUMs)
-- ============================================================

CREATE TYPE match_status AS ENUM ('pending', 'vamfo', 'expired');
CREATE TYPE trato_status AS ENUM ('pending', 'accepted', 'revoked');
CREATE TYPE gender_type  AS ENUM ('male', 'female', 'non_binary', 'other');

-- ============================================================
-- 2. TABELAS
-- ============================================================

-- ---------- USERS ----------
CREATE TABLE users (
  id          uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 60),
  bio         text CHECK (char_length(bio) <= 500),
  gender      gender_type NOT NULL,
  preference  gender_type NOT NULL,
  is_verified boolean  NOT NULL DEFAULT false,
  aura_score  numeric(3,2) NOT NULL DEFAULT 0.00
              CHECK (aura_score >= 0 AND aura_score <= 5),
  is_top_rated boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON COLUMN users.is_verified IS
  'Trava anti-fake: só perfis verificados aparecem no radar.';
COMMENT ON COLUMN users.aura_score IS
  'Média das avaliações (reviews.stars). Atualizada via trigger.';
COMMENT ON COLUMN users.is_top_rated IS
  'true quando aura_score >= 4.5. Atualizada via trigger.';

-- ---------- MATCHES ----------
CREATE TABLE matches (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user1_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  user2_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  status     match_status NOT NULL DEFAULT 'pending',
  created_at timestamptz  NOT NULL DEFAULT now(),

  CONSTRAINT different_users CHECK (user1_id <> user2_id),
  CONSTRAINT unique_match    UNIQUE (user1_id, user2_id)
);

CREATE INDEX idx_matches_user1 ON matches (user1_id);
CREATE INDEX idx_matches_user2 ON matches (user2_id);

-- ---------- O_TRATO_LOGS (validade jurídica) ----------
CREATE TABLE o_trato_logs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id        uuid NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  user_requesting uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  user_accepting  uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  status          trato_status NOT NULL DEFAULT 'pending',
  accepted_at     timestamptz,
  ip_address      text,
  created_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT different_trato_users CHECK (user_requesting <> user_accepting)
);

CREATE INDEX idx_trato_match ON o_trato_logs (match_id);

-- ---------- REVIEWS ----------
CREATE TABLE reviews (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reviewer_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  reviewed_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  match_id    uuid NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  stars       smallint NOT NULL CHECK (stars BETWEEN 1 AND 5),
  tags        text[] DEFAULT '{}',
  is_red_flag boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT no_self_review    CHECK (reviewer_id <> reviewed_id),
  CONSTRAINT one_review_per_match UNIQUE (reviewer_id, match_id)
);

COMMENT ON COLUMN reviews.is_red_flag IS
  'Auto-true para stars <= 3. Encaminhado para moderação interna.';

CREATE INDEX idx_reviews_reviewed ON reviews (reviewed_id);

-- ---------- WALLET ----------
CREATE TABLE wallet (
  user_id            uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  vamfo_coins_balance integer NOT NULL DEFAULT 0
                     CHECK (vamfo_coins_balance >= 0),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

-- ---------- LIVE_CHECKINS (Radar) ----------
CREATE TABLE live_checkins (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  location_name text NOT NULL CHECK (char_length(location_name) <= 120),
  lat           numeric(9,6) NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng           numeric(9,6) NOT NULL CHECK (lng BETWEEN -180 AND 180),
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL
                DEFAULT (now() + interval '3 hours')
);

CREATE INDEX idx_checkins_expires ON live_checkins (expires_at);

-- ============================================================
-- 3. TRIGGERS / FUNCTIONS
-- ============================================================

-- 3a. Auto-set is_red_flag quando stars <= 3
CREATE OR REPLACE FUNCTION fn_set_red_flag()
RETURNS trigger AS $$
BEGIN
  NEW.is_red_flag := (NEW.stars <= 3);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_review_red_flag
  BEFORE INSERT OR UPDATE ON reviews
  FOR EACH ROW EXECUTE FUNCTION fn_set_red_flag();

-- 3b. Recalcular aura_score e is_top_rated após inserção de review
CREATE OR REPLACE FUNCTION fn_update_aura_score()
RETURNS trigger AS $$
DECLARE
  new_avg numeric(3,2);
BEGIN
  SELECT COALESCE(ROUND(AVG(stars)::numeric, 2), 0)
    INTO new_avg
    FROM reviews
    WHERE reviewed_id = NEW.reviewed_id;

  UPDATE users
    SET aura_score  = new_avg,
        is_top_rated = (new_avg >= 4.5)
    WHERE id = NEW.reviewed_id;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER trg_update_aura
  AFTER INSERT ON reviews
  FOR EACH ROW EXECUTE FUNCTION fn_update_aura_score();

-- 3c. Impedir UPDATE/DELETE em o_trato_logs com status 'accepted'
--     (imutabilidade jurídica)
CREATE OR REPLACE FUNCTION fn_protect_accepted_trato()
RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'accepted' THEN
    RAISE EXCEPTION
      'Registros aceitos em o_trato_logs são imutáveis e não podem ser alterados ou removidos.';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_immutable_trato
  BEFORE UPDATE OR DELETE ON o_trato_logs
  FOR EACH ROW EXECUTE FUNCTION fn_protect_accepted_trato();

-- 3d. Auto-set accepted_at quando status muda para 'accepted'
CREATE OR REPLACE FUNCTION fn_set_accepted_at()
RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'accepted' AND OLD.status <> 'accepted' THEN
    NEW.accepted_at := now();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_set_accepted_at
  BEFORE UPDATE ON o_trato_logs
  FOR EACH ROW EXECUTE FUNCTION fn_set_accepted_at();

-- 3e. Auto-criar wallet quando um user é inserido
CREATE OR REPLACE FUNCTION fn_create_wallet()
RETURNS trigger AS $$
BEGIN
  INSERT INTO wallet (user_id) VALUES (NEW.id);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER trg_create_wallet
  AFTER INSERT ON users
  FOR EACH ROW EXECUTE FUNCTION fn_create_wallet();

-- ============================================================
-- 4. ROW LEVEL SECURITY (RLS)
-- ============================================================

ALTER TABLE users          ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches        ENABLE ROW LEVEL SECURITY;
ALTER TABLE o_trato_logs   ENABLE ROW LEVEL SECURITY;
ALTER TABLE reviews        ENABLE ROW LEVEL SECURITY;
ALTER TABLE wallet         ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_checkins  ENABLE ROW LEVEL SECURITY;

-- ---- USERS ----

-- Qualquer autenticado pode ver perfis verificados
CREATE POLICY users_select ON users
  FOR SELECT TO authenticated
  USING (true);

-- Usuário só edita o próprio perfil
CREATE POLICY users_update ON users
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- Inserção do próprio perfil (signup)
CREATE POLICY users_insert ON users
  FOR INSERT TO authenticated
  WITH CHECK (id = auth.uid());

-- ---- MATCHES ----

-- Participante visualiza seus matches
CREATE POLICY matches_select ON matches
  FOR SELECT TO authenticated
  USING (auth.uid() IN (user1_id, user2_id));

-- Qualquer autenticado pode criar um match (like)
CREATE POLICY matches_insert ON matches
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user1_id);

-- Apenas participantes atualizam (aceitar/expirar)
CREATE POLICY matches_update ON matches
  FOR UPDATE TO authenticated
  USING (auth.uid() IN (user1_id, user2_id));

-- ---- O_TRATO_LOGS ----

-- Participantes podem visualizar
CREATE POLICY trato_select ON o_trato_logs
  FOR SELECT TO authenticated
  USING (auth.uid() IN (user_requesting, user_accepting));

-- Quem solicita pode criar
CREATE POLICY trato_insert ON o_trato_logs
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_requesting);

-- Quem aceita pode atualizar (o trigger já bloqueia accepted)
CREATE POLICY trato_update ON o_trato_logs
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_accepting);

-- DELETE bloqueado: nenhuma policy de delete = deny implícito

-- ---- REVIEWS ----

-- Qualquer autenticado lê reviews (transparência de reputação)
CREATE POLICY reviews_select ON reviews
  FOR SELECT TO authenticated
  USING (true);

-- Só o reviewer insere
CREATE POLICY reviews_insert ON reviews
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = reviewer_id);

-- Reviews não podem ser editadas nem deletadas (sem policies de update/delete)

-- ---- WALLET ----

-- Usuário só vê a própria carteira
CREATE POLICY wallet_select ON wallet
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- Saldo alterado apenas pelo backend (service_role),
-- nenhuma policy de update para authenticated

-- ---- LIVE_CHECKINS ----

-- Qualquer autenticado vê check-ins ativos (radar)
CREATE POLICY checkins_select ON live_checkins
  FOR SELECT TO authenticated
  USING (expires_at > now());

-- Usuário cria seu próprio check-in
CREATE POLICY checkins_insert ON live_checkins
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

-- Usuário pode deletar seus check-ins (sair do radar)
CREATE POLICY checkins_delete ON live_checkins
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- ============================================================
-- FIM DO SCHEMA
-- ============================================================
