-- ============================================================
--  065_schedule_crons.sql
--  Agendamento dos jobs que existiam só como comentário
--  (pendência #2 da auditoria — 2026-07-31)
--
--  1. cleanup_old_location_logs — a cada 6h.
--     CRÍTICO PARA LGPD: location_logs guarda o rastro de
--     deslocamento dos usuários. A função de limpeza existe desde
--     a 042, mas nunca foi agendada → os registros se acumulam
--     indefinidamente. Dado de geolocalização é sensível.
--
--  2. calculate_dynamic_aura — diário às 4h (UTC).
--     Decaimento da Aura por inatividade (migration 014).
--
--  Tolerante: se pg_cron não estiver habilitado, a migration NÃO
--  falha — apenas avisa. Habilite em Database → Extensions e
--  rode `supabase db push` de novo (é idempotente).
-- ============================================================

DO $$
DECLARE
  v_has_cron boolean;
BEGIN
  SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
    INTO v_has_cron;

  IF NOT v_has_cron THEN
    -- Tenta habilitar (funciona se o projeto permitir)
    BEGIN
      CREATE EXTENSION IF NOT EXISTS pg_cron;
      v_has_cron := true;
      RAISE NOTICE 'pg_cron habilitado por esta migration';
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'pg_cron NAO disponivel (%). Habilite em Database > Extensions e rode a migration de novo.', SQLERRM;
      RETURN;
    END;
  END IF;

  -- ── Job 1: limpeza dos logs de localização (LGPD) ──────────
  BEGIN
    PERFORM cron.unschedule('vamfo_cleanup_location_logs')
      FROM cron.job WHERE jobname = 'vamfo_cleanup_location_logs';
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  PERFORM cron.schedule(
    'vamfo_cleanup_location_logs',
    '0 */6 * * *',
    $job$SELECT public.cleanup_old_location_logs();$job$
  );
  RAISE NOTICE 'agendado: vamfo_cleanup_location_logs (a cada 6h)';

  -- ── Job 2: decaimento da Aura ──────────────────────────────
  BEGIN
    PERFORM cron.unschedule('vamfo_aura_decay')
      FROM cron.job WHERE jobname = 'vamfo_aura_decay';
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  PERFORM cron.schedule(
    'vamfo_aura_decay',
    '0 4 * * *',
    $job$SELECT * FROM public.calculate_dynamic_aura();$job$
  );
  RAISE NOTICE 'agendado: vamfo_aura_decay (diario 04:00 UTC)';
END;
$$;

-- ============================================================
-- FIM — 065_schedule_crons.sql
-- ============================================================
