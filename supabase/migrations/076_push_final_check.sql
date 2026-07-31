-- ============================================================
--  076_push_final_check.sql
--  Disparo final após alinhar a chave (formato sb_secret_*).
--  Resultado é lido na 077 (pg_net só envia após o COMMIT).
--  Diagnóstico puro. SAFE TO RE-RUN.
-- ============================================================

DO $$
BEGIN
  PERFORM internal_dispatch_push(
    '00000000-0000-0000-0000-000000000000'::uuid,
    'VAMFO selftest',
    'Verificacao final do pipeline de push',
    jsonb_build_object('selftest', true)
  );
  RAISE NOTICE 'disparo final enviado';
END;
$$;
