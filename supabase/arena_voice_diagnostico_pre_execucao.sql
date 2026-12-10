-- ============================================================================
-- ARENA VOICE — DIAGNÓSTICO PRÉ-EXECUÇÃO (SOMENTE LEITURA)
-- ============================================================================
-- INSTRUÇÕES:
-- 1. Este script contém EXCLUSIVAMENTE consultas SELECT de diagnóstico.
-- 2. Não cria, não altera e não exclui tabelas, colunas, políticas, funções ou dados.
-- 3. Execute no SQL Editor do Supabase ANTES de aplicar etapa1, etapa2 e etapa3.
-- ============================================================================

-- 1. Verificar existência das tabelas base e novas tabelas Arena Voice
SELECT
  t.table_name,
  CASE WHEN c.table_name IS NOT NULL THEN 'EXISTE' ELSE 'NAO_EXISTE' END AS status,
  CASE
    WHEN t.table_name IN ('event_arena_chairs', 'project_chair_evaluations', 'arena_chair_audit_logs')
      THEN 'NOVA_ETAPA_1'
    ELSE 'BASE_EXISTENTE'
  END AS categoria
FROM (
  VALUES
    ('events'),
    ('projects'),
    ('votes'),
    ('vote_answers'),
    ('event_questions'),
    ('results'),
    ('event_settings'),
    ('event_settings_history'),
    ('admin_profiles'),
    ('event_admins'),
    ('event_arena_chairs'),
    ('project_chair_evaluations'),
    ('arena_chair_audit_logs')
) AS t(table_name)
LEFT JOIN information_schema.tables c
  ON c.table_schema = 'public'
 AND c.table_name = t.table_name
ORDER BY categoria, t.table_name;

-- 2. Verificar tipos reais das colunas em event_settings e results (foco em popular_points)
SELECT
  table_name,
  column_name,
  data_type,
  numeric_precision,
  numeric_scale,
  is_nullable,
  column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'event_settings' AND column_name IN ('popular_vote_weight', 'use_arena_voice', 'arena_voice_weight', 'chairs_count'))
    OR
    (table_name = 'results' AND column_name IN ('popular_points', 'average_overall', 'arena_voice_raw_score', 'arena_voice_points', 'arena_voice_weight', 'final_score', 'turned_chairs_count', 'chairs_breakdown'))
  )
ORDER BY table_name, ordinal_position;

-- 3. Verificar assinaturas atuais das funções RPC no schema public
SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS identity_args,
  pg_get_function_result(p.oid) AS return_type,
  p.prosecdef AS security_definer
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'submit_vote',
    'reconcile_results',
    'get_admin_results',
    'get_event_settings',
    'update_event_settings',
    'configure_arena_voice_event',
    'get_arena_voice_config',
    'get_arena_voice_board',
    'upsert_project_chair_evaluations',
    'has_event_access',
    'is_admin',
    'is_superadmin'
  )
ORDER BY p.proname, identity_args;

-- 4. Verificar políticas RLS existentes nas tabelas críticas que terão RPC/Schema atualizados
SELECT
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'event_settings',
    'results',
    'votes',
    'vote_answers',
    'projects',
    'event_arena_chairs',
    'project_chair_evaluations',
    'arena_chair_audit_logs'
  )
ORDER BY tablename, policyname;

-- 5. Diagnóstico dos eventos existentes, pesos atuais e integridade histórica
SELECT
  e.id AS event_id,
  e.name AS event_name,
  e.status,
  e.results_published,
  es.popular_vote_weight,
  COALESCE((SELECT COUNT(*) FROM public.projects p WHERE p.event_id = e.id), 0) AS projects_count,
  COALESCE((SELECT COUNT(*) FROM public.votes v WHERE v.event_id = e.id), 0) AS votes_count,
  COALESCE((SELECT COUNT(*) FROM public.results r WHERE r.event_id = e.id), 0) AS results_count,
  COALESCE((SELECT COUNT(*) FROM public.event_questions q WHERE q.event_id = e.id), 0) AS questions_count,
  CASE
    WHEN es.event_id IS NULL THEN 'ALERTA: SEM_EVENT_SETTINGS'
    WHEN es.popular_vote_weight < 10 OR es.popular_vote_weight > 100 THEN 'ALERTA: PESO_FORA_10_100'
    ELSE 'OK'
  END AS integridade_settings
FROM public.events e
LEFT JOIN public.event_settings es ON es.event_id = e.id
ORDER BY e.created_at DESC NULLS LAST, e.name;

-- 6. Verificar publicações atuais do Supabase Realtime
SELECT
  pubname,
  schemaname,
  tablename
FROM pg_publication_tables
WHERE pubname = 'supabase_realtime'
ORDER BY schemaname, tablename;
