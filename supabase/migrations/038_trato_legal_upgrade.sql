-- ============================================================
--  038_trato_legal_upgrade.sql
--  O Trato — Blindagem Jurídica
--
--  1. trato_terms          — texto canônico versionado + SHA-256
--  2. o_trato_logs         — content_hash, user_agent, biometria,
--                            declaração de capacidade
--  3. fn_protect_accepted_trato — estendido para novos campos
--  4. propose_trato        — captura user_agent + content_hash
--  5. accept_trato         — captura user_agent + biometria +
--                            declaração de capacidade
--
--  Base legal:
--   · Lei 14.063/2020 Art. 4° II — Assinatura Eletrônica Avançada
--   · Marco Civil da Internet — Lei 12.965/2014
--   · CPC Art. 369 — valor probatório de documentos digitais
--   · LGPD — Lei 13.709/2018 (dados mínimos, finalidade específica)
-- ============================================================

-- ── 0. Extensão pgcrypto (SHA-256) ───────────────────────────
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ── 1. trato_terms — versão canônica dos termos (imutável) ───

CREATE TABLE IF NOT EXISTS trato_terms (
  version      text        PRIMARY KEY,
  content_pt   text        NOT NULL,
  content_hash text        NOT NULL,   -- SHA-256 hex
  effective_at timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE trato_terms ENABLE ROW LEVEL SECURITY;

-- Qualquer usuário autenticado pode ler (para exibir no app)
CREATE POLICY "trato_terms_read"
  ON trato_terms FOR SELECT
  TO authenticated
  USING (true);

-- Nenhum usuário pode alterar — somente migrations via service_role
CREATE POLICY "trato_terms_no_write"
  ON trato_terms FOR ALL
  TO authenticated
  USING (false);

-- Trigger: torna trato_terms absolutamente imutável após insert
CREATE OR REPLACE FUNCTION fn_protect_trato_terms()
RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'trato_terms é imutável. Crie uma nova versão.';
END;
$$;

DROP TRIGGER IF EXISTS trg_immutable_trato_terms ON trato_terms;
CREATE TRIGGER trg_immutable_trato_terms
  BEFORE UPDATE OR DELETE ON trato_terms
  FOR EACH ROW
  EXECUTE FUNCTION fn_protect_trato_terms();

-- ── Insert: v1.1 (texto atualizado com cláusula biométrica) ──
DO $$
DECLARE
  v_text text := $TERMO$VAMFO — O TRATO v1.1

Registro de Intenção Consensual e Segurança Mútua

Ao confirmar O Trato, você e a outra pessoa declaram conjuntamente que:

1. VOLUNTARIEDADE — Este encontro é inteiramente voluntário. Nenhuma das partes está sob coação, pressão ou qualquer forma de incapacidade mental ou física no momento da confirmação.

2. CONSENTIMENTO CONTÍNUO — O sim de agora não autoriza nenhum ato específico durante o encontro. O consentimento deve ser dado explicitamente a cada momento e pode ser retirado a qualquer hora, sem necessidade de justificativa.

3. REVOGAÇÃO — Qualquer uma das partes pode revogar este registro a qualquer momento pelo chat, inclusive durante o encontro. A revogação não apaga o histórico de boa-fé.

4. IDENTIFICAÇÃO BIOMÉTRICA — A confirmação por biometria (Face ID, leitura digital ou equivalente) vincula este aceite à pessoa física titular do dispositivo, constituindo assinatura eletrônica avançada nos termos do Art. 4°, II da Lei 14.063/2020.

5. VALIDADE JURÍDICA — Este log é armazenado de forma imutável e criptograficamente verificável (hash SHA-256). Pode ser utilizado como evidência de boa-fé em disputas legais conforme o Marco Civil da Internet (Lei 12.965/2014) e o CPC Art. 369.

6. PRIVACIDADE — Identidade, timestamps, endereço IP e informações do dispositivo são tratados exclusivamente conforme a LGPD (Lei 13.709/2018). Acessíveis apenas às partes envolvidas e, mediante ordem judicial, a autoridades competentes.

Este registro documenta a intenção mútua de um encontro consensual. Não substitui o consentimento contínuo durante o encontro.$TERMO$;
BEGIN
  INSERT INTO trato_terms (version, content_pt, content_hash)
  VALUES (
    'v1.1',
    v_text,
    encode(digest(v_text, 'sha256'), 'hex')
  )
  ON CONFLICT (version) DO NOTHING;
END;
$$;

-- ── 2. Novos campos em o_trato_logs ──────────────────────────

ALTER TABLE o_trato_logs
  ADD COLUMN IF NOT EXISTS content_hash            text,
  ADD COLUMN IF NOT EXISTS user_agent_requesting   text,
  ADD COLUMN IF NOT EXISTS user_agent_accepting    text,
  ADD COLUMN IF NOT EXISTS biometric_confirmed_req boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS biometric_confirmed_acc boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS declaration_accepted_acc boolean NOT NULL DEFAULT false;

-- Atualiza trato_version padrão para v1.1 em novos registros
ALTER TABLE o_trato_logs
  ALTER COLUMN trato_version SET DEFAULT 'v1.1';

-- ── 3. Estende o trigger de imutabilidade ────────────────────
-- (proteção para os novos campos imutáveis pós-aceite)

DROP FUNCTION IF EXISTS fn_protect_accepted_trato() CASCADE;

CREATE OR REPLACE FUNCTION fn_protect_accepted_trato()
RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- Bloqueia DELETE em registros aceitos
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'accepted' THEN
      RAISE EXCEPTION 'Registros aceitos em o_trato_logs são imutáveis.';
    END IF;
    RETURN OLD;
  END IF;

  -- UPDATE: se era 'accepted', só permite mudar para 'revoked'
  -- Campos imutáveis (todos os campos de identidade e prova)
  IF OLD.status = 'accepted' THEN
    IF NEW.status = 'revoked'
       AND NEW.match_id              = OLD.match_id
       AND NEW.user_requesting       = OLD.user_requesting
       AND NEW.user_accepting        = OLD.user_accepting
       AND NEW.accepted_at           IS NOT DISTINCT FROM OLD.accepted_at
       AND NEW.ip_requesting         IS NOT DISTINCT FROM OLD.ip_requesting
       AND NEW.ip_accepting          IS NOT DISTINCT FROM OLD.ip_accepting
       AND NEW.trato_version         = OLD.trato_version
       AND NEW.content_hash          IS NOT DISTINCT FROM OLD.content_hash
       AND NEW.user_agent_requesting IS NOT DISTINCT FROM OLD.user_agent_requesting
       AND NEW.user_agent_accepting  IS NOT DISTINCT FROM OLD.user_agent_accepting
       AND NEW.biometric_confirmed_req = OLD.biometric_confirmed_req
       AND NEW.biometric_confirmed_acc = OLD.biometric_confirmed_acc
       AND NEW.declaration_accepted_acc = OLD.declaration_accepted_acc
    THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION
      'Registros aceitos em o_trato_logs são imutáveis. Apenas revogação é permitida.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_immutable_trato
  BEFORE UPDATE OR DELETE ON o_trato_logs
  FOR EACH ROW
  EXECUTE FUNCTION fn_protect_accepted_trato();

-- ── 4. propose_trato — captura user_agent e content_hash ─────

DROP FUNCTION IF EXISTS propose_trato(uuid, timestamptz, text);

CREATE OR REPLACE FUNCTION propose_trato(
  p_match_id          uuid,
  p_proposed_time     timestamptz DEFAULT NULL,
  p_proposed_location text        DEFAULT NULL,
  p_user_agent        text        DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid         uuid := auth.uid();
  v_m           matches%ROWTYPE;
  v_other       uuid;
  v_content_hash text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'unauthenticated');
  END IF;

  SELECT * INTO v_m FROM matches
  WHERE id = p_match_id AND (user1_id = v_uid OR user2_id = v_uid);

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'match_not_found');
  END IF;

  v_other := CASE WHEN v_m.user1_id = v_uid THEN v_m.user2_id ELSE v_m.user1_id END;

  -- Trato ativo já existe
  IF EXISTS (
    SELECT 1 FROM o_trato_logs
    WHERE match_id = p_match_id AND status IN ('pending', 'accepted')
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'already_exists');
  END IF;

  -- Busca hash da versão atual dos termos
  SELECT content_hash INTO v_content_hash
    FROM trato_terms
   ORDER BY effective_at DESC
   LIMIT 1;

  INSERT INTO o_trato_logs (
    match_id, user_requesting, user_accepting,
    status, trato_version,
    proposed_time, proposed_location,
    content_hash, user_agent_requesting,
    ip_requesting
  )
  VALUES (
    p_match_id, v_uid, v_other,
    'pending', 'v1.1',
    p_proposed_time, p_proposed_location,
    v_content_hash, p_user_agent,
    COALESCE(
      NULLIF(current_setting('request.header.x-forwarded-for', true), ''),
      NULLIF(current_setting('request.header.x-real-ip', true), ''),
      inet_client_addr()::text
    )
  );

  RETURN jsonb_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION propose_trato(uuid, timestamptz, text, text) TO authenticated;

