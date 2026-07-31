-- ============================================================
--  074_push_auth_diag.sql
--  Redispara o push para capturar o diagnóstico de auth da
--  send-push (formato/tamanho das chaves — sem revelar segredo).
--  Resultado é lido na migration seguinte (pg_net envia após COMMIT).
--  Diagnóstico puro. SAFE TO RE-RUN.
-- ============================================================

DO $$
BEGIN
  PERFORM internal_dispatch_push(
    '00000000-0000-0000-0000-000000000000'::uuid,
    'VAMFO diag auth',
    'Captura de diagnostico de autenticacao',
    jsonb_build_object('diag', true)
  );
  RAISE NOTICE 'diag disparado';
END;
$$;
