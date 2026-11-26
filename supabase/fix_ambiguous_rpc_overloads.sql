-- =============================================================================
-- ARENA VOICE — CORREÇÃO CRÍTICA DE SOBRECARGAS AMBÍGUAS NO POSTGRESQL (SUPABASE)
-- =============================================================================
--
-- DIAGNÓSTICO DA AUDITORIA TÉCNICA E FUNCIONAL:
-- Foram identificadas 3 sobrecargas concorrentes obsoletas no catálogo do PostgreSQL
-- resultantes de migrações parciais anteriores que geravam o erro PGRST203 / 42725
-- ("Could not choose the best candidate function" / "function is not unique"):
--
-- 1. public.has_event_access:
--    A sobrecarga legada de 1 parâmetro (text) conflita com a moderna de 2 parâmetros
--    (text, text DEFAULT 'operator'), travando internamente open_round, close_round,
--    prepare_next_round, get_event_questions e get_admin_results.
--
-- 2. public.admin_manage_profile:
--    A sobrecarga legada de 6 parâmetros conflita com a nova de 7 parâmetros
--    (com p_password DEFAULT NULL).
--
-- 3. public.submit_vote:
--    A sobrecarga legada de 6 parâmetros conflita com a nova de 7 parâmetros
--    (com p_answers jsonb DEFAULT NULL).
--
-- SOLUÇÃO:
-- Dropar as 3 assinaturas antigas concorrentes e notificar o PostgREST para recarregar
-- o schema cache. As versões canônicas e completas de 7 e 2 parâmetros permanecem
-- ativas sem nenhuma perda de dados ou histórico.
-- =============================================================================

BEGIN;

-- 1. Remove a sobrecarga obsoleta de has_event_access
DROP FUNCTION IF EXISTS public.has_event_access(text);

-- 2. Remove a sobrecarga obsoleta de admin_manage_profile
DROP FUNCTION IF EXISTS public.admin_manage_profile(text, uuid, text, text, text, boolean);

-- 3. Remove a sobrecarga obsoleta de submit_vote
DROP FUNCTION IF EXISTS public.submit_vote(text, uuid, text, integer, integer, integer);

-- 4. Notifica o PostgREST para recarregar o schema cache imediatamente
NOTIFY pgrst, 'reload schema';

COMMIT;
