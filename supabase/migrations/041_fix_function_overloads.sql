-- ============================================================
--  041_fix_function_overloads.sql
--  Corrige ambiguidade de overloads que impede PostgREST de
--  resolver chamadas RPC (likes, discovery).
--
--  Problema: migrations 004 e 013/017 criaram funções com
--  assinaturas diferentes (overloads). O PostgREST não
--  consegue resolver qual chamar quando parâmetros opcionais
--  existem em ambas → retorna erro silencioso no client.
--
--  Solução: dropar as versões antigas (1 parâmetro) e manter
--  apenas as versões completas com defaults.
-- ============================================================

-- 1. Dropar like_user(uuid) — versão antiga da migration 004
--    Mantém apenas like_user(uuid, boolean) da migration 017
DROP FUNCTION IF EXISTS like_user(uuid);

-- 2. Dropar get_discovery_profiles(integer) — versão antiga da 004
--    Mantém apenas get_discovery_profiles(integer, numeric, numeric, numeric, text) da 039
DROP FUNCTION IF EXISTS get_discovery_profiles(integer);

-- 3. Garantir GRANTs explícitos nas versões corretas
GRANT EXECUTE ON FUNCTION like_user(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION get_discovery_profiles(integer, numeric, numeric, numeric, text) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- FIM — 041_fix_function_overloads.sql
--
-- Após rodar esta migration:
--  • like_user(uuid, boolean DEFAULT false) é a única versão
--  • get_discovery_profiles(int, num, num, num, text) é a única
--  • PostgREST resolve sem ambiguidade
--  • Likes voltam a funcionar na Pista e no Radar
-- ============================================================
