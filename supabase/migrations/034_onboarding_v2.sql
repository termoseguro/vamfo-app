-- ============================================================
--  034_onboarding_v2.sql
--  Novos campos do fluxo de onboarding progressivo:
--    • orientation text[]  — multi-seleção (Bissexual, Gay, etc.)
--    • show_gender boolean  — visibilidade do gênero no perfil
-- ============================================================

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS orientation text[]   NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS show_gender boolean  NOT NULL DEFAULT true;
