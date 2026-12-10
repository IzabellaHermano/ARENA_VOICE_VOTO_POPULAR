-- =============================================================================
-- ARENA VOICE — INTEGRAÇÃO DAS CADEIRAS COM VOTO POPULAR E PÓDIO UNIFICADO
-- ETAPA 2 DE 3: POLÍTICAS RLS, PRIVILÉGIOS E SEGURANÇA RBAC
-- Arquivo: supabase/arena_voice_etapa2_rls_security.sql
-- =============================================================================
-- REGRAS DE SEGURANÇA:
-- - Zero acesso público (anon) às tabelas administrativas das cadeiras e auditoria.
-- - Mutações diretas (INSERT, UPDATE, DELETE) revogadas para authenticated e anon;
--   todas as alterações passam por RPCs SECURITY DEFINER auditadas e validadas.
-- - Preserva integralmente políticas RLS existentes de events, projects, votes e results.
-- - NÃO EXECUTAR AUTOMATICAMENTE SEM REVISÃO E AUTORIZAÇÃO DO SUPERADMIN.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. HABILITAÇÃO DE ROW LEVEL SECURITY (RLS)
-- -----------------------------------------------------------------------------
ALTER TABLE public.event_arena_chairs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_chair_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arena_chair_audit_logs ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 2. REVOGAÇÃO DE ACESSOS AMPLOS / ANÔNIMOS
-- -----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.event_arena_chairs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.project_chair_evaluations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.arena_chair_audit_logs FROM PUBLIC, anon, authenticated;

-- Somente usuários autenticados podem executar SELECT (sujeito estritamente às policies RLS)
GRANT SELECT ON TABLE public.event_arena_chairs TO authenticated;
GRANT SELECT ON TABLE public.project_chair_evaluations TO authenticated;
GRANT SELECT ON TABLE public.arena_chair_audit_logs TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. POLICIES PARA public.event_arena_chairs
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "event_arena_chairs_select_authorized" ON public.event_arena_chairs;
CREATE POLICY "event_arena_chairs_select_authorized"
  ON public.event_arena_chairs
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    AND public.has_event_access(event_id)
  );

-- -----------------------------------------------------------------------------
-- 4. POLICIES PARA public.project_chair_evaluations
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "project_chair_eval_select_authorized" ON public.project_chair_evaluations;
CREATE POLICY "project_chair_eval_select_authorized"
  ON public.project_chair_evaluations
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    AND public.has_event_access(event_id)
  );

-- -----------------------------------------------------------------------------
-- 5. POLICIES PARA public.arena_chair_audit_logs (SOMENTE SUPERADMIN E ADMIN DO EVENTO)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "arena_chair_audit_select_admin" ON public.arena_chair_audit_logs;
CREATE POLICY "arena_chair_audit_select_admin"
  ON public.arena_chair_audit_logs
  FOR SELECT
  TO authenticated
  USING (
    public.is_superadmin()
    OR public.has_event_access(event_id, 'admin')
  );

COMMIT;

NOTIFY pgrst, 'reload schema';
