-- =============================================================================
-- ARENA VOICE — INTEGRAÇÃO DAS CADEIRAS COM VOTO POPULAR E PÓDIO UNIFICADO
-- SCRIPT DE ROLLBACK SEGURO (SEM DROP FUNCTION CASCADE)
-- Arquivo: supabase/arena_voice_rollback.sql
-- =============================================================================
-- Finalidade:
-- Reverte as adições estruturais da integração Arena Voice (cadeiras) caso
-- necessário, preservando integralmente eventos, projetos, votos e resultados.
-- NÃO EXECUTAR AUTOMATICAMENTE.
-- =============================================================================

BEGIN;

-- 1. Remove novas RPCs exclusivas das cadeiras
DROP FUNCTION IF EXISTS public.upsert_project_chair_evaluations(text, text, jsonb);
DROP FUNCTION IF EXISTS public.get_arena_voice_board(text);
DROP FUNCTION IF EXISTS public.get_arena_voice_config(text);
DROP FUNCTION IF EXISTS public.configure_arena_voice_event(text, boolean, numeric, numeric, jsonb, boolean, text);

-- 2. Remove policies das tabelas das cadeiras
DROP POLICY IF EXISTS "arena_chair_audit_select_admin" ON public.arena_chair_audit_logs;
DROP POLICY IF EXISTS "project_chair_eval_select_authorized" ON public.project_chair_evaluations;
DROP POLICY IF EXISTS "event_arena_chairs_select_authorized" ON public.event_arena_chairs;

-- 3. Remove tabelas das cadeiras (somente se autorizada a reversão completa)
DROP TABLE IF EXISTS public.arena_chair_audit_logs;
DROP TABLE IF EXISTS public.project_chair_evaluations;
DROP TABLE IF EXISTS public.event_arena_chairs;

-- 4. Remove colunas adicionadas em public.results
ALTER TABLE public.results
  DROP COLUMN IF EXISTS chairs_breakdown,
  DROP COLUMN IF EXISTS final_score,
  DROP COLUMN IF EXISTS arena_voice_weight,
  DROP COLUMN IF EXISTS arena_voice_points,
  DROP COLUMN IF EXISTS arena_voice_percentage,
  DROP COLUMN IF EXISTS arena_voice_total_weight,
  DROP COLUMN IF EXISTS arena_voice_turned_weight,
  DROP COLUMN IF EXISTS arena_voice_turned_count;

-- 5. Remove constraints e colunas adicionadas em public.event_settings
ALTER TABLE public.event_settings
  DROP CONSTRAINT IF EXISTS chk_event_settings_arena_voice_consistency,
  DROP CONSTRAINT IF EXISTS chk_event_settings_chairs_count,
  DROP CONSTRAINT IF EXISTS chk_event_settings_arena_voice_weight,
  DROP COLUMN IF EXISTS chairs_count,
  DROP COLUMN IF EXISTS arena_voice_weight,
  DROP COLUMN IF EXISTS use_arena_voice;

COMMIT;

NOTIFY pgrst, 'reload schema';