-- ── 5. accept_trato — captura prova de consentimento completa ─

DROP FUNCTION IF EXISTS accept_trato(uuid);

CREATE OR REPLACE FUNCTION accept_trato(
  p_trato_id             uuid,
  p_user_agent           text    DEFAULT NULL,
  p_biometric_confirmed  boolean DEFAULT false,
  p_declaration_accepted boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_status  text;
  v_accepting uuid;
BEGIN
  SELECT status, user_accepting INTO v_status, v_accepting
    FROM o_trato_logs WHERE id = p_trato_id;

  IF v_status IS NULL    THEN RETURN jsonb_build_object('success', false, 'error', 'not_found');      END IF;
  IF v_accepting <> v_uid THEN RETURN jsonb_build_object('success', false, 'error', 'not_authorized'); END IF;
  IF v_status <> 'pending' THEN RETURN jsonb_build_object('success', false, 'error', 'invalid_status'); END IF;

  -- Exige ao menos biometria OU declaração explícita
  IF NOT p_biometric_confirmed AND NOT p_declaration_accepted THEN
    RETURN jsonb_build_object('success', false, 'error', 'consent_proof_required');
  END IF;

  UPDATE o_trato_logs
  SET
    status                  = 'accepted',
    user_agent_accepting    = p_user_agent,
    biometric_confirmed_acc = p_biometric_confirmed,
    declaration_accepted_acc = p_declaration_accepted,
    -- accepted_at e ip_accepting preenchidos pelo trigger fn_set_accepted_at
    updated_at              = now()
  WHERE id = p_trato_id;

  RETURN jsonb_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION accept_trato(uuid, text, boolean, boolean) TO authenticated;

-- ── Grants ────────────────────────────────────────────────────
NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 038_trato_legal_upgrade.sql
--
-- Após rodar, o aceite de O Trato registra:
--   · content_hash          — SHA-256 do texto exibido ao usuário
--   · user_agent_requesting — dispositivo de quem propôs
--   · user_agent_accepting  — dispositivo de quem aceitou
--   · biometric_confirmed_acc — Face ID / biometria usada
--   · declaration_accepted_acc — declaração de capacidade
--   · ip_requesting / ip_accepting — IP de ambas as partes
--   · accepted_at           — timestamp imutável
--
-- Todos os campos são protegidos pelo trigger trg_immutable_trato
-- e não podem ser alterados após o aceite.
-- ============================================================
